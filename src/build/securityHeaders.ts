// The pure parts of vite/securityHeadersPlugin: finding a page's inline blocks, naming their
// hashes, and rendering a Cloudflare _headers file with a Content-Security-Policy per page rule.
import {
  BUILD_POINTER_URL,
  buildArchivePartUrl,
  buildGroupUrl,
  buildManifestUrl,
  buildPackUrl,
} from "../web/pwa/index.ts";

// Rendered in this order.
export const DIRECTIVE_NAMES = [
  "default-src",
  "script-src",
  "style-src",
  "style-src-attr",
  "font-src",
  "img-src",
  "media-src",
  "connect-src",
  "worker-src",
  "manifest-src",
  "object-src",
  "base-uri",
  "form-action",
  "frame-ancestors",
] as const;

export type DirectiveName = (typeof DIRECTIVE_NAMES)[number];

export type Directives = Readonly<Partial<Record<DirectiveName, readonly string[]>>>;

export type HeaderList = readonly (readonly [name: string, value: string])[];

// A group of pages that share one Content-Security-Policy.
export interface PageRule {
  // Written above the rule in _headers.
  readonly comment: string;
  // Sources added to the base directives for these pages.
  readonly directives: Directives;
  // A Cloudflare _headers path pattern: * matches any run of characters, including none.
  readonly path: string;
}

// An HTML page as the build emits it.
export interface HtmlPage {
  readonly html: string;
  // Its file path under the build's output directory, e.g. "play/index.html".
  readonly fileName: string;
}

// What a page needs allowed beyond its rule's sources.
export interface PageNeeds {
  readonly scriptHashes: readonly string[];
  readonly styleHashes: readonly string[];
}

export interface HeadersRule {
  readonly comment: string;
  readonly headers: HeaderList;
  readonly path: string;
}

// The _headers wildcard, standing for a transport URL's content digest or version.
const ANY = "*";

// url with its one occurrence of sample replaced by the wildcard.
function wildcard(sample: string, url: string): string {
  if (url.split(sample).length !== 2) {
    throw new Error(`${url} must contain ${sample} exactly once`);
  }
  return url.replace(sample, () => ANY);
}

const IMMUTABLE = "public, max-age=31536000, immutable";

// Archive bytes the page decodes and verifies itself, so no intermediary may recode them.
const OPAQUE_TRANSPORT: HeaderList = [
  ["Content-Type", "application/octet-stream"],
  ["Cache-Control", `${IMMUTABLE}, no-transform`],
];

// Headers for the URLs precachePlugin writes under /.game-kit/, each path derived from
// web/pwa/buildContract. Spread them into securityHeadersPlugin's fileRules. Each pattern matches
// only its own kind of file and none of the others, so each URL gets one Cache-Control. Only
// the pointer is mutable. Every other file is named by its content's digest, or by a version
// derived from it, so its content never changes. The router script (/sw.js by default) has no
// rule and keeps the platform's revalidating default, so browsers see a new router at the next
// launch. The /.game-kit/records/ paths are Cache Storage keys that are never deployed.
export const TRANSPORT_FILE_RULES: readonly HeadersRule[] = [
  {
    comment:
      "The deployed build's pointer, which every launch and resume reads, so no CDN or browser " +
      "cache may keep it.",
    headers: [["Cache-Control", "no-store"]],
    path: BUILD_POINTER_URL,
  },
  {
    comment: "Each build's manifest, named by its content's version.",
    headers: [["Cache-Control", IMMUTABLE]],
    path: buildManifestUrl(ANY),
  },
  {
    comment: "Each install pack, named by its digest. The page decodes it.",
    headers: OPAQUE_TRANSPORT,
    path: buildPackUrl(ANY),
  },
  {
    comment: "Each gzip update group, named by its decoded archive's digest. The page decodes it.",
    headers: OPAQUE_TRANSPORT,
    path: buildGroupUrl({
      byteSize: 1,
      encodedByteSize: 1,
      encoding: "gzip",
      schema: 1,
      sha256: ANY,
    }),
  },
  {
    comment:
      "Each part of a whole-build archive or decoded update group, named by the archive's " +
      "digest and the part's index.",
    headers: OPAQUE_TRANSPORT,
    path: wildcard(`${ANY}-0`, buildArchivePartUrl({ byteSize: 1, schema: 1, sha256: ANY }, 0)),
  },
];

