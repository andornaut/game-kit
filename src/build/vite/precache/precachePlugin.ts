import type { Plugin, ResolvedConfig } from "vite";

import { mapLimit, READ_LIMIT } from "../../../mapLimit.ts";
import {
  BUILD_POINTER_URL,
  buildArchivePartUrl,
  buildGroupUrl,
  type BuildManifest,
  buildManifestUrl,
  type BuildPack,
  buildPackUrl,
  type BuildPointer,
  cacheKeyFor,
  type CachePolicy,
  DEFAULT_SERVICE_WORKER_FILE_NAME,
  isHashedAssetUrl,
  MAX_UPDATE_UNITS,
  packContentType,
  PLAY_HEADERS_PREFIX,
  playHeadersUrl,
  soundFormatOf,
} from "../../../web/pwa/index.ts";
import {
  createBuildManifest,
  createBuildPointer,
  UNKNOWN_BUILD_ID,
  validateBuildPointer,
} from "../../buildManifest.ts";
import { isBuildId } from "../../buildVersion.ts";
import {
  bundleDependencies,
  type BundleFile,
  bundleRoots,
  dynamicOnlyBundleFiles,
  rootRelativeUrls,
  staticBundleDependencies,
} from "../../precacheGraph.ts";
import { precacheFingerprint, webManifestIconUrls } from "../../precacheList.ts";
import { contentHash } from "../contentHash.ts";
import { gitBuildMetadata } from "../gitHead.ts";
import {
  emittedSecurityHeaders,
  expectedPlayHeaders,
  playHeaderPolicy,
  securityHeaderRules,
} from "../playHeaderPolicy.ts";
import { outsidePublicDirectory, requirePublicFile } from "../publicFile.ts";
import { archiveGroup, deterministicGzip, sha256Hex } from "./buildArchiveFiles.ts";
import { classicWorker } from "./classicWorker.ts";

// Hashed files the page loads at runtime rather than links, such as a game's art: the URLs to
// precache, and each sound's logical URL mapped to its format alternatives' URLs. Each
// alternative's URL extension names its format, and the page installs only the alternatives in
// the format it plays (dom/launch's soundFormat).
export interface HashedFiles {
  readonly sounds: Readonly<Record<string, readonly string[]>>;
  readonly urls: readonly string[];
}

// The public directory as precachePlugin's publicFiles reads it, by root-relative URL.
interface PublicDirectory {
  // Every file under a directory, such as "/art", as root-relative URLs in sorted order. A
  // missing directory has none.
  files(directory: string): Promise<string[]>;
  // A file's bytes. Rejects for a missing or unreadable file.
  read(url: string): Promise<Uint8Array>;
}

interface PrecacheClassification {
  // Exact root-relative URL of a file reached only by dynamic imports from bundleRoots.
  readonly isDynamicOnly: (url: string) => boolean;
  // Exact root-relative URL of an emitted file outside the static closure of bundleRoots.
  readonly isEmittedOutsideStaticClosure: (url: string) => boolean;
}

