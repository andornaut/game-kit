import type { Plugin } from "vite";

import { mapLimit, READ_LIMIT } from "../../mapLimit.ts";
import { hashIcons, pageIconUrls } from "../hashedIcons.ts";
import { webManifestIconUrls } from "../precacheList.ts";
import { contentHash } from "./contentHash.ts";

export interface HashedIconsPluginOptions {
  // The icons to hash, as root-relative URLs of files in the public directory, e.g.
  // "/icons/icon-192.png": every icon the web app manifest names and every favicon and
  // apple-touch-icon a built page links.
  readonly icons: readonly string[];
  // The web app manifest's URL; it keeps its name, as a launched app fetches it by that name.
  // "/manifest.webmanifest" when unset.
  readonly webManifest?: string;
}

// In a build, writes each icon again under its content-hashed name in Vite's assets directory
// (../hashedIcons), beside Vite's own hashed output, and points
// every built page and the web app manifest there. The manifest is written into the build output
// under its own name with its icons rewritten, so precachePlugin precaches the hashed icons it
// names. Fails the build for a listed icon that is missing or that nothing names, and for an
// icon a built page links (pageIconUrls) or the manifest names that icons does not list, which
// would ship under its plain name. Runs after Vite has written the pages and before
// precachePlugin reads them.
export function hashedIconsPlugin({
  icons,
  webManifest = "/manifest.webmanifest",
}: HashedIconsPluginOptions): Plugin {
  return {
    apply: "build",
    enforce: "post",
    async generateBundle(_options, bundle) {
      const { build, publicDir } = this.environment.config;
      // A missing file fails the build as absent from the public directory, and any other read
      // error with its own code and message.
      const read = async (url: string) => {
        try {
          return await this.fs.readFile(`${publicDir}${url}`);
        } catch (error) {
          const { code, message } = error as NodeJS.ErrnoException;
          if (code === "ENOENT") {
            return this.error(`hashed icons: ${url} is not in ${publicDir}`);
          }
          const detail =
            code === undefined || message.startsWith(`${code}:`) ? message : `${code}: ${message}`;
          return this.error(`hashed icons: cannot read ${url} in ${publicDir}: ${detail}`);
        }
      };
      const decoder = new TextDecoder();
      const iconFiles = new Map(
        await mapLimit(READ_LIMIT, async (url) => [url, await read(url)] as const, icons),
      );
      const pages = Object.values(bundle).filter(
        (file) => file.type === "asset" && file.fileName.endsWith(".html"),
      );
      const texts = new Map([
        [webManifest.slice(1), decoder.decode(await read(webManifest))],
        ...pages.map((page) => {
          const { source } = page as { source: string | Uint8Array };
          return [
            page.fileName,
            typeof source === "string" ? source : decoder.decode(source),
          ] as const;
        }),
      ]);
      const manifestName = webManifest.slice(1);
      let manifestIcons: string[] = [];
      try {
        manifestIcons = webManifestIconUrls(JSON.parse(texts.get(manifestName) ?? ""));
      } catch (error) {
        this.error(`hashed icons: ${webManifest} is not JSON: ${(error as Error).message}`);
      }
      const listed = new Set(icons);
      const unlisted = [
        ...pages.map(
          (page) => [page.fileName, pageIconUrls(texts.get(page.fileName) ?? "")] as const,
        ),
        [manifestName, manifestIcons] as const,
      ].flatMap(([name, urls]) =>
        urls.filter((url) => !listed.has(url)).map((url) => `${url} (${name})`),
      );
      if (unlisted.length > 0) {
        this.error(`hashed icons: icons does not list ${unlisted.join(", ")}`);
      }
      const hashed = hashIcons(contentHash, build.assetsDir, iconFiles, texts);
      if (hashed.unreferenced.length > 0) {
        this.error(`hashed icons: no page or manifest names ${hashed.unreferenced.join(", ")}`);
      }
      for (const [url, source] of hashed.files) {
        this.emitFile({ fileName: url.slice(1), source, type: "asset" });
      }
      for (const page of pages) {
        (page as { source: string }).source = hashed.texts.get(page.fileName) ?? "";
      }
      this.emitFile({
        fileName: webManifest.slice(1),
        source: hashed.texts.get(webManifest.slice(1)) ?? "",
        type: "asset",
      });
    },
    name: "game-kit-hashed-icons",
  };
}
