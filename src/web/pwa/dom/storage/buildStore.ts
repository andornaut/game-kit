// The cache layout and records of installed builds (docs/design/install-and-update.md). One cache per
// build version holds a grouped build's archives, or the verified files of a per-file build an
// earlier version installed. The records cache holds active, staged, one pin per window client,
// which the router writes, and each per-file build's manifest, each under its own key, so no
// write overwrites another record. Callers write a record only after they have verified what it
// names. There is no "none" value: an absent active, staged or pin has no entry.
//
// Record keys are the same-origin absolute URLs of ACTIVE_RECORD_PATH, STAGED_RECORD_PATH,
// pinRecordPath(clientId) and buildManifestUrl(version). File entries use the same-origin
// absolute URL of each file.
import { mapLimit } from "../../../../mapLimit.ts";
import {
  ACTIVE_RECORD_PATH,
  BUILD_HASH_HEADER,
  buildCacheName,
  type BuildFile,
  type BuildManifest,
  buildManifestUrl,
  type BuildPolicy,
  type BuildState,
  type InstalledManifest,
  isBuildVersion,
  parseBuildManifest,
  parseVersionRecord,
  pinnedClient,
  RECORD_CONTENT_TYPE,
  recordsCacheName,
  STAGED_RECORD_PATH,
  versionRecordText,
} from "../../index.ts";

const BUILD_RECORD_PATH = /^\/\.game-kit\/(?:manifest|group-record)-([^/]+)\.json$/;

// How many entries a metadata scan reads at once.
const SCAN_CONCURRENCY = 32;

export interface BuildStore {
  readState(): Promise<BuildState>;
  setActive(version: string): Promise<void>;
  // undefined deletes the staged record.
  setStaged(version: string | undefined): Promise<void>;
  // The manifest an earlier version saved for a per-file build it installed on this device.
  readManifest(version: string): Promise<InstalledManifest | undefined>;
  // Whether the build cache holds every file of a saved manifest under its digest header.
  complete(manifest: BuildManifest): Promise<boolean>;
  // Deletes every build cache, and its manifest record, whose version is neither active, staged,
  // named by a pin nor in documentVersions. The router deletes the pins of closed clients, so a
  // pin names a build a live window runs. Returns the deleted cache names.
  reclaim(documentVersions: Iterable<string>): Promise<string[]>;
}

function assertVersion(version: string): void {
  if (!isBuildVersion(version)) {
    throw new TypeError(`Invalid build version: ${String(version)}`);
  }
}

// The path and query of a cache key, which is how files and records are compared.
function keyPath(url: string): string {
  const parsed = new URL(url, "https://key.invalid");
  return parsed.pathname + parsed.search;
}

// The stored entry of an active, staged or pin record, which the page and the router both write.
export const versionRecord = (version: string) =>
  new Response(versionRecordText(version), {
    headers: { "content-type": RECORD_CONTENT_TYPE },
  });

export async function readCachedVersion(
  response: Response | undefined,
): Promise<string | undefined> {
  if (response === undefined) {
    return undefined;
  }
  // An invalid record reads as absent. Body I/O failures propagate to the caller.
  const body = await response.text();
  try {
    return parseVersionRecord(JSON.parse(body));
  } catch {
    return undefined;
  }
}

// Serialize active/staged mutations across pages and the router when Web Locks is available.
// Callers also revalidate before writing for browsers and older contexts outside the lock.
export function withBuildStateLock<T>(policy: BuildPolicy, action: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks === undefined ? action() : locks.request(recordsCacheName(policy), action);
}

