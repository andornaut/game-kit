import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { build, type Plugin, type ViteDevServer } from "vite";
import { describe, expect, it, vi } from "vitest";

import { contentHash } from "./contentHash.ts";
import {
  generatedStylesheetLinkPlugin,
  generatedStylesheetModulePlugin,
  generatedStylesheetTransformPlugin,
} from "./generatedStylesheetPlugin.ts";

const MODULE_SOURCE = `import { INK } from "./palette.ts";
export const UI_STYLESHEET = \`.ui { color: \${INK}; }\`;
export const COUNT = 1;
`;
const TRANSFORM_SOURCE = `import { INK } from "./palette.ts";
export const COLOURS = { ink: INK, paper: "#fedcba" };
`;
const BOOT_CSS = ".boot { color: var(--game-boot-ink); background: var(--game-boot-paper); }\n";

// A site in a fresh directory holding files, with every path resolved through symlinks.
function site(files: Record<string, string>): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "kit-generated-stylesheet-")));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const sourceSite = () =>
  site({
    "boot.css": BOOT_CSS,
    "palette.ts": 'export const INK = "#123456";\n',
    "styles.ts": MODULE_SOURCE,
    "transform.ts": TRANSFORM_SOURCE,
  });

// Builds root's pages in memory and returns each output asset's text by file name.
async function built(
  root: string,
  plugins: Plugin[],
  input: Record<string, string> = { index: join(root, "index.html") },
): Promise<Map<string, string>> {
  const result = await build({
    build: { cssMinify: false, rolldownOptions: { input }, write: false },
    configFile: false,
    logLevel: "silent",
    plugins,
    root,
  });
  if (!("output" in result)) {
    throw new Error("expected one build output");
  }
  const decoder = new TextDecoder();
  return new Map(
    result.output.flatMap((file) =>
      file.type === "asset"
        ? [
            [
              file.fileName,
              typeof file.source === "string" ? file.source : decoder.decode(file.source),
            ] as const,
          ]
        : [],
    ),
  );
}

// The plugin context a load or transform hook sees, recording its watch files.
function hookContext() {
  const addWatchFile = vi.fn();
  const error = vi.fn((message: string) => {
    throw new Error(message);
  });
  return { addWatchFile, context: { addWatchFile, error } };
}

type Handler = (this: unknown, ...args: unknown[]) => Promise<unknown>;
const hook = (plugin: Plugin, name: "load" | "transform") =>
  (plugin[name] as { handler: Handler }).handler;

// A dev server of two environments, the first holding a module under each of ids, and the
// watcher listener the plugin registers.
function devServer(plugin: Plugin, ids: readonly string[]) {
  let listener: ((event: string, file: string) => void) | undefined;
  const reloadModule = vi.fn(async () => {});
  const environment = (held: readonly string[]) => ({
    moduleGraph: {
      getModuleById: (id: string) => (held.includes(id) ? { id } : undefined),
    },
    reloadModule,
  });
  const server = {
    environments: { client: environment(ids), ssr: environment([]) },
    watcher: {
      on: (_event: string, handler: (event: string, file: string) => void) => {
        listener = handler;
      },
    },
  };
  (plugin.configureServer as (server: ViteDevServer) => void)(server as unknown as ViteDevServer);
  const change = (file: string) => listener?.("change", file);
  return { change, reloadModule };
}