// The policy every page of a game starts from, before its page rule's sources and hashes: its
// own origin for everything it loads, and no plugins, framing or foreign form targets. Phaser
// loads images, SVG art among them, through blob: URLs and its default textures as data: URIs,
// and plays decoded audio through blob: URLs.
export const GAME_BASE_DIRECTIVES: Directives = {
  "base-uri": ["'self'"],
  "connect-src": ["'self'"],
  "default-src": ["'self'"],
  "font-src": ["'self'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
  "img-src": ["'self'", "data:", "blob:"],
  "manifest-src": ["'self'"],
  "media-src": ["'self'", "blob:"],
  "object-src": ["'none'"],
  "script-src": ["'self'"],
  "style-src": ["'self'"],
  "worker-src": ["'self'"],
};

// The sources Cloudflare Web Analytics needs: its beacon script and its report endpoint. Add them
// to a website page's rule, never to the game's.
export const CLOUDFLARE_ANALYTICS_DIRECTIVES: Directives = {
  "connect-src": ["https://cloudflareinsights.com"],
  "script-src": ["https://static.cloudflareinsights.com"],
};

// Headers on every response. It sets no Cache-Control, so every path no other rule names keeps
// the platform's revalidating default, and a browser sees a new /sw.js at the next launch.
export const COMMON_HEADERS_RULE: HeadersRule = {
  comment:
    "Every response. The game may request fullscreen and hold a screen wake lock; the " +
    "clipboard keeps its default of self.",
  headers: [
    ["X-Content-Type-Options", "nosniff"],
    ["Referrer-Policy", "strict-origin-when-cross-origin"],
    [
      "Permissions-Policy",
      "fullscreen=(self), screen-wake-lock=(self), camera=(), microphone=(), geolocation=(), " +
        "payment=(), usb=()",
    ],
  ],
  path: "/*",
};

// Where Vite writes its content-hashed output, as a _headers path pattern.
export const HASHED_ASSET_PATH = "/assets/*";

export const HASHED_ASSET_RULE: HeadersRule = {
  comment:
    "Content-hashed build output: a changed file gets a new name, so a cached copy never needs " +
    "revalidating.",
  headers: [["Cache-Control", IMMUTABLE]],
  path: HASHED_ASSET_PATH,
};

// The playable game's pages, which an installed build pins byte for byte: no-transform keeps the
// edge from injecting its analytics script.
export const PLAY_FILE_RULE: HeadersRule = {
  comment: "The playable game: revalidated, and never transformed by an intermediary.",
  headers: [["Cache-Control", "public, max-age=0, must-revalidate, no-transform"]],
  path: "/play/*",
};

// Opt in for a game that ships bitmap font descriptors.
export const BITMAP_FONT_RULE: HeadersRule = {
  comment:
    "Bitmap font descriptors, which are XML. Cloudflare types files by extension and serves " +
    "an unknown one untyped, which it does not compress.",
  headers: [["Content-Type", "text/xml; charset=utf-8"]],
  path: "/*.fnt",
};

// A game's file rules: the common headers, the playable game, the hashed output and the
// transport files. Add BITMAP_FONT_RULE for bitmap fonts. No two of them set the same header on
// one path.
export const GAME_FILE_RULES: readonly HeadersRule[] = [
  COMMON_HEADERS_RULE,
  PLAY_FILE_RULE,
  HASHED_ASSET_RULE,
  ...TRANSPORT_FILE_RULES,
];

// The game's page rule, which adds nothing to the base policy: no analytics or other foreign
// sources run in the game.
export const PLAY_PAGE_RULE: PageRule = {
  comment: "The game, without analytics.",
  directives: {},
  path: "/play/*",
};

// Whether some path matches both _headers patterns, where * matches any run of characters.
export function pathPatternsOverlap(a: string, b: string): boolean {
  const seen = new Set<string>();
  const overlap = (i: number, j: number): boolean => {
    const key = `${i} ${j}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    if (i === a.length && j === b.length) {
      return true;
    }
    if (a[i] === "*" || b[j] === "*") {
      // A wildcard either ends, or takes the other pattern's next character or wildcard.
      return (
        (a[i] === "*" && (overlap(i + 1, j) || (j < b.length && overlap(i, j + 1)))) ||
        (b[j] === "*" && (overlap(i, j + 1) || (i < a.length && overlap(i + 1, j))))
      );
    }
    return i < a.length && j < b.length && a[i] === b[j] && overlap(i + 1, j + 1);
  };
  return overlap(0, 0);
}

// Each pair of rules that set the same header on some path, as "<header> on <path> and <path>".
// Cloudflare applies every matching rule and joins a repeated header's values, so such a pair
// would send, for example, two Cache-Control values in one header.
export function conflictingRules(rules: readonly HeadersRule[]): string[] {
  return rules.flatMap((rule, index) =>
    rules.slice(index + 1).flatMap((other) => {
      if (!pathPatternsOverlap(rule.path, other.path)) {
        return [];
      }
      const names = new Set(other.headers.map(([name]) => name.toLowerCase()));
      return rule.headers
        .filter(([name]) => names.has(name.toLowerCase()))
        .map(([name]) => `${name} on ${rule.path} and ${other.path}`);
    }),
  );
}

// A Vite output name with the default pattern: the source's name, a dash, an 8-character content
// hash and the extension.
export const VITE_HASHED_NAME = /-[\w-]{8}\.\w+$/;

// The CSP hash source for a base64 SHA-256 digest of a block's UTF-8 bytes, which is what the
// browser compares against.
export function sha256Source(base64Digest: string): string {
  return `'sha256-${base64Digest}'`;
}

const SCRIPT_PATTERN = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const STYLE_PATTERN = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi;
const SRC_PATTERN = /\ssrc\s*=\s*["']?([^"'\s>]+)/i;

// The text of each inline <script> (one with no src) and each <style> in a page.
export function inlineBlocks(html: string): { scripts: string[]; styles: string[] } {
  const scripts = [...html.matchAll(SCRIPT_PATTERN)]
    .filter(([, attributes]) => !SRC_PATTERN.test(attributes ?? ""))
    .map(([, , text]) => text ?? "");
  const styles = [...html.matchAll(STYLE_PATTERN)].map(([, text]) => text ?? "");
  return { scripts, styles };
}

// The path a page is served at: Cloudflare serves /dir/index.html at /dir/ and /x.html at /x.
export function servedPath(fileName: string): string {
  return `/${fileName.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "")}`;
}

// Whether a _headers path pattern matches a request path.
export function pathMatches(pattern: string, path: string): boolean {
  const source = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}$`).test(path);
}

