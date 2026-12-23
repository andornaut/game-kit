import { describe, expect, it, vi } from "vitest";

import {
  BUILD_HASH_HEADER,
  buildCacheName,
  type BuildManifest,
  buildManifestUrl,
  pinRecordPath,
  recordsCacheName,
} from "../../buildContract.ts";
import { createBuildStore } from "./buildStore.ts";

const ORIGIN = "https://game.test";
const policy = { cacheNamePrefix: "game-", hashedAssetPrefix: "/assets/" };

const pathOf = (key: Request | string) => {
  const url = new URL(key instanceof Request ? key.url : key, ORIGIN);
  return url.pathname + url.search;
};

class FakeCache {
  readonly entries = new Map<string, Response>();
  readonly putKeys: string[] = [];
  matches = 0;

  delete(key: Request | string): Promise<boolean> {
    return Promise.resolve(this.entries.delete(pathOf(key)));
  }

  keys(): Promise<Request[]> {
    return Promise.resolve([...this.entries.keys()].map((path) => new Request(ORIGIN + path)));
  }

  match(key: Request | string): Promise<Response | undefined> {
    this.matches += 1;
    return Promise.resolve(this.entries.get(pathOf(key))?.clone());
  }

  put(key: Request | string, response: Response): Promise<void> {
    this.putKeys.push(key instanceof Request ? key.url : key);
    this.entries.set(pathOf(key), response.clone());
    return Promise.resolve();
  }
}

class FakeCaches {
  readonly named = new Map<string, FakeCache>();

  delete(name: string): Promise<boolean> {
    return Promise.resolve(this.named.delete(name));
  }

  has(name: string): Promise<boolean> {
    return Promise.resolve(this.named.has(name));
  }

  keys(): Promise<string[]> {
    return Promise.resolve([...this.named.keys()]);
  }

  open(name: string): Promise<FakeCache> {
    const cache = this.named.get(name) ?? new FakeCache();
    this.named.set(name, cache);
    return Promise.resolve(cache);
  }
}

const sha = (digit: string) => digit.repeat(64);

function manifestOf(version: string, files: Record<string, string>): BuildManifest {
  return {
    boot: [],
    buildId: `build-${version}`,
    files: Object.entries(files).map(([url, digest]) => ({ byteSize: 1, sha256: digest, url })),
    schema: 1,
    sounds: {},
    version,
  };
}

const entry = (digest: string, body = "x") =>
  new Response(body, { headers: { [BUILD_HASH_HEADER]: digest } });

// The store, with the writes of an earlier version's per-file installer and of the router: a
// saved manifest, a stored file and a pin.
function setup() {
  const caches = new FakeCaches();
  const store = createBuildStore(
    { caches: caches as unknown as CacheStorage, origin: ORIGIN },
    policy,
  );
  const records = () => caches.open(recordsCacheName(policy));
  return {
    caches,
    putFile: async (version: string, url: string, response: Response) =>
      (await caches.open(buildCacheName(policy, version))).put(ORIGIN + url, response),
    records,
    saveManifest: async (manifest: BuildManifest) =>
      (await records()).put(
        ORIGIN + buildManifestUrl(manifest.version),
        new Response(JSON.stringify(manifest)),
      ),
    store,
    writePin: async (clientId: string, version: string) =>
      (await records()).put(
        ORIGIN + pinRecordPath(clientId),
        new Response(JSON.stringify({ version })),
      ),
  };
}

describe("records", () => {
  it("keeps active and staged as separate entries with no none value", async () => {
    const { caches, store } = setup();
    expect(await store.readState()).toEqual({});
    await store.setActive("v1");
    await store.setStaged("v2");
    expect(await store.readState()).toEqual({ active: "v1", staged: "v2" });
    await store.setStaged(undefined);
    expect(await store.readState()).toEqual({ active: "v1" });
    expect(caches.named.get(recordsCacheName(policy))?.entries.size).toBe(1);
    expect([...caches.named.keys()]).toEqual([recordsCacheName(policy)]);
  });

  it("writes each record as {version} JSON under its same-origin absolute key", async () => {
    const { caches, store } = setup();
    await store.setActive("v1");
    await store.setStaged("v2");
    const records = caches.named.get(recordsCacheName(policy))!;
    expect(records.putKeys).toEqual([
      `${ORIGIN}/.game-kit/records/active`,
      `${ORIGIN}/.game-kit/records/staged`,
    ]);
    expect(await records.entries.get("/.game-kit/records/active")?.clone().json()).toEqual({
      version: "v1",
    });
    await records.put(`${ORIGIN}/.game-kit/records/staged`, new Response("v2"));
    expect(await store.readState()).toEqual({ active: "v1" });
  });

  it("rejects a state read whose record body cannot be read", async () => {
    const { records, store } = setup();
    const failed = new Error("cache read refused");
    vi.spyOn(await records(), "match").mockImplementation(
      async () =>
        new Response(new ReadableStream({ start: (controller) => controller.error(failed) })),
    );
    await expect(store.readState()).rejects.toBe(failed);
  });

  it("refuses versions that cannot name a cache", async () => {
    const { store } = setup();
    await expect(store.setActive("")).rejects.toThrow(TypeError);
    await expect(store.setStaged("a b")).rejects.toThrow(TypeError);
  });

  it("reads a saved per-file manifest and treats a corrupt or foreign record as absent", async () => {
    const { records, saveManifest, store } = setup();
    const manifest = manifestOf("v1", { "/a.js": sha("a") });
    await saveManifest(manifest);
    expect(await store.readManifest("v1")).toEqual(manifest);
    expect(await store.readManifest("v2")).toBeUndefined();
    const cache = await records();
    await cache.put(buildManifestUrl("v3"), new Response("{"));
    await cache.put(buildManifestUrl("v4"), new Response(JSON.stringify(manifestOf("v5", {}))));
    expect(await store.readManifest("v3")).toBeUndefined();
    expect(await store.readManifest("v4")).toBeUndefined();
  });
});