describe("generatedStylesheetModulePlugin", { timeout: 60_000 }, () => {
  it("bundles the source's stylesheet export as the virtual module's CSS", async () => {
    const root = sourceSite();
    writeFileSync(join(root, "main.js"), 'import "virtual:game-ui.css";\n');
    writeFileSync(
      join(root, "index.html"),
      '<!doctype html><html><head></head><body><script type="module" src="/main.js"></script></body></html>\n',
    );
    const output = await built(root, [
      generatedStylesheetModulePlugin({
        exportName: "UI_STYLESHEET",
        id: "virtual:game-ui.css",
        source: join(root, "styles.ts"),
      }),
    ]);
    const css = [...output].filter(([name]) => name.endsWith(".css")).map(([, text]) => text);
    expect(css).toHaveLength(1);
    expect(css[0]).toContain(".ui { color: #123456; }");
  });

  it("watches each file the evaluation read and reloads the module on a change", async () => {
    const root = sourceSite();
    const plugin = generatedStylesheetModulePlugin({
      exportName: "UI_STYLESHEET",
      id: "virtual:game-ui.css",
      source: join(root, "styles.ts"),
    });
    const { addWatchFile, context } = hookContext();
    await expect(hook(plugin, "load").call(context, "\0virtual:game-ui.css")).resolves.toBe(
      ".ui { color: #123456; }",
    );
    const watched = addWatchFile.mock.calls.map(([file]) => file as string);
    expect(watched).toEqual([join(root, "styles.ts"), join(root, "palette.ts")]);
    const { change, reloadModule } = devServer(plugin, ["\0virtual:game-ui.css"]);
    change(join(root, "boot.css"));
    expect(reloadModule).not.toHaveBeenCalled();
    change(join(root, "palette.ts"));
    change(join(root, "styles.ts"));
    expect(reloadModule.mock.calls).toEqual([
      [{ id: "\0virtual:game-ui.css" }],
      [{ id: "\0virtual:game-ui.css" }],
    ]);
  });

  it("empties .css imports during evaluation and keeps ?raw imports", async () => {
    const root = site({
      "raw.css": ".raw { color: red; }\n",
      "side.css": ".side { color: blue; }\n",
      "styles.ts": [
        'import "./side.css";',
        'import raw from "./raw.css?raw";',
        "export const UI_STYLESHEET = raw;",
      ].join("\n"),
    });
    const plugin = generatedStylesheetModulePlugin({
      exportName: "UI_STYLESHEET",
      id: "virtual:game-ui.css",
      source: join(root, "styles.ts"),
      stubStylesheetImports: true,
    });
    const { context } = hookContext();
    await expect(hook(plugin, "load").call(context, "\0virtual:game-ui.css")).resolves.toBe(
      ".raw { color: red; }\n",
    );
  });

  it.each([
    ["MISSING", "has no export MISSING"],
    ["COUNT", "COUNT in"],
  ])("fails a load whose export %s is not a string", async (exportName, message) => {
    const root = sourceSite();
    const plugin = generatedStylesheetModulePlugin({
      exportName,
      id: "virtual:game-ui.css",
      source: join(root, "styles.ts"),
    });
    const { context } = hookContext();
    await expect(hook(plugin, "load").call(context, "\0virtual:game-ui.css")).rejects.toThrow(
      message,
    );
  });

  it("rejects an id that does not end in .css", () => {
    expect(() =>
      generatedStylesheetModulePlugin({ exportName: "A", id: "virtual:ui", source: "/a.ts" }),
    ).toThrow("the id must end in .css");
  });
});