export interface PrecachePluginOptions {
  // The full source commit the build is made from (build/buildVersion's BuildMetadata). When
  // set, the build fails unless it matches clean Git source and the app's __BUILD_ID__ define.
  // The manifest records UNKNOWN_BUILD_ID when unset.
  readonly buildId?: string | undefined;
  // The files the game reads while booting after install, selected from the final discovery.
  // None when unset.
  readonly boot?: (files: HashedFiles) => readonly string[];
  // Opt in to transport packs with an explicit raw byte ceiling per pack.
  readonly packs?: { readonly maxBytes: number };
  // Assign each canonical offline URL to a stable update group. Sound alternatives of each format
  // form their own group under that name, tagged with the format.
  readonly updateGroup?: (
    classification: Pick<PrecacheClassification, "isDynamicOnly">,
    url: string,
  ) => string;
  // Install from the prebuilt groups and omit selected logical URLs from the loose output: each
  // listed URL archiveOnly selects and, with deferDynamicImports, each listed bundle file the
  // site reaches only through a dynamic import from the install roots. Needs at
  // least one of the two.
  readonly groupedFirstInstall?: {
    readonly archiveOnly?: (
      classification: Pick<PrecacheClassification, "isEmittedOutsideStaticClosure">,
      url: string,
    ) => boolean;
    readonly deferDynamicImports?: true;
  };
  // Omit the decoded archive-<sha256>-0.bin copy of each compressed group, which only pages on
  // GameKit 0.72.0 and earlier read. Set once no live client predates the compressed transport.
  // Requires updateGroup.
  readonly omitDecodedGroupCopies?: true;
  // The hashed files beyond what the page links, read once the bundle is written: bundleFile
  // gives a build output file's bytes by its URL. Throws to fail the build.
  hashedFiles?: (bundleFile: (url: string) => Uint8Array | undefined) => HashedFiles;
  // The game page's file name in the build output, which is its path under Vite's root, e.g.
  // "play/index.html".
  pageHtmlFile: string;
  readonly policy: CachePolicy;
  // Files of the public directory the page loads at runtime rather than links, such as a
  // game's art, by root-relative URL. Called once the build's modules are loaded (buildEnd), so
  // it can name files another plugin chose in buildStart. Each file is read with at most
  // READ_LIMIT reads at once, written into the build output at its own URL and precached as a
  // hashed file beside hashedFiles' URLs. directory.files lists a whole directory.
  readonly publicFiles?: (
    directory: PublicDirectory,
  ) => readonly string[] | Promise<readonly string[]>;
  // The worker entry's source module, as an absolute path. It calls web/pwa/dom/serviceWorker's
  // runServiceWorker with the policy.
  serviceWorkerSource: string;
  // The worker's file name in the build output; DEFAULT_SERVICE_WORKER_FILE_NAME ("sw.js") when
  // unset.
  serviceWorkerFileName?: string;
}

// Capture the plain graph at entry to the final handler, before discovery and pruning.
function classifyBundle(
  decode: (bytes: Uint8Array) => string,
  bundle: Parameters<typeof bundleRoots>[1],
): PrecacheClassification {
  const roots = bundleRoots(decode, bundle);
  const direct = new Set(staticBundleDependencies(bundle, roots));
  const dynamicOnly = new Set(
    dynamicOnlyBundleFiles(direct, bundle, roots).map((fileName) => `/${fileName}`),
  );
  const emittedOutsideStaticClosure = new Set(
    Object.keys(bundle)
      .filter((fileName) => !direct.has(fileName))
      .map((fileName) => `/${fileName}`),
  );
  return {
    isDynamicOnly: (url) => dynamicOnly.has(url),
    isEmittedOutsideStaticClosure: (url) => emittedOutsideStaticClosure.has(url),
  };
}

// Sound alternatives split from their named group by format, so a device downloads only its own
// format's sound bytes (buildRecords' installedPointer).
function groupedArchives(
  classification: Pick<PrecacheClassification, "isDynamicOnly">,
  updateGroup: NonNullable<PrecachePluginOptions["updateGroup"]>,
  alternatives: ReadonlySet<string>,
  listed: ReadonlyMap<string, Uint8Array>,
  playHeaders?: { readonly path: string; readonly url: string },
): ReturnType<typeof archiveGroup>[] {
  // Iterating sorted map keys also gives each group unique member URLs in order.
  // Keyed by the name, then a space and the sound format. Names contain no space.
  const groups = new Map<string, { soundFormat?: string; urls: string[] }>();
  for (const url of [...listed.keys()].sort()) {
    if (url === playHeaders?.url) {
      continue;
    }
    const id = updateGroup(classification, url);
    if (typeof id !== "string" || !id || /[^A-Za-z0-9._:-]/.test(id)) {
      throw new TypeError(
        `updateGroup(${JSON.stringify(url)}) must return a nonempty group identifier ` +
          "using letters, digits, '.', '_', ':', or '-'",
      );
    }
    const soundFormat = alternatives.has(url) ? soundFormatOf(url) : undefined;
    const key = soundFormat === undefined ? id : `${id} ${soundFormat}`;
    const group = groups.get(key) ?? {
      ...(soundFormat === undefined ? {} : { soundFormat }),
      urls: [],
    };
    group.urls.push(url);
    if (url === playHeaders?.path) {
      group.urls.push(playHeaders.url);
    }
    groups.set(key, group);
  }
  if (groups.size > MAX_UPDATE_UNITS) {
    throw new RangeError(
      `updateGroup selected ${groups.size} groups, counting each sound format separately. ` +
        `Combine groups to stay at or below ${MAX_UPDATE_UNITS}`,
    );
  }
  return [...groups.keys()].sort().map((key) => {
    const { soundFormat, urls } = groups.get(key)!;
    try {
      return archiveGroup({ soundFormat }, listed, urls.sort());
    } catch (error) {
      throw new TypeError(`update group ${JSON.stringify(key)}: ${(error as Error).message}`, {
        cause: error,
      });
    }
  });
}