describe("build caches", () => {
  it("counts a per-file build complete by the digest header of every stored file, by metadata only", async () => {
    const { caches, putFile, store } = setup();
    const manifest = manifestOf("v1", { "/a.js": sha("a"), "/b.js": sha("b"), "/c.js": sha("c") });
    expect(await store.complete(manifest)).toBe(false);
    expect(caches.named.has(buildCacheName(policy, "v1"))).toBe(false);
    await putFile("v1", "/a.js", entry(sha("a")));
    await putFile("v1", "/b.js", entry(sha("d")));
    await putFile("v1", "/c.js", entry(sha("c")));
    const text = vi.spyOn(Response.prototype, "arrayBuffer");
    const digest = vi.spyOn(crypto.subtle, "digest");
    expect(await store.complete(manifest)).toBe(false);
    await putFile("v1", "/b.js", entry(sha("b")));
    expect(await store.complete(manifest)).toBe(true);
    expect(text).not.toHaveBeenCalled();
    expect(digest).not.toHaveBeenCalled();
    text.mockRestore();
    digest.mockRestore();
  });

  it("reclaims builds neither active, staged, pinned nor the document's, and nothing else", async () => {
    const { caches, records, saveManifest, store, writePin } = setup();
    for (const version of ["v1", "v2", "v3", "v4", "v5", "v6"]) {
      // eslint-disable-next-line no-await-in-loop
      await saveManifest(manifestOf(version, {}));
      // eslint-disable-next-line no-await-in-loop
      await caches.open(buildCacheName(policy, version));
    }
    await caches.open("game-legacy-v0");
    await caches.open("other-build-v1");
    await store.setActive("v2");
    await store.setStaged("v3");
    await writePin("client", "v4");
    expect(await store.reclaim(["v5"])).toEqual([
      buildCacheName(policy, "v1"),
      buildCacheName(policy, "v6"),
    ]);
    expect([...caches.named.keys()].sort()).toEqual(
      [
        "game-build-v2",
        "game-build-v3",
        "game-build-v4",
        "game-build-v5",
        "game-legacy-v0",
        recordsCacheName(policy),
        "other-build-v1",
      ].sort(),
    );
    expect(await store.readManifest("v1")).toBeUndefined();
    expect(await store.readManifest("v4")).toBeDefined();
    // The router deletes the pin once its window closes.
    await (await records()).delete(ORIGIN + pinRecordPath("client"));
    expect(await store.reclaim([])).toEqual([
      buildCacheName(policy, "v4"),
      buildCacheName(policy, "v5"),
    ]);
    expect(await store.readManifest("v4")).toBeUndefined();
  });

  it("reclaims the partial per-file staging an earlier version left without a staged record", async () => {
    const { caches, putFile, saveManifest, store } = setup();
    const active = manifestOf("v1", { "/a.js": sha("a") });
    const partial = manifestOf("v2", { "/a.js": sha("b"), "/b.js": sha("c") });
    await saveManifest(active);
    await putFile("v1", "/a.js", entry(sha("a")));
    await store.setActive("v1");
    await saveManifest(partial);
    await putFile("v2", "/a.js", entry(sha("b")));
    expect(await store.reclaim(["v1"])).toEqual([buildCacheName(policy, "v2")]);
    expect(caches.named.has(buildCacheName(policy, "v2"))).toBe(false);
    expect(await store.readManifest("v2")).toBeUndefined();
    expect(await store.complete(active)).toBe(true);
  });
});