export function createBuildStore(
  context: {
    readonly caches: CacheStorage;
    // The page or worker origin that every key is built from.
    readonly origin: string;
  },
  policy: BuildPolicy,
): BuildStore {
  const { caches, origin } = context;
  if (new URL(origin).origin !== origin) {
    throw new TypeError(`Invalid origin: ${origin}`);
  }
  const keyOf = (path: string) => new URL(path, origin).href;
  const recordsName = recordsCacheName(policy);
  const buildPrefix = buildCacheName(policy, "");
  const records = () => caches.open(recordsName);

  const readVersion = async (key: string): Promise<string | undefined> =>
    readCachedVersion(await (await records()).match(key));
  const writeVersion = async (key: string, version: string): Promise<void> => {
    await (await records()).put(key, versionRecord(version));
  };
  const deleteKey = async (key: string): Promise<void> => {
    await (await records()).delete(key);
  };

  const buildVersions = async (): Promise<string[]> =>
    (await caches.keys())
      .filter((name) => name.startsWith(buildPrefix) && name !== recordsName)
      .map((name) => name.slice(buildPrefix.length));

  const readManifest = async (version: string): Promise<InstalledManifest | undefined> => {
    assertVersion(version);
    const response = await (await records()).match(keyOf(buildManifestUrl(version)));
    if (response === undefined) {
      return undefined;
    }
    const body = await response.text();
    try {
      const manifest: InstalledManifest = parseBuildManifest(JSON.parse(body));
      const { soundFormat } = manifest;
      return manifest.version === version &&
        (soundFormat === undefined || typeof soundFormat === "string")
        ? manifest
        : undefined;
    } catch {
      return undefined;
    }
  };

  // The manifest's files that its build cache lacks, or holds under a different digest header.
  const missing = async (manifest: BuildManifest): Promise<BuildFile[]> => {
    assertVersion(manifest.version);
    const name = buildCacheName(policy, manifest.version);
    if (!(await caches.has(name))) {
      return [...manifest.files];
    }
    const cache = await caches.open(name);
    const present = new Set((await cache.keys()).map((request) => keyPath(request.url)));
    const absent = await mapLimit(
      SCAN_CONCURRENCY,
      async (file) => {
        if (!present.has(keyPath(file.url))) {
          return true;
        }
        const response = await cache.match(keyOf(file.url));
        return response?.headers.get(BUILD_HASH_HEADER) !== file.sha256;
      },
      manifest.files,
    );
    return manifest.files.filter((_file, index) => absent[index]);
  };

  const pinnedVersions = async (): Promise<Map<string, string>> => {
    const cache = await records();
    const pins = (await cache.keys()).flatMap((request) => {
      const path = keyPath(request.url);
      const clientId = pinnedClient(path);
      return clientId === undefined ? [] : [{ clientId, path }];
    });
    const versions = await Promise.all(
      pins.map(async ({ path }) => readCachedVersion(await cache.match(keyOf(path)))),
    );
    const result = new Map<string, string>();
    pins.forEach(({ clientId }, index) => {
      const version = versions[index];
      if (version !== undefined) {
        result.set(clientId, version);
      }
    });
    return result;
  };

  return {
    complete: async (manifest) => (await missing(manifest)).length === 0,

    readManifest,

    readState: async () => {
      const [active, staged] = await Promise.all([
        readVersion(keyOf(ACTIVE_RECORD_PATH)),
        readVersion(keyOf(STAGED_RECORD_PATH)),
      ]);
      return {
        ...(active === undefined ? {} : { active }),
        ...(staged === undefined ? {} : { staged }),
      };
    },

    reclaim: async (documentVersions) => {
      const [active, staged, pins] = await Promise.all([
        readVersion(keyOf(ACTIVE_RECORD_PATH)),
        readVersion(keyOf(STAGED_RECORD_PATH)),
        pinnedVersions(),
      ]);
      const kept = new Set<string>([...documentVersions, ...pins.values()]);
      for (const version of [active, staged]) {
        if (version !== undefined) {
          kept.add(version);
        }
      }
      const deleted: string[] = [];
      for (const version of await buildVersions()) {
        if (!kept.has(version)) {
          const name = buildPrefix + version;
          // Deletions run in turn so a failure leaves the rest in place.
          // eslint-disable-next-line no-await-in-loop
          await caches.delete(name);
          deleted.push(name);
        }
      }
      const cache = await records();
      const stale = (await cache.keys())
        .map((request) => keyPath(request.url))
        .filter((path) => {
          const version = BUILD_RECORD_PATH.exec(path)?.[1];
          return version !== undefined && !kept.has(decodeURIComponent(version));
        });
      await Promise.all(stale.map((path) => cache.delete(keyOf(path))));
      return deleted;
    },

    setActive: async (version) => {
      assertVersion(version);
      await writeVersion(keyOf(ACTIVE_RECORD_PATH), version);
    },

    setStaged: async (version) => {
      if (version === undefined) {
        await deleteKey(keyOf(STAGED_RECORD_PATH));
        return;
      }
      assertVersion(version);
      await writeVersion(keyOf(STAGED_RECORD_PATH), version);
    },
  };
}