function packFiles(
  maxBytes: number,
  sounds: HashedFiles["sounds"],
  contents: ReadonlyMap<string, Uint8Array>,
  digests: ReadonlyMap<string, string>,
): { pack: BuildPack; source: Uint8Array }[] {
  const alternatives = new Set(Object.values(sounds).flat());
  const groups = new Map<string, string[]>();
  for (const url of [...contents.keys()].sort()) {
    const size = contents.get(url)!.byteLength;
    if (size === 0 || size > maxBytes || packContentType(url) === undefined) {
      continue;
    }
    // Keep sound alternatives in packs that can be dropped together for another format.
    const key = alternatives.has(url) ? `sound:${soundFormatOf(url)}` : "files";
    const group = groups.get(key) ?? [];
    group.push(url);
    groups.set(key, group);
  }
  const packs: { pack: BuildPack; source: Uint8Array }[] = [];
  const add = (members: string[]) => {
    if (members.length > 1) {
      const decoded = Buffer.concat(members.map((url) => contents.get(url)!));
      const source = deterministicGzip(decoded);
      if (source.byteLength >= decoded.byteLength) {
        return;
      }
      const identity = JSON.stringify([
        sha256Hex(source),
        members.map((url) => [url, digests.get(url)]),
      ]);
      const digest = sha256Hex(new TextEncoder().encode(identity));
      packs.push({
        pack: {
          encodedByteSize: source.byteLength,
          encoding: "gzip",
          members,
          url: buildPackUrl(digest),
        },
        source,
      });
    }
  };
  for (const group of groups.values()) {
    let members: string[] = [];
    let bytes = 0;
    for (const url of group) {
      const size = contents.get(url)!.byteLength;
      if (size > maxBytes - bytes) {
        add(members);
        members = [];
        bytes = 0;
      }
      members.push(url);
      bytes += size;
    }
    add(members);
  }
  return packs;
}