// The files under hashedAssetPath (a _headers path pattern) whose names do not match hashedName,
// so a long cache lifetime there would keep a stale copy.
export function unhashedAssets(
  hashedAssetPath: string,
  hashedName: RegExp,
  fileNames: readonly string[],
): string[] {
  return fileNames.filter(
    (fileName) => pathMatches(hashedAssetPath, `/${fileName}`) && !hashedName.test(fileName),
  );
}

// One directive per name in DIRECTIVE_NAMES order, each source once.
export function renderPolicy(...layers: readonly Directives[]): string {
  return DIRECTIVE_NAMES.flatMap((name: DirectiveName) => {
    const sources = [...new Set(layers.flatMap((layer) => layer[name] ?? []))];
    return sources.length === 0 ? [] : [`${name} ${sources.join(" ")}`];
  }).join("; ");
}

// Each page rule with its policy: the base, the rule's sources, and the hashes its pages need.
// Throws when a page matches no rule or more than one.
export function pageRules(
  base: Directives,
  rules: readonly PageRule[],
  pages: ReadonlyMap<string, PageNeeds>,
): HeadersRule[] {
  const needsByRule = new Map<PageRule, PageNeeds[]>(rules.map((rule) => [rule, []]));
  for (const [path, needs] of [...pages].sort(([a], [b]) => a.localeCompare(b))) {
    const matching = rules.filter((rule) => pathMatches(rule.path, path));
    if (matching.length !== 1) {
      const names = matching.map((rule) => rule.path).join(", ") || "none";
      throw new Error(`${path} must match exactly one page rule, but matches ${names}`);
    }
    needsByRule.get(matching[0] as PageRule)?.push(needs);
  }
  return rules.map((rule) => {
    const needs = needsByRule.get(rule) ?? [];
    const policy = renderPolicy(base, rule.directives, {
      "script-src": needs.flatMap((need) => need.scriptHashes).sort(),
      "style-src": needs.flatMap((need) => need.styleHashes).sort(),
    });
    return {
      comment: rule.comment,
      headers: [["Content-Security-Policy", policy]],
      path: rule.path,
    };
  });
}

// The _headers file: a heading, then each rule as its comment, its path and indented headers.
export function headersFile(heading: string, rules: readonly HeadersRule[]): string {
  const blocks = rules.map(({ comment, headers, path }) =>
    [`# ${comment}`, path, ...headers.map(([name, value]) => `  ${name}: ${value}`)].join("\n"),
  );
  return `${[`# ${heading}`, ...blocks].join("\n\n")}\n`;
}
