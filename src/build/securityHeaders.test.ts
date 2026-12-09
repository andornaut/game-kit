import { describe, expect, it } from "vitest";

import {
  ACTIVE_RECORD_PATH,
  BUILD_ARCHIVE_PART_BYTES,
  BUILD_POINTER_URL,
  buildArchivePartUrl,
  buildGroupUrl,
  buildManifestUrl,
  buildPackUrl,
  pinRecordPath,
} from "../web/pwa/index.ts";
import {
  BITMAP_FONT_RULE,
  COMMON_HEADERS_RULE,
  conflictingRules,
  type Directives,
  GAME_BASE_DIRECTIVES,
  GAME_FILE_RULES,
  HASHED_ASSET_RULE,
  headersFile,
  type HeadersRule,
  inlineBlocks,
  type PageNeeds,
  type PageRule,
  pageRules,
  pathMatches,
  pathPatternsOverlap,
  PLAY_FILE_RULE,
  renderPolicy,
  servedPath,
  sha256Source,
  TRANSPORT_FILE_RULES,
  unhashedAssets,
  VITE_HASHED_NAME,
} from "./securityHeaders.ts";

describe("sha256Source", () => {
  it("quotes a digest as a CSP hash source", () => {
    expect(sha256Source("47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=")).toBe(
      "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='",
    );
  });
});

describe("inlineBlocks", () => {
  it.each<[string, string, { scripts: string[]; styles: string[] }]>([
    ["no blocks", "<p>text</p>", { scripts: [], styles: [] }],
    ["an inline script", "<script>run()</script>", { scripts: ["run()"], styles: [] }],
    ["a module script", `<script type="module">a</script>`, { scripts: ["a"], styles: [] }],
    ["an external script", `<script src="/a.js"></script>`, { scripts: [], styles: [] }],
    ["an unquoted src", "<script defer src=/a.js></script>", { scripts: [], styles: [] }],
    ["an empty script", "<script></script>", { scripts: [""], styles: [] }],
    ["a multi-line style", "<style>\na {}\n</style >", { scripts: [], styles: ["\na {}\n"] }],
    [
      "upper case tags in order",
      "<SCRIPT>b</SCRIPT><style>s</style><script>c</script>",
      { scripts: ["b", "c"], styles: ["s"] },
    ],
  ])("finds %s", (_, html, blocks) => {
    expect(inlineBlocks(html)).toEqual(blocks);
  });
});

describe("servedPath", () => {
  it.each([
    ["index.html", "/"],
    ["play/index.html", "/play/"],
    ["art/notes/example.html", "/art/notes/example"],
    ["about.html", "/about"],
    ["reindex.html", "/reindex"],
  ])("serves %s at %s", (fileName, path) => {
    expect(servedPath(fileName)).toBe(path);
  });
});

describe("pathMatches", () => {
  it.each([
    ["/", "/", true],
    ["/", "/play/", false],
    ["/play/*", "/play/", true],
    ["/play/*", "/play/levels/1", true],
    ["/play/*", "/player", false],
    ["/*.fnt", "/art/fonts/body.fnt", true],
    ["/*.fnt", "/body.fntx", false],
    ["/a.b", "/aXb", false],
    ["/(x)+", "/(x)+", true],
  ])("matches %s against %s: %s", (pattern, path, matches) => {
    expect(pathMatches(pattern, path)).toBe(matches);
  });
});

describe("unhashedAssets", () => {
  it.each<[string, RegExp, string[], string[]]>([
    [
      "Vite names",
      VITE_HASHED_NAME,
      ["assets/play-Bq3x_9-Z.js", "assets/main.css", "index.html"],
      ["assets/main.css"],
    ],
    ["a short hash", VITE_HASHED_NAME, ["assets/a-1234567.js"], ["assets/a-1234567.js"]],
    ["files outside the path", VITE_HASHED_NAME, ["sw.js", "art/a.png"], []],
    [
      "a custom name",
      /\.[0-9a-f]{6}\.\w+$/,
      ["assets/a.0a1b2c.js", "assets/b.js"],
      ["assets/b.js"],
    ],
  ])("finds unhashed files among %s", (_, hashedName, fileNames, unhashed) => {
    expect(unhashedAssets("/assets/*", hashedName, fileNames)).toEqual(unhashed);
  });
});

