import { createHash } from "node:crypto";

import type { Plugin, Rolldown } from "vite";

import { mapLimit, READ_LIMIT } from "../../mapLimit.ts";
import {
  conflictingRules,
  type Directives,
  GAME_BASE_DIRECTIVES,
  HASHED_ASSET_PATH,
  headersFile,
  type HeadersRule,
  type HtmlPage,
  inlineBlocks,
  type PageNeeds,
  type PageRule,
  pageRules,
  servedPath,
  sha256Source,
  unhashedAssets,
  VITE_HASHED_NAME,
} from "../securityHeaders.ts";
import {
  emittedSecurityHeaders,
  expectedPlayHeaders,
  playHeaderPolicy,
  type SecurityHeaderContext,
  securityHeaderRules,
} from "./playHeaderPolicy.ts";

interface SecurityHeadersOptions {
  // Every page's policy before its rule's sources and hashes are added. GAME_BASE_DIRECTIVES
  // when unset.
  readonly base?: Directives;
  // Fails the build for a page: the reason it is wrong, or undefined when it is not.
  readonly checkPage?: (page: HtmlPage) => string | undefined;
  // Written before the page rules: headers on every response and on files rather than pages,
  // such as GAME_FILE_RULES. Two rules that set the same header on one path fail the build.
  readonly fileRules: readonly HeadersRule[];
  // Where the build writes its content-hashed files, as a _headers path pattern: the build fails
  // for a file there whose name does not match hashedName. HASHED_ASSET_PATH ("/assets/*") when
  // unset.
  readonly hashedAssetPath?: string;
  // A content-hashed output name. Defaults to VITE_HASHED_NAME, Vite's default naming.
  readonly hashedName?: RegExp;
  // The _headers file's first comment line.
  readonly heading: string;
  // Each built or public HTML page must match exactly one, or the build fails: two matching
  // policies would join into one header and the browser would enforce both.
  readonly pageRules: readonly PageRule[];
}

export const HEADERS_FILE_NAME = "_headers";

// The CSP hash source for a block, over its UTF-8 bytes as the browser hashes them.
function cspHash(text: string): string {
  return sha256Source(createHash("sha256").update(text, "utf8").digest("base64"));
}

// The HTML pages the build ships: the bundle's HTML assets, then the public directory's HTML
// files.
async function readPages(
  context: SecurityHeaderContext,
  bundle: Rolldown.OutputBundle,
): Promise<HtmlPage[]> {
  const { publicDir } = context.environment.config;
  const decoder = new TextDecoder();
  const readPublic = async (path: string): Promise<string> =>
    decoder.decode(await context.fs.readFile(`${publicDir}/${path}`));

  // The public directory's HTML files, depth first in directory order, listing one
  // directory at a time.
  const publicHtml = async (dir: string): Promise<string[]> => {
    const entries = await context.fs.readdir(`${publicDir}/${dir}`, { withFileTypes: true });
    const found: string[] = [];
    for (const entry of entries) {
      const path = dir === "" ? entry.name : `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        // eslint-disable-next-line no-await-in-loop
        found.push(...(await publicHtml(path)));
      } else if (entry.isFile() && path.endsWith(".html")) {
        found.push(path);
      }
    }
    return found;
  };

  // Vite resolves a disabled public directory to "", and keeps the path of a missing one.
  const publicFiles =
    publicDir === ""
      ? []
      : await publicHtml("").catch((error: unknown) => {
          if ((error as { code?: unknown } | undefined)?.code === "ENOENT") {
            return [];
          }
          throw error;
        });
  return [
    ...Object.values(bundle).flatMap((file) =>
      file.type === "asset" && file.fileName.endsWith(".html") && typeof file.source === "string"
        ? [{ fileName: file.fileName, html: file.source }]
        : [],
    ),
    ...(await mapLimit(
      READ_LIMIT,
      async (fileName) => ({ fileName, html: await readPublic(fileName) }),
      publicFiles,
    )),
  ];
}

// Writes _headers for Cloudflare into the build output: the file rules, then a
// Content-Security-Policy per page rule with the hashes of every inline <script> and <style> in
// the built pages and the pages copied from the public directory. Fails the build for a page
// checkPage rejects, for file rules that set one header twice on a path, and for an unhashed file
// under the hashed asset path.
export function securityHeadersPlugin(options: SecurityHeadersOptions): Plugin {
  const base = options.base ?? GAME_BASE_DIRECTIVES;
  const hashedAssetPath = options.hashedAssetPath ?? HASHED_ASSET_PATH;
  const hashedName = options.hashedName ?? VITE_HASHED_NAME;
  const resolveRules = (pages: readonly HtmlPage[]) => {
    const needs = new Map<string, PageNeeds>(
      pages.map(({ fileName, html }) => {
        const { scripts, styles } = inlineBlocks(html);
        const pageNeeds: PageNeeds = {
          scriptHashes: scripts.map(cspHash),
          styleHashes: styles.map(cspHash),
        };
        return [servedPath(fileName), pageNeeds] as const;
      }),
    );

    return [...options.fileRules, ...pageRules(base, options.pageRules, needs)];
  };
  return {
    apply: "build",
    configResolved(config) {
      securityHeaderRules.set(config, async (context, bundle) =>
        resolveRules(await readPages(context, bundle)),
      );
    },

    enforce: "post",
    generateBundle: {
      async handler(_options, bundle) {
        const pages = await readPages(this, bundle);
        for (const page of pages) {
          const problem = options.checkPage?.(page);
          if (problem !== undefined) {
            this.error(`security headers: ${problem}`);
          }
        }

        const conflicts = conflictingRules(options.fileRules);
        if (conflicts.length > 0) {
          this.error(`security headers: file rules repeat ${conflicts.join(", ")}`);
        }

        const unhashed = unhashedAssets(hashedAssetPath, hashedName, Object.keys(bundle));
        if (unhashed.length > 0) {
          this.error(
            `security headers: ${unhashed.join(", ")} is under ${hashedAssetPath}, but ` +
              "its name has no content hash",
          );
        }

        let rules: HeadersRule[];
        try {
          rules = resolveRules(pages);
        } catch (error) {
          this.error(`security headers: ${(error as Error).message}`);
        }
        const expected = expectedPlayHeaders.get(this.environment);
        if (expected !== undefined) {
          expectedPlayHeaders.delete(this.environment);
          const page = bundle[expected.fileName];
          if (
            page?.type !== "asset" ||
            playHeaderPolicy(rules, expected.fileName, page.source) !== expected.policy
          ) {
            this.error("security headers: Play policy changed after precache");
          }
        } else {
          emittedSecurityHeaders.add(this.environment);
        }
        this.emitFile({
          fileName: HEADERS_FILE_NAME,
          source: headersFile(options.heading, rules),
          type: "asset",
        });
      },
      order: "post",
    },
    name: "game-kit-security-headers",
  };
}
