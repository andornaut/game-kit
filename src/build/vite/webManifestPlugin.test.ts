import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { build, type Plugin, type ViteDevServer } from "vite";
import { describe, expect, it, vi } from "vitest";

import { contentHash } from "./contentHash.ts";
import { hashedIconsPlugin } from "./hashedIconsPlugin.ts";
import { DEFAULT_WEB_MANIFEST_TOKEN, webManifestPlugin } from "./webManifestPlugin.ts";

type WebManifestPluginOptions = Parameters<typeof webManifestPlugin>[0];

const TOKEN = '"%INSTALL_DESCRIPTION%"';
const VALUE = 'Play "offline" $& now';
const MANIFEST = `{"description":${TOKEN},"icons":[{"src":"/icons/a.png"}]}`;
const RENDERED = `{"description":${JSON.stringify(VALUE)},"icons":[{"src":"/icons/a.png"}]}`;

// A site whose public directory holds the web app manifest and its icon.
function site(manifest: string, name = "manifest.webmanifest"): string {
  const root = mkdtempSync(join(tmpdir(), "kit-web-manifest-"));
  const files: Record<string, string> = {
    "index.html":
      `<!doctype html><html><head><link rel="manifest" href="/${name}"></head>` +
      '<body><script type="module" src="/main.js"></script></body></html>\n',
    "main.js": "console.log('main');\n",
    [`public/${name}`]: manifest,
    "public/icons/a.png": "icon a",
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

// Builds the site in memory and returns the manifest's text.
async function built(root: string, plugins: Plugin[], name = "manifest.webmanifest") {
  const result = await build({
    build: { write: false },
    configFile: false,
    logLevel: "silent",
    plugins,
    root,
  });
  if (!("output" in result)) {
    throw new Error("expected one build output");
  }
  const file = result.output.find((output) => output.fileName === name);
  if (file?.type !== "asset") {
    throw new Error(`expected the asset ${name}`);
  }
  return typeof file.source === "string" ? file.source : new TextDecoder().decode(file.source);
}

// The dev middleware webManifestPlugin installs, served from root's public directory.
function devMiddleware(root: string, options: WebManifestPluginOptions) {
  const use = vi.fn();
  const server = { config: { publicDir: join(root, "public") }, middlewares: { use } };
  const plugin = webManifestPlugin(options);
  (plugin.configureServer as (server: ViteDevServer) => void)(server as unknown as ViteDevServer);
  expect(use).toHaveBeenCalledTimes(1);
  const [route, handler] = use.mock.calls[0] as [
    string,
    (request: unknown, response: unknown, next: (error?: unknown) => void) => void,
  ];
  // Resolves when the middleware either ends the response or calls next.
  const request = () =>
    new Promise<{ body?: string; headers: Record<string, string>; next?: unknown[] }>((resolve) => {
      const headers: Record<string, string> = {};
      const response = {
        end: (body: string) => resolve({ body, headers }),
        setHeader: (name: string, value: string) => {
          headers[name] = value;
        },
      };
      handler({}, response, (...args: unknown[]) => resolve({ headers, next: args }));
    });
  return { request, route };
}

describe("webManifestPlugin", { timeout: 60_000 }, () => {
  it("serves the public manifest with the value in dev", async () => {
    const { request, route } = devMiddleware(site(MANIFEST), { token: TOKEN, value: VALUE });
    expect(route).toBe("/manifest.webmanifest");
    expect(await request()).toEqual({
      body: RENDERED,
      headers: { "Content-Type": "application/manifest+json" },
    });
  });

  it("writes the value in place of the home description token by default", async () => {
    expect(DEFAULT_WEB_MANIFEST_TOKEN).toBe('"%HOME_DESCRIPTION%"');
    const manifest = MANIFEST.replace(TOKEN, DEFAULT_WEB_MANIFEST_TOKEN);
    const { request } = devMiddleware(site(manifest), { value: VALUE });
    expect((await request()).body).toBe(RENDERED);
    const output = await built(site(manifest), [
      hashedIconsPlugin({ icons: ["/icons/a.png"] }),
      webManifestPlugin({ value: VALUE }),
    ]);
    const icon = `/assets/icons/a-${contentHash(new TextEncoder().encode("icon a"))}.png`;
    expect(output).toBe(RENDERED.replace("/icons/a.png", icon));
  });

  it("falls through in dev when the manifest cannot be read", async () => {
    const { request } = devMiddleware(site(MANIFEST), {
      token: TOKEN,
      value: VALUE,
      webManifest: "/app.webmanifest",
    });
    expect(await request()).toEqual({ headers: {}, next: [] });
  });

  it.each([
    ["no", "{}"],
    ["2", `{"a":${TOKEN},"b":${TOKEN}}`],
  ])("passes an error on in dev for %s tokens", async (count, manifest) => {
    const { request } = devMiddleware(site(manifest), { token: TOKEN, value: VALUE });
    const { next } = await request();
    expect((next?.[0] as Error).message).toBe(
      `/manifest.webmanifest has ${count} ${TOKEN} placeholders instead of one`,
    );
  });

  it("rewrites the manifest hashedIconsPlugin emits", async () => {
    const name = "app.webmanifest";
    const output = await built(
      site(MANIFEST, name),
      [
        hashedIconsPlugin({ icons: ["/icons/a.png"], webManifest: `/${name}` }),
        webManifestPlugin({ token: TOKEN, value: VALUE, webManifest: `/${name}` }),
      ],
      name,
    );
    const icon = `/assets/icons/a-${contentHash(new TextEncoder().encode("icon a"))}.png`;
    expect(output).toBe(RENDERED.replace("/icons/a.png", icon));
  });

  it("rewrites a manifest emitted as bytes", async () => {
    const emitBytes: Plugin = {
      enforce: "post",
      generateBundle() {
        this.emitFile({
          fileName: "manifest.webmanifest",
          source: new TextEncoder().encode(MANIFEST),
          type: "asset",
        });
      },
      name: "emit-bytes",
    };
    const output = await built(site("{}"), [
      emitBytes,
      webManifestPlugin({ token: TOKEN, value: VALUE }),
    ]);
    expect(output).toBe(RENDERED);
  });

  it.each<[string, Plugin[], string]>([
    [
      "a manifest no plugin emitted",
      [webManifestPlugin({ token: TOKEN, value: VALUE })],
      "web manifest: /manifest.webmanifest is not in the build output",
    ],
    [
      "a manifest without the token",
      [
        hashedIconsPlugin({ icons: ["/icons/a.png"] }),
        webManifestPlugin({ token: '"%OTHER%"', value: VALUE }),
      ],
      'web manifest: /manifest.webmanifest has no "%OTHER%" placeholders instead of one',
    ],
  ])("fails the build for %s", async (_, plugins, message) => {
    await expect(built(site(MANIFEST), plugins)).rejects.toThrow(message);
  });

  it.each(["%INSTALL_DESCRIPTION%", "'x'", '"a"b'])("rejects the token %s", (token) => {
    expect(() => webManifestPlugin({ token, value: VALUE })).toThrow(
      `web manifest: token ${token} must be a quoted JSON string`,
    );
  });
});