describe("renderPolicy", () => {
  it.each<[string, Directives[], string]>([
    ["no layers", [], ""],
    ["empty sources", [{ "script-src": [] }], ""],
    [
      "directives in canonical order",
      [{ "base-uri": ["'self'"], "default-src": ["'self'"] }],
      "default-src 'self'; base-uri 'self'",
    ],
    [
      "layers joined without repeats",
      [{ "img-src": ["'self'", "data:"] }, { "img-src": ["data:", "blob:"] }],
      "img-src 'self' data: blob:",
    ],
  ])("renders %s", (_, layers, policy) => {
    expect(renderPolicy(...layers)).toBe(policy);
  });
});

describe("pageRules", () => {
  const base: Directives = { "default-src": ["'self'"], "script-src": ["'self'"] };
  const home: PageRule = { comment: "Home.", directives: { "font-src": ["f"] }, path: "/" };
  const play: PageRule = { comment: "Play.", directives: {}, path: "/play/*" };
  const none: PageNeeds = { scriptHashes: [], styleHashes: [] };
  const csp = (rule: HeadersRule) => rule.headers.map(([, value]) => value);

  it.each<[string, [string, PageNeeds][], string[]]>([
    [
      "rules without pages",
      [],
      [
        "default-src 'self'; script-src 'self'; font-src f",
        "default-src 'self'; script-src 'self'",
      ],
    ],
    [
      "sorted hashes from every page of a rule",
      [
        ["/play/b", { scriptHashes: ["'sha256-b'"], styleHashes: ["'sha256-s'"] }],
        ["/play/", { scriptHashes: ["'sha256-a'"], styleHashes: [] }],
        ["/", none],
      ],
      [
        "default-src 'self'; script-src 'self'; font-src f",
        "default-src 'self'; script-src 'self' 'sha256-a' 'sha256-b'; style-src 'sha256-s'",
      ],
    ],
  ])("renders %s", (_, pages, policies) => {
    const rules = pageRules(base, [home, play], new Map(pages));
    expect(rules.map(({ comment, path }) => [comment, path])).toEqual([
      ["Home.", "/"],
      ["Play.", "/play/*"],
    ]);
    expect(rules.flatMap(csp)).toEqual(policies);
  });

  it.each<[string, PageRule[], string]>([
    ["no rule", [home], "/play/ must match exactly one page rule, but matches none"],
    [
      "two rules",
      [play, { ...play, path: "/*" }],
      "/play/ must match exactly one page rule, but matches /play/*, /*",
    ],
  ])("throws for a page matching %s", (_, rules, message) => {
    expect(() => pageRules(base, rules, new Map([["/play/", none]]))).toThrow(message);
  });
});

describe("headersFile", () => {
  it.each<[string, HeadersRule[], string]>([
    ["no rules", [], "# Heading.\n"],
    [
      "rules with indented headers",
      [
        {
          comment: "All.",
          headers: [
            ["X-Content-Type-Options", "nosniff"],
            ["Referrer-Policy", "no-referrer"],
          ],
          path: "/*",
        },
        {
          comment: "Home.",
          headers: [["Content-Security-Policy", "default-src 'self'"]],
          path: "/",
        },
      ],
      "# Heading.\n\n# All.\n/*\n  X-Content-Type-Options: nosniff\n" +
        "  Referrer-Policy: no-referrer\n\n# Home.\n/\n  Content-Security-Policy: default-src 'self'\n",
    ],
  ])("renders %s", (_, rules, file) => {
    expect(headersFile("Heading.", rules)).toBe(file);
  });
});