describe("generatedStylesheetTransformPlugin", { timeout: 60_000 }, () => {
  const options = (root: string) => ({
    exportName: "COLOURS",
    prefix: "game-boot",
    source: join(root, "transform.ts"),
    stylesheet: join(root, "boot.css"),
  });

  it("replaces the prefixed variables in the linked stylesheet of a build", async () => {
    const root = sourceSite();
    writeFileSync(
      join(root, "index.html"),
      '<!doctype html><html><head><link rel="stylesheet" href="/boot.css"></head><body></body></html>\n',
    );
    const output = await built(root, [generatedStylesheetTransformPlugin(options(root))]);
    const css = [...output].filter(([name]) => name.endsWith(".css")).map(([, text]) => text);
    expect(css).toHaveLength(1);
    expect(css[0]).toContain(".boot { color: #123456; background: #fedcba; }");
  });

  it("transforms only the exact stylesheet, watches its sources and reloads it", async () => {
    const root = sourceSite();
    const plugin = generatedStylesheetTransformPlugin(options(root));
    const transform = hook(plugin, "transform");
    const { addWatchFile, context } = hookContext();
    await expect(transform.call(context, BOOT_CSS, "/other/boot.css")).resolves.toBeNull();
    expect(addWatchFile).not.toHaveBeenCalled();
    const id = `${join(root, "boot.css")}?direct`;
    await expect(transform.call(context, BOOT_CSS, id)).resolves.toBe(
      ".boot { color: #123456; background: #fedcba; }\n",
    );
    const watched = addWatchFile.mock.calls.map(([file]) => file as string);
    expect(watched).toEqual([join(root, "transform.ts"), join(root, "palette.ts")]);
    const { change, reloadModule } = devServer(plugin, [id]);
    change(join(root, "palette.ts"));
    expect(reloadModule.mock.calls).toEqual([[{ id }]]);
  });

  it("fails when a value is not a string", async () => {
    const root = site({
      "boot.css": BOOT_CSS,
      "transform.ts": "export const COLOURS = { ink: 1 };\n",
    });
    const { context } = hookContext();
    await expect(
      hook(generatedStylesheetTransformPlugin(options(root)), "transform").call(
        context,
        BOOT_CSS,
        join(root, "boot.css"),
      ),
    ).rejects.toThrow("COLOURS.ink in");
  });
});

describe("generatedStylesheetLinkPlugin", { timeout: 60_000 }, () => {
  const CSS = "#game-loading { width: 10px; }\n";
  const FILE = `assets/loading-${contentHash(new TextEncoder().encode(CSS))}.css`;
  const LINK = `<link rel="stylesheet" href="/${FILE}" /></head>`;
  const options = { css: CSS, marker: "%GAME_LOADING%", name: "loading" };

  it("emits the hashed stylesheet and links it only from pages holding the marker", async () => {
    const root = site({
      "index.html": "<!doctype html><html><head></head><body>%GAME_LOADING%</body></html>\n",
      "other.html": "<!doctype html><html><head></head><body></body></html>\n",
    });
    const output = await built(root, [generatedStylesheetLinkPlugin(options)], {
      index: join(root, "index.html"),
      other: join(root, "other.html"),
    });
    expect(output.get(FILE)).toBe(CSS);
    expect(output.get("index.html")).toContain(LINK);
    expect(output.get("other.html")).not.toContain("stylesheet");
  });

  it("fails a page holding the marker without </head>", () => {
    const plugin = generatedStylesheetLinkPlugin(options);
    const { handler } = plugin.transformIndexHtml as {
      handler: (html: string, context: { path: string }) => string;
    };
    expect(() => handler("<body>%GAME_LOADING%</body>", { path: "/play/" })).toThrow(
      "/play/ holds %GAME_LOADING% but has no </head>",
    );
  });

  it("serves the same text at the hashed path in dev, ignoring the query", async () => {
    const plugin = generatedStylesheetLinkPlugin(options);
    (plugin.configResolved as (config: unknown) => void)({ build: { assetsDir: "assets" } });
    const use = vi.fn();
    (plugin.configureServer as (server: ViteDevServer) => void)({
      middlewares: { use },
    } as unknown as ViteDevServer);
    const [handler] = use.mock.calls[0] as [
      (request: { url: string }, response: unknown, next: () => void) => void,
    ];
    const request = (url: string) => {
      const headers: Record<string, string> = {};
      let body: string | undefined;
      const next = vi.fn();
      handler(
        { url },
        {
          end: (text: string) => {
            body = text;
          },
          setHeader: (name: string, value: string) => {
            headers[name] = value;
          },
        },
        next,
      );
      return { body, headers, next: next.mock.calls.length };
    };
    expect(request(`/${FILE}?t=1`)).toEqual({
      body: CSS,
      headers: { "Content-Type": "text/css" },
      next: 0,
    });
    expect(request("/assets/loading.css")).toEqual({ body: undefined, headers: {}, next: 1 });
  });
});