// Builds the service worker as one self-contained classic script, and writes the build's
// manifest and pointer into the build output. The manifest, at buildManifestUrl(version), lists
// every file the complete build needs offline with its full SHA-256 and byte size: the page, the
// build output it loads, the public files it links, the web app manifest's icons, the public
// files publicFiles names, which it also writes into the output, and the hashed files
// hashedFiles names, every sound alternative included; the page installs the alternatives
// of one format. The pointer, at BUILD_POINTER_URL, names the current version, its buildId and
// its manifest URL. The version changes with any listed file's content and with the buildId,
// sounds or boot files.
//
// Games serve these files with build/securityHeaders' TRANSPORT_FILE_RULES: the pointer with
// Cache-Control: no-store, so every launch and resume reads the deployed build, and each
// manifest, pack, group and archive part as immutable, since its name changes with its content.
export function precachePlugin({
  boot,
  buildId,
  groupedFirstInstall,
  hashedFiles = () => ({ sounds: {}, urls: [] }),
  omitDecodedGroupCopies,
  packs,
  pageHtmlFile,
  policy,
  publicFiles,
  serviceWorkerFileName = DEFAULT_SERVICE_WORKER_FILE_NAME,
  serviceWorkerSource,
  updateGroup,
}: PrecachePluginOptions): Plugin {
  if (packs !== undefined && (!Number.isSafeInteger(packs.maxBytes) || packs.maxBytes < 1)) {
    throw new RangeError("precache: packs.maxBytes must be a positive safe integer");
  }
  if (groupedFirstInstall !== undefined) {
    if (updateGroup === undefined) {
      throw new TypeError("precache: groupedFirstInstall requires updateGroup");
    }
    if (packs !== undefined) {
      throw new TypeError("precache: groupedFirstInstall cannot be combined with packs");
    }
    if (
      groupedFirstInstall.archiveOnly === undefined &&
      groupedFirstInstall.deferDynamicImports !== true
    ) {
      throw new TypeError("precache: groupedFirstInstall needs archiveOnly or deferDynamicImports");
    }
  }
  if (omitDecodedGroupCopies === true && updateGroup === undefined) {
    throw new TypeError("precache: omitDecodedGroupCopies requires updateGroup");
  }
  let root: string;
  let config: ResolvedConfig;
  // The URLs publicFiles named in this build.
  let publicUrls: readonly string[] = [];
  const checkIdentity = () => {
    if (!isBuildId(buildId) || gitBuildMetadata(root, process.env).buildId !== buildId) {
      throw new Error("precache: buildId requires a matching clean source and full buildId");
    }
  };
  return {
    apply: "build",
    async buildEnd(error) {
      publicUrls = [];
      if (error !== undefined || publicFiles === undefined) {
        return;
      }
      const { publicDir } = this.environment.config;
      const read = (url: string): Promise<Uint8Array> =>
        requirePublicFile({ fs: this.fs, publicDir }, url);
      // Every file under a directory, depth first, listing one directory at a time.
      const files = async (directory: string): Promise<string[]> => {
        const dir = directory.replace(/\/+$/, "");
        if (outsidePublicDirectory(`${dir}/`)) {
          throw new Error(`${directory} is not a root-relative directory in the public directory`);
        }
        // Without a public directory, no directory holds a file.
        if (publicDir === "") {
          return [];
        }
        const entries = await this.fs
          .readdir(`${publicDir}${dir}`, { withFileTypes: true })
          .catch((listError: unknown) => {
            if ((listError as NodeJS.ErrnoException).code === "ENOENT") {
              return [];
            }
            throw listError;
          });
        const found: string[] = [];
        for (const entry of entries) {
          const url = `${dir}/${entry.name}`;
          if (entry.isDirectory()) {
            // eslint-disable-next-line no-await-in-loop
            found.push(...(await files(url)));
          } else if (entry.isFile()) {
            found.push(url);
          }
        }
        return found.sort();
      };
      try {
        const urls = [...new Set(await publicFiles({ files, read }))];
        const sources = await mapLimit(
          READ_LIMIT,
          async (url) => [url, await read(url)] as const,
          urls,
        );
        for (const [url, source] of sources) {
          this.emitFile({ fileName: url.slice(1), source, type: "asset" });
        }
        publicUrls = urls;
      } catch (publicError) {
        this.error(`precache: publicFiles: ${(publicError as Error).message}`);
      }
    },
    async buildStart() {
      const worker = await classicWorker(config, serviceWorkerFileName, serviceWorkerSource);
      for (const file of worker.watchFiles) {
        this.addWatchFile(file);
      }
      this.emitFile({ fileName: serviceWorkerFileName, source: worker.code, type: "asset" });
    },
    configResolved(resolved) {
      config = resolved;
      root = config.root;
      // The version takes only the name and size of a file under hashedAssetPrefix, so the prefix
      // must hold only Vite's content-hashed output, or a same-size edit would not update devices.
      const assetsDir = config.build.assetsDir.replace(/^\/+|\/+$/g, "");
      if (assetsDir === "") {
        throw new Error("precache: build.assetsDir must name a directory for hashed output");
      }
      if (policy.hashedAssetPrefix !== `/${assetsDir}/`) {
        throw new Error(
          `precache: policy.hashedAssetPrefix ${JSON.stringify(policy.hashedAssetPrefix)} must ` +
            `be "/${assetsDir}/", the root-relative build.assetsDir`,
        );
      }
      if (buildId !== undefined) {
        checkIdentity();
        if (config.define?.__BUILD_ID__ !== JSON.stringify(buildId)) {
          throw new Error("precache: app __BUILD_ID__ must match the precache buildId");
        }
      }
    },
    enforce: "post",
    generateBundle: {
      async handler(_options, bundle) {
        const decoder = new TextDecoder();
        const decode = (bytes: Uint8Array) => decoder.decode(bytes);
        const classification =
          updateGroup === undefined ? undefined : classifyBundle(decode, bundle);
        const { publicDir } = this.environment.config;
        const encoder = new TextEncoder();
        const bundleBytes = (url: string): Uint8Array | undefined => {
          const file = bundle[url.slice(1)];
          if (file === undefined) {
            return undefined;
          }
          const content = file.type === "chunk" ? file.code : file.source;
          return typeof content === "string" ? encoder.encode(content) : content;
        };
        const requiredBundleBytes = (url: string): Uint8Array => {
          const bytes = bundleBytes(url);
          if (bytes === undefined) {
            return this.error(`precache: ${url} is not in the build output`);
          }
          return bytes;
        };
        // A linked public file or manifest icon the build cannot read would leave the offline page
        // incomplete, so it fails the build: a URL outside the public directory, a missing file
        // or any other read error.
        const readPublicFile = async (url: string): Promise<Uint8Array> => {
          try {
            return await requirePublicFile({ fs: this.fs, publicDir }, url);
          } catch (error) {
            return this.error(`precache: ${(error as Error).message}`);
          }
        };
        // The icons a web app manifest names, each a root-relative URL.
        const manifestIcons = (url: string, bytes: Uint8Array): string[] => {
          let json: unknown;
          try {
            json = JSON.parse(decoder.decode(bytes));
          } catch (error) {
            return this.error(`precache: ${url} is not JSON: ${(error as Error).message}`);
          }
          try {
            return webManifestIconUrls(json);
          } catch (error) {
            return this.error(`precache: ${url}: ${(error as Error).message}`);
          }
        };

        const pageHtml = bundleBytes(`/${pageHtmlFile}`);
        if (pageHtml === undefined) {
          this.error(`precache: ${pageHtmlFile} is not in the build output`);
        }
        const pageUrls = rootRelativeUrls(decoder.decode(pageHtml));
        const bundleUrls = bundleDependencies(
          bundle as Readonly<Record<string, BundleFile>>,
          pageUrls.map((url) => url.slice(1)),
        ).map((fileName) => `/${fileName}`);
        const contents = new Map<string, Uint8Array>([[cacheKeyFor(`/${pageHtmlFile}`), pageHtml]]);
        for (const url of bundleUrls) {
          contents.set(cacheKeyFor(url), requiredBundleBytes(url));
        }

        let hashed: HashedFiles = { sounds: {}, urls: [] };
        try {
          hashed = hashedFiles(bundleBytes);
        } catch (error) {
          this.error(`precache: ${(error as Error).message}`);
        }
        hashed = { ...hashed, urls: [...publicUrls, ...hashed.urls] };
        const soundUrls = Object.values(hashed.sounds).flat();
        const missing = [...hashed.urls, ...soundUrls].filter((url) => !(url.slice(1) in bundle));
        if (missing.length > 0) {
          this.error(`precache: ${missing.join(", ")} are named but not in the build output`);
        }
        for (const url of hashed.urls) {
          contents.set(cacheKeyFor(url), requiredBundleBytes(url));
        }

        // The public files the page links, and the icons each web app manifest names, read from
        // the build output where a plugin wrote them there (hashedIconsPlugin's manifest and
        // hashed icons) and otherwise from the public directory. The loop also visits the URLs
        // pushed onto linkedUrls while it runs.
        const linkedUrls = pageUrls.filter(
          (url) => !(url.slice(1) in bundle) || url.endsWith(".webmanifest"),
        );
        for (const url of linkedUrls) {
          if (contents.has(cacheKeyFor(url)) && !url.endsWith(".webmanifest")) {
            continue;
          }
          // Each file's references are only known once it is read, so reads run one at a time.
          // eslint-disable-next-line no-await-in-loop
          const bytes = bundleBytes(url) ?? (await readPublicFile(url));
          contents.set(cacheKeyFor(url), bytes);
          if (url.endsWith(".webmanifest")) {
            const icons = manifestIcons(url, bytes);
            linkedUrls.push(...icons.filter((icon) => !linkedUrls.includes(icon)));
          }
        }

        // Every listed file, sound alternatives included, by its content.
        const listed = new Map([
          ...contents,
          ...soundUrls.map((url) => [cacheKeyFor(url), requiredBundleBytes(url)] as const),
        ]);
        if (
          [...listed.keys(), ...Object.keys(bundle).map((name) => `/${name}`)].some((path) =>
            path.startsWith(PLAY_HEADERS_PREFIX),
          )
        ) {
          this.error("precache: Play response headers use a reserved URL prefix");
        }
        if (publicDir && config.build.copyPublicDir) {
          const paths = await this.fs.readdir(publicDir).catch((error: unknown) => {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") {
              return [];
            }
            throw error;
          });
          if (paths.some((name) => `/${name}`.startsWith(PLAY_HEADERS_PREFIX))) {
            this.error("precache: Play response headers use a reserved URL prefix in publicDir");
          }
        }
        if (updateGroup === undefined && listed.size > MAX_UPDATE_UNITS) {
          this.error(
            `precache: specific-file updates list ${listed.size} files. Reduce the list to ` +
              `${MAX_UPDATE_UNITS} files or provide updateGroup`,
          );
        }
        const sounds = Object.fromEntries(
          Object.entries(hashed.sounds)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([logical, urls]) => [logical, [...new Set(urls.map(cacheKeyFor))]]),
        );
        const discovery: HashedFiles = Object.freeze({
          sounds: Object.freeze(
            Object.fromEntries(
              Object.entries(sounds).map(([logical, urls]) => [logical, Object.freeze([...urls])]),
            ),
          ),
          urls: Object.freeze([...contents.keys()].sort()),
        });
        if (buildId !== undefined) {
          checkIdentity();
        }
        let playHeaders: { path: string; url: string } | undefined;
        const readRules = securityHeaderRules.get(config);
        if (groupedFirstInstall !== undefined && readRules !== undefined) {
          if (emittedSecurityHeaders.delete(this.environment)) {
            this.error(
              "Grouped Play response headers require precachePlugin before securityHeadersPlugin",
            );
          }
          const rules = await readRules(this, bundle);
          const record = playHeaderPolicy(rules, pageHtmlFile, pageHtml);
          expectedPlayHeaders.set(this.environment, { fileName: pageHtmlFile, policy: record });
          if (record !== undefined) {
            const bytes = encoder.encode(record);
            const url = playHeadersUrl(sha256Hex(bytes));
            playHeaders = { path: cacheKeyFor(`/${pageHtmlFile}`), url };
            listed.set(url, bytes);
          }
        }
        let grouped: ReturnType<typeof groupedArchives> | undefined;
        if (updateGroup !== undefined) {
          try {
            grouped = groupedArchives(
              classification!,
              updateGroup,
              new Set(Object.values(sounds).flat()),
              listed,
              playHeaders,
            );
          } catch (error) {
            this.error(`precache: ${(error as Error).message}`);
          }
        }
        const groups = grouped?.map(({ archive }) => archive);
        // A group's decoded archive names it, so the version stays independent of its transport.
        const groupIdentities = groups?.map(({ byteSize, schema, sha256, soundFormat }) => ({
          byteSize,
          schema,
          sha256,
          ...(soundFormat === undefined ? {} : { soundFormat }),
        }));
        const archiveOnlyUrls: string[] = [];
        if (groupedFirstInstall !== undefined) {
          const directUrls = new Set(
            [...pageUrls, ...linkedUrls, `/${pageHtmlFile}`, `/${serviceWorkerFileName}`].map(
              cacheKeyFor,
            ),
          );
          // The static closure of every entry and page link, with the url() files of the
          // stylesheets it holds. Lazy imports, and stylesheets only they reach, are excluded.
          const roots = [
            ...bundleRoots(decode, bundle),
            ...[...directUrls].map((url) => url.slice(1)),
          ];
          const directFiles = new Set(staticBundleDependencies(bundle, roots));
          for (const fileName of directFiles) {
            directUrls.add(cacheKeyFor(`/${fileName}`));
          }
          const deferredUrls = new Set(
            groupedFirstInstall.deferDynamicImports === true
              ? dynamicOnlyBundleFiles(directFiles, bundle, roots).map((fileName) =>
                  cacheKeyFor(`/${fileName}`),
                )
              : [],
          );

          for (const url of [...listed.keys()].sort()) {
            if (url === playHeaders?.url) {
              continue;
            }
            if (
              !deferredUrls.has(url) &&
              groupedFirstInstall.archiveOnly?.(classification!, url) !== true
            ) {
              continue;
            }
            if (directUrls.has(url)) {
              this.error(`precache: groupedFirstInstall must serve bootstrap URL ${url} directly`);
            }
            const fileName = url.slice(1);
            if (!Object.hasOwn(bundle, fileName)) {
              this.error(
                `precache: groupedFirstInstall cannot prune ${url} outside the Rollup output`,
              );
            }
            archiveOnlyUrls.push(url);
          }
          if (publicDir && config.build.copyPublicDir) {
            await Promise.all(
              archiveOnlyUrls.map(async (url) => {
                try {
                  await this.fs.lstat(`${publicDir}${url}`);
                } catch (error) {
                  if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                    return;
                  }
                  throw error;
                }
                this.error(
                  `precache: groupedFirstInstall cannot prune ${url} also copied from publicDir`,
                );
              }),
            );
          }
        }
        const byteSizes = new Map([...listed].map(([url, bytes]) => [url, bytes.byteLength]));
        const sha256s = new Map([...listed].map(([url, bytes]) => [url, sha256Hex(bytes)]));
        const bootUrls = [...(boot?.(discovery) ?? [])];
        const packAssets =
          packs === undefined ? [] : packFiles(packs.maxBytes, sounds, listed, sha256s);
        const packIndex = packAssets.map(({ pack }) => pack);
        const recordedBuildId = buildId ?? UNKNOWN_BUILD_ID;
        // Hashed build output contributes its name and size, as its name changes with its content.
        const contentHashes = new Map(
          [...listed].map(([url, bytes]) => [
            url,
            isHashedAssetUrl(policy, url) ? "" : contentHash(bytes),
          ]),
        );
        const identity = JSON.stringify({
          ...(groupedFirstInstall === undefined ? {} : { archiveOnly: archiveOnlyUrls }),
          boot: bootUrls,
          buildId: recordedBuildId,
          ...(groupedFirstInstall === undefined ? {} : { groupedFirstInstall: true }),
          ...(groupIdentities === undefined ? {} : { groups: groupIdentities }),
          ...(packIndex.length === 0 ? {} : { packs: packIndex }),
          sounds,
        });
        const fingerprint = `${precacheFingerprint(policy, contentHashes, byteSizes)}\n${identity}`;

        const createManifest = (): BuildManifest => {
          try {
            return createBuildManifest({
              boot: bootUrls,
              buildId: recordedBuildId,
              files: [...listed.keys()].map((url) => ({
                byteSize: byteSizes.get(url)!,
                sha256: sha256s.get(url)!,
                url,
              })),
              ...(packIndex.length === 0 ? {} : { packs: packIndex }),
              sounds,
              version: sha256Hex(encoder.encode(fingerprint)).slice(0, 16),
            });
          } catch (error) {
            return this.error(`precache: ${(error as Error).message}`);
          }
        };
        const manifest = createManifest();
        const updateAssets: { fileName: string; source: Uint8Array; type: "asset" }[] = [];
        if (grouped !== undefined) {
          for (const { archive, decoded, encoded } of grouped) {
            updateAssets.push({
              fileName: buildGroupUrl(archive).slice(1),
              source: encoded,
              type: "asset",
            });
            // CLEANUP (added 2026-11-25): pages on GameKit 0.72.0 and earlier stage groups only
            // from the decoded archive at this path. A game sets omitDecodedGroupCopies once its
            // installed devices have staged a build from GameKit 0.73.0 or later. Remove this copy
            // and the option, in a minor release, once every grouped game sets it.
            if (omitDecodedGroupCopies !== true) {
              updateAssets.push({
                fileName: buildArchivePartUrl(archive, 0).slice(1),
                source: decoded,
                type: "asset",
              });
            }
          }
        }
        const manifestFileName = buildManifestUrl(manifest.version).slice(1);
        const pointerFileName = BUILD_POINTER_URL.slice(1);
        for (const fileName of [
          manifestFileName,
          pointerFileName,
          ...packIndex.map(({ url }) => url.slice(1)),
          ...updateAssets.map(({ fileName }) => fileName),
        ]) {
          if (fileName in bundle) {
            this.error(`precache: ${fileName} is reserved for the build manifest`);
          }
        }
        for (const url of archiveOnlyUrls) {
          delete bundle[url.slice(1)];
        }
        for (const { pack, source } of packAssets) {
          this.emitFile({
            fileName: pack.url.slice(1),
            source,
            type: "asset",
          });
        }
        for (const asset of updateAssets) {
          this.emitFile(asset);
        }
        this.emitFile({
          fileName: manifestFileName,
          source: JSON.stringify(manifest),
          type: "asset",
        });
        let pointer: BuildPointer | undefined;
        try {
          pointer = validateBuildPointer({
            ...createBuildPointer(manifest),
            ...(groupedFirstInstall === undefined ? {} : { groupedFirstInstall: true }),
            ...(groups === undefined ? {} : { groups }),
          });
        } catch (error) {
          this.error(`precache: ${(error as Error).message}`);
        }
        this.emitFile({
          fileName: pointerFileName,
          source: JSON.stringify(pointer),
          type: "asset",
        });
      },
      order: "post",
    },
    name: "game-kit-precache",
  };
}
