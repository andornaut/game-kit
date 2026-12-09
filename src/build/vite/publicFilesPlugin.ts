import type { Plugin } from "vite";

import { mapLimit, READ_LIMIT } from "../../mapLimit.ts";
import { quotedRootRelativeUrls } from "../precacheList.ts";

// Which shipped files name public files, and how to read the URLs they name.
export interface PublicFilesScan {
  // The output and public file names whose text is read, e.g. /\.(?:css|html)$/.
  readonly files: RegExp;
  // The root-relative URLs a file's text names. Each is read without its query or fragment.
  readonly urls: (text: string) => readonly string[];
}

export interface PublicFilesPluginOptions {
  // Root-relative URLs of public files the build ships though no shipped file names them, such
  // as /favicon.ico, which browsers request without a link. The build fails for one the public
  // directory lacks.
  readonly always?: readonly string[];
  // DEFAULT_PUBLIC_FILES_SCAN when unset.
  readonly scan?: PublicFilesScan;
}

// Every root-relative URL opening a quoted string or url() in a page, stylesheet or script.
export const DEFAULT_PUBLIC_FILES_SCAN: PublicFilesScan = {
  files: /\.(?:css|html|js)$/,
  urls: quotedRootRelativeUrls,
};

// A URL that cannot name a file inside the public directory.
function outside(url: string): boolean {
  return !url.startsWith("/") || url.startsWith("//") || url.split("/").includes("..");
}

// A URL without its query or fragment.
function filePath(url: string): string {
  return url.split(/[?#]/, 1)[0] ?? "";
}

// Pages and stylesheets, whose named files must exist.
const LINKING_FILE = /\.(?:css|html)$/;

// Whether a URL's last path segment has a file extension, as a route such as /play/ does not.
function namesFile(url: string): boolean {
  return /\.[^./]+$/.test(url);
}

// In a build, writes into the output only the public files it uses, in place of Vite's copy of
// the whole public directory, so development-only files stay out of the deployment: each file
// in always, each public file a scanned output file names, and in turn each one a shipped
// scanned public file names. A URL the output already holds is left to it. A file in always, or
// a URL with a file extension that a scanned page or stylesheet names, fails the build when
// neither the output nor the public directory holds it; other missing URLs, such as routes and
// a script's strings, are skipped. Turns off build.copyPublicDir and fails the build if another
// plugin turns it back on. List it after the plugins that write pages and emit files
// (hashedIconsPlugin's manifest among them) and before precachePlugin, which reads what it
// writes.
export function publicFilesPlugin({
  always = [],
  scan = DEFAULT_PUBLIC_FILES_SCAN,
}: PublicFilesPluginOptions = {}): Plugin {
  return {
    apply: "build",
    config: () => ({ build: { copyPublicDir: false } }),
    enforce: "post",
    generateBundle: {
      async handler(_options, bundle) {
        const { build, publicDir } = this.environment.config;
        if (build.copyPublicDir) {
          this.error("public files: the build must not copy the whole public directory");
        }
        const decoder = new TextDecoder();
        // A public file's bytes, or undefined when the public directory holds no file there.
        const readPublic = async (url: string): Promise<Uint8Array | undefined> => {
          if (outside(url)) {
            return undefined;
          }
          try {
            return await this.fs.readFile(`${publicDir}${url}`);
          } catch (error) {
            const { code } = error as NodeJS.ErrnoException;
            if (code === "EISDIR" || code === "ENOENT" || code === "ENOTDIR") {
              return undefined;
            }
            throw error;
          }
        };
        // The page or stylesheet that first names each file URL, which must exist.
        const linked = new Map<string, string>();
        const named = (fileName: string, text: () => string): string[] => {
          if (!scan.files.test(fileName)) {
            return [];
          }
          const urls = scan.urls(text()).map(filePath);
          if (LINKING_FILE.test(fileName)) {
            for (const url of urls) {
              if (namesFile(url) && !linked.has(url)) {
                linked.set(url, fileName);
              }
            }
          }
          return urls;
        };

        const shipped = new Map<string, Uint8Array>();
        // Every URL read or left to the output, so each is visited once.
        const seen = new Set<string>();
        let pending = [
          ...always,
          ...Object.values(bundle).flatMap((file) =>
            named(file.fileName, () => {
              if (file.type === "chunk") {
                return file.code;
              }
              return typeof file.source === "string" ? file.source : decoder.decode(file.source);
            }),
          ),
        ];
        // Each file's references are known only once it is read, so files are read in waves.
        while (pending.length > 0) {
          const wave = [...new Set(pending)].filter(
            (url) => !seen.has(url) && !Object.hasOwn(bundle, url.slice(1)),
          );
          for (const url of wave) {
            seen.add(url);
          }
          // eslint-disable-next-line no-await-in-loop
          const reads = await mapLimit(
            READ_LIMIT,
            async (url) => [url, await readPublic(url)] as const,
            wave,
          );
          pending = [];
          for (const [url, bytes] of reads) {
            if (bytes === undefined) {
              if (always.includes(url)) {
                this.error(`public files: ${url} is not in ${publicDir}`);
              }
              const namer = linked.get(url);
              if (namer !== undefined) {
                this.error(
                  `public files: ${namer} names ${url}, which neither the output nor ` +
                    `${publicDir} holds`,
                );
              }
              continue;
            }
            shipped.set(url, bytes);
            pending.push(...named(url, () => decoder.decode(bytes)));
          }
        }
        for (const [url, source] of shipped) {
          this.emitFile({ fileName: url.slice(1), source, type: "asset" });
        }
      },
      order: "post",
    },
    name: "game-kit-public-files",
  };
}
