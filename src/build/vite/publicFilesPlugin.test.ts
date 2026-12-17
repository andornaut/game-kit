import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { build, type Plugin } from "vite";
import { describe, expect, it } from "vitest";

import { rootRelativeUrls } from "../precacheList.ts";
import { publicFilesPlugin } from "./publicFilesPlugin.ts";

type PublicFilesPluginOptions = NonNullable<Parameters<typeof publicFilesPlugin>[0]>;

const INDEX = `<!doctype html>
<html><head><link rel="stylesheet" href="/site.css"></head>
<body><a href="/play/">Play</a><script type="module" src="/main.js"></script></body></html>
`;

// A site whose page links a public stylesheet that names two art files, and whose script names a
// third, beside art nothing names, a favicon and a page under /play/.
function site(): string {
  const root = mkdtempSync(join(tmpdir(), "kit-public-files-"));
  const files: Record<string, string> = {
    "index.html": INDEX,
    "main.js": 'console.log("/art/sprite.png");\n',
    "public/art/bg.png": "bg",
    "public/art/font.woff2": "font",
    "public/art/sprite.png": "sprite",
    "public/art/unused.png": "unused",
    "public/favicon.ico": "favicon",
    "public/play/notes.txt": "notes",
    "public/site.css": "a { background: url(/art/bg.png) } b { src: url('/art/font.woff2') }",
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

// Builds the site in memory and returns the public files written into the output, by file name.
// changes replaces or adds site files, by path, before the build.
async function shipped(
  options: PublicFilesPluginOptions,
  plugins: readonly Plugin[] = [],
  changes: Readonly<Record<string, string>> = {},
): Promise<{ copyPublicDir: boolean; files: Map<string, string> }> {
  let copyPublicDir = true;
  const root = site();
  for (const [path, text] of Object.entries(changes)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const result = await build({
    build: { minify: false, write: false },
    configFile: false,
    logLevel: "silent",
    plugins: [
      publicFilesPlugin(options),
      ...plugins,
      {
        configResolved(config) {
          ({ copyPublicDir } = config.build);
        },
        name: "read-config",
      },
    ],
    root,
  });
  if (!("output" in result)) {
    throw new Error("expected one build output");
  }
  const isPublic = (fileName: string) =>
    !fileName.endsWith(".html") && !fileName.startsWith("assets/");
  const files = new Map(
    result.output.flatMap((file) =>
      file.type === "asset" && isPublic(file.fileName)
        ? [[file.fileName, String(file.source)] as const]
        : [],
    ),
  );
  return { copyPublicDir, files };
}

describe("publicFilesPlugin", { timeout: 60_000 }, () => {
  it("ships what shipped texts name and what always lists", async () => {
    const { copyPublicDir, files } = await shipped({ always: ["/favicon.ico"] });
    expect(copyPublicDir).toBe(false);
    expect([...files.keys()].sort()).toEqual([
      "art/bg.png",
      "art/font.woff2",
      "art/sprite.png",
      "favicon.ico",
      "site.css",
    ]);
    expect(files.get("art/sprite.png")).toBe("sprite");
  });

  it("reads only the files and URLs its scan names", async () => {
    const { files } = await shipped({
      scan: { files: /\.(?:css|html)$/, urls: rootRelativeUrls },
    });
    expect([...files.keys()].sort()).toEqual(["art/bg.png", "art/font.woff2", "site.css"]);
  });

  it("reads a named URL without its query or fragment", async () => {
    const { files } = await shipped({}, [], {
      "public/site.css": "a { background: url(/art/bg.png?v=2) } b { src: url(/art/font.woff2#a) }",
    });
    expect([...files.keys()].sort()).toEqual([
      "art/bg.png",
      "art/font.woff2",
      "art/sprite.png",
      "site.css",
    ]);
  });

  it("skips a missing route, and a missing file only a script names", async () => {
    const { files } = await shipped({}, [], {
      "index.html": INDEX.replace("</body>", '<a href="/about">About</a></body>'),
      "main.js": 'console.log("/art/sprite.png", "/art/missing.png", "/play/");\n',
    });
    expect(files.has("art/sprite.png")).toBe(true);
  });

  it("never reads a directory or a URL outside the public directory that a script names", async () => {
    const { files } = await shipped({}, [], {
      "main.js": 'console.log("/art/sprite.png", "/art/", "/art/../secret.txt");\n',
      "secret.txt": "secret",
    });
    expect([...files.keys()].sort()).toEqual([
      "art/bg.png",
      "art/font.woff2",
      "art/sprite.png",
      "site.css",
    ]);
  });

  it.each<[string, PublicFilesPluginOptions, Plugin[], Record<string, string>, string]>([
    [
      "a missing file always lists",
      { always: ["/robots.txt"] },
      [],
      {},
      "public files: /robots.txt is not in",
    ],
    [
      "a missing file a built page names",
      {},
      [],
      { "index.html": INDEX.replace("</body>", '<img src="/art/missing.png?v=2"></body>') },
      "public files: index.html names /art/missing.png, which neither the output nor ",
    ],
    [
      "a missing file a public stylesheet names",
      {},
      [],
      { "public/site.css": "a { background: url('/art/missing.png') }" },
      "public files: /site.css names /art/missing.png, which neither the output nor ",
    ],
    [
      "a build that copies the whole public directory",
      {},
      [{ config: () => ({ build: { copyPublicDir: true } }), enforce: "post", name: "copy" }],
      {},
      "public files: the build must not copy the whole public directory",
    ],
  ])("fails the build for %s", async (_, options, plugins, changes, message) => {
    await expect(shipped(options, plugins, changes)).rejects.toThrow(message);
  });
});