describe("TRANSPORT_FILE_RULES", () => {
  const sha256 = "0123456789abcdef".repeat(4);
  const archive = { byteSize: 2 * BUILD_ARCHIVE_PART_BYTES + 1, schema: 1, sha256 } as const;
  const group = { ...archive, encodedByteSize: 9, encoding: "gzip" } as const;
  // The game rules beside which the transport rules are spread.
  const gameRules: HeadersRule[] = [
    COMMON_HEADERS_RULE,
    PLAY_FILE_RULE,
    BITMAP_FONT_RULE,
    HASHED_ASSET_RULE,
  ];
  const headersAt = (path: string) =>
    [...gameRules, ...TRANSPORT_FILE_RULES]
      .filter((rule) => pathMatches(rule.path, path))
      .flatMap(({ headers }) => headers);
  const opaque = [
    ["Content-Type", "application/octet-stream"],
    ["Cache-Control", "public, max-age=31536000, immutable, no-transform"],
  ];

  it("derives each path from the build contract", () => {
    expect(TRANSPORT_FILE_RULES.map(({ path }) => path)).toEqual([
      "/.game-kit/build.json",
      "/.game-kit/manifest-*.json",
      "/.game-kit/pack-*.bin",
      "/.game-kit/group-*.bin",
      "/.game-kit/archive-*.bin",
    ]);
  });

  it.each<[string, string, string[][]]>([
    ["the pointer", BUILD_POINTER_URL, [["Cache-Control", "no-store"]]],
    [
      "a manifest",
      buildManifestUrl("0123456789abcdef"),
      [["Cache-Control", "public, max-age=31536000, immutable"]],
    ],
    ["a pack", buildPackUrl(sha256), opaque],
    ["a gzip group", buildGroupUrl(group), opaque],
    ["a decoded group", buildGroupUrl(archive), opaque],
    ["a later archive part", buildArchivePartUrl(archive, 2), opaque],
  ])("gives %s exactly its own headers", (_, path, headers) => {
    expect(headersAt(path)).toEqual([...COMMON_HEADERS_RULE.headers, ...headers]);
  });

  it.each(["/sw.js", "/", "/play/", ACTIVE_RECORD_PATH, pinRecordPath("client")])(
    "leaves %s to the game's rules",
    (path) => {
      expect(TRANSPORT_FILE_RULES.filter((rule) => pathMatches(rule.path, path))).toEqual([]);
    },
  );

  it("never shares a path with another rule that sets the same header", () => {
    expect(conflictingRules([...gameRules, ...TRANSPORT_FILE_RULES])).toEqual([]);
  });

  it("makes only digest-named paths immutable", () => {
    for (const { headers, path } of TRANSPORT_FILE_RULES) {
      const cacheControl = headers.filter(([name]) => name === "Cache-Control");
      expect(cacheControl).toHaveLength(1);
      expect(cacheControl[0]?.[1].includes("immutable")).toBe(path.includes("*"));
    }
  });
});

describe("pathPatternsOverlap", () => {
  it.each<[string, string, boolean]>([
    ["/a", "/a", true],
    ["/a", "/b", false],
    ["/*", "/.game-kit/build.json", true],
    ["/*.fnt", "/.game-kit/group-*.bin", false],
    ["/*.bin", "/.game-kit/group-*", true],
    ["/a-*.bin", "/b-*.bin", false],
    ["/x*y", "/*z", false],
    ["/x*", "/*y", true],
  ])("%s and %s overlap: %s", (a, b, overlaps) => {
    expect([pathPatternsOverlap(a, b), pathPatternsOverlap(b, a)]).toEqual([overlaps, overlaps]);
  });
});

describe("conflictingRules", () => {
  const rule = (path: string, name: string): HeadersRule => ({
    comment: path,
    headers: [[name, "x"]],
    path,
  });

  it.each<[string, HeadersRule[], string[]]>([
    ["no rules", [], []],
    ["the same header on separate paths", [rule("/a/*", "X"), rule("/b/*", "X")], []],
    ["other headers on one path", [rule("/*", "X"), rule("/a", "Y")], []],
    [
      "the same header, in any case, on overlapping paths",
      [rule("/*", "Cache-Control"), rule("/a/*", "Y"), rule("/a/b", "cache-control")],
      ["Cache-Control on /* and /a/b"],
    ],
  ])("finds %s", (_, rules, conflicts) => {
    expect(conflictingRules(rules)).toEqual(conflicts);
  });
});

describe("the game preset", () => {
  it("allows Phaser's blob: and data: images and blob: media beside the origin", () => {
    expect(renderPolicy(GAME_BASE_DIRECTIVES)).toBe(
      "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; " +
        "img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; " +
        "worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; " +
        "form-action 'self'; frame-ancestors 'none'",
    );
  });

  it("sets each header once per path, with or without bitmap fonts", () => {
    expect(conflictingRules([...GAME_FILE_RULES, BITMAP_FONT_RULE])).toEqual([]);
    expect(GAME_FILE_RULES).toEqual([
      COMMON_HEADERS_RULE,
      PLAY_FILE_RULE,
      HASHED_ASSET_RULE,
      ...TRANSPORT_FILE_RULES,
    ]);
  });
});
