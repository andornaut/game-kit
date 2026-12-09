import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

import { type ConfigEnv, createBuilder, type InlineConfig, type Plugin } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import type { ViteUserConfig } from "vitest/config";

import { BUILD_OUTPUT, CLOUDFLARE_CONFIG, cloudflarePlugins } from "./cloudflareBuild.ts";
import { gameViteConfig, WORKER_ENVIRONMENT } from "./gameConfig.ts";

// A fake account ID of the required shape; the build only copies it into config.json.
const ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
const WORKER_NAME = "fixture-game";
const KIT = resolve(import.meta.dirname, "../../..");
const GAME_OPTIONS = {
  chunkSizeWarningLimit: 1100,
  configModules: "src/tools/configModules.ts",
  pages: { main: "pages/index.html", play: "pages/play/index.html" },
  previewHost: undefined,
  testTimeout: 5_000,
};
const repos: string[] = [];
afterAll(() => {
  for (const repo of repos) {
    rmSync(repo, { force: true, recursive: true });
  }
});

// A committed game repository laid out as gameViteConfig expects, with a Worker when worker is
// true and as an assets-only site otherwise.
function fixtureRepo(worker: boolean): string {
  const repo = mkdtempSync(join(tmpdir(), "kit-cloudflare-"));
  repos.push(repo);
  const page = (title: string) =>
    `<!doctype html><html><head><title>${title}</title></head>` +
    '<body><script type="module" src="/src/main.ts"></script></body></html>\n';
  const files: Record<string, string> = {
    ".gitignore": ".cloudflare/\nnode_modules/\n",
    "cloudflare.config.ts": `export default ${JSON.stringify({
      accountId: ACCOUNT_ID,
      worker: {
        compatibilityDate: "2026-11-10",
        name: WORKER_NAME,
        previewUrls: false,
        workersDev: false,
        ...(worker ? { entrypoint: "./src/worker.ts", env: { ASSETS: { type: "assets" } } } : {}),
      },
    })};\n`,
    "package.json": JSON.stringify({ type: "module", version: "1.0.0" }),
    "pages/index.html": page("Home"),
    "pages/play/index.html": page("Play"),
    "public/robots.txt": "User-agent: *\n",
    "src/game.test.ts":
      'import { expect, it } from "vitest";\n' +
      'it("reads the build constants", () => expect(__APP_VERSION__).toBe("1.0.0"));\n',
    "src/main.ts": 'document.title += " ready";\n',
    "src/tools/configModules.ts": "export const MARKER = 1;\n",
    // The long local name is gone once the Worker is minified.
    "src/worker.ts":
      "export default {\n" +
      "  fetch(request: Request, env: { ASSETS: { fetch(r: Request): Promise<Response> } }) {\n" +
      "    const unminifiedRequestUrl = new URL(request.url);\n" +
      '    return unminifiedRequestUrl.pathname === "/ping" ? new Response("pong") : env.ASSETS.fetch(request);\n' +
      "  },\n" +
      "};\n",
    // The game's own config, which Vitest loads.
    "vite.config.ts":
      `import { gameViteConfig } from ${JSON.stringify(join(import.meta.dirname, "gameConfig.ts"))};\n` +
      `export default gameViteConfig({ ...${JSON.stringify(GAME_OPTIONS)}, ` +
      "plugins: () => [], repoRoot: import.meta.dirname });\n",
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  execFileSync("git", ["init", "--quiet", repo]);
  execFileSync("git", ["-C", repo, "add", "."]);
  execFileSync("git", [
    "-C",
    repo,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "--quiet",
    "-m",
    "Fixture",
  ]);
  return repo;
}

// A game plugin that, like the kit's site plugins, fails in a build without pages, and emits a
// file into the site it builds.
function sitePlugin(): Plugin {
  return {
    apply: "build",
    // After Vite's own post plugins, which emit the pages.
    enforce: "post",
    generateBundle(_options, bundle) {
      if (!Object.keys(bundle).some((file) => file.endsWith(".html"))) {
        this.error("site plugin: the build has no pages");
      }
      this.emitFile({ fileName: "site.txt", source: "site", type: "asset" });
    },
    name: "fixture-site",
  };
}

function gameConfig(repo: string): Promise<ViteUserConfig> {
  return gameViteConfig({ ...GAME_OPTIONS, plugins: () => [[sitePlugin()]], repoRoot: repo });
}

async function buildGame(repo: string): Promise<void> {
  const { test, ...config } = await gameConfig(repo);
  expect(test).toBeDefined();
  const builder = await createBuilder({
    ...(config as InlineConfig),
    configFile: false,
    logLevel: "silent",
  });
  await builder.buildApp();
}

// Every path under directory, relative to it, with directories marked by a trailing slash.
function tree(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .map((entry) => {
      const path = relative(directory, join(entry.parentPath, entry.name));
      return entry.isDirectory() ? `${path}/` : path;
    })
    .sort();
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

// The checks Delivery Kit's build job applies to the Build Output it deploys.
function expectDeliverable(repo: string, worker: boolean): string {
  const v1 = join(repo, BUILD_OUTPUT, "v1");
  expect(readdirSync(join(repo, BUILD_OUTPUT))).toEqual(["v1"]);
  const paths = tree(v1);
  const allowed = [
    "config.json",
    "workers/",
    "workers/default/",
    "workers/default/worker.config.json",
    "workers/default/assets/",
    ...(worker ? ["workers/default/bundle/"] : []),
  ];
  expect(
    paths.filter(
      (path) =>
        !allowed.includes(path) &&
        !path.startsWith("workers/default/assets/") &&
        !(worker && path.startsWith("workers/default/bundle/")),
    ),
  ).toEqual([]);
  for (const path of paths) {
    expect(lstatSync(join(v1, path)).isSymbolicLink(), path).toBe(false);
    expect(
      path.split("/").some((name) => name.startsWith(".env")),
      path,
    ).toBe(false);
  }
  const config = readJson(join(v1, "config.json")) as {
    buildContext: { isPreview: boolean; mode?: string };
    settings: { accountId: string };
  };
  expect(config.settings.accountId).toMatch(/^[0-9a-f]{32}$/);
  expect(config.buildContext.isPreview).toBe(false);
  expect(config.buildContext.mode ?? "production").toBe("production");
  const workerConfig = readJson(join(v1, "workers/default/worker.config.json")) as {
    env?: Record<string, unknown>;
    name: string;
  };
  expect(workerConfig.name).toBe(WORKER_NAME);
  for (const binding of Object.values(workerConfig.env ?? {})) {
    expect(binding).toEqual({ type: "assets" });
  }
  return v1;
}

describe("the Cloudflare build", () => {
  it("builds a Worker game's pages, public files and minified Worker into the repository's Build Output", async () => {
    const repo = fixtureRepo(true);
    await buildGame(repo);
    const v1 = expectDeliverable(repo, true);
    const assets = tree(join(v1, "workers/default/assets"));
    expect(assets).toEqual(
      expect.arrayContaining(["index.html", "play/index.html", "robots.txt", "site.txt"]),
    );
    const workerConfig = readJson(join(v1, "workers/default/worker.config.json")) as {
      env: unknown;
      manifest: { mainModule: string };
    };
    expect(workerConfig.env).toEqual({ ASSETS: { type: "assets" } });
    const { mainModule } = workerConfig.manifest;
    expect(readdirSync(join(v1, "workers/default/bundle"))).toEqual([mainModule]);
    const code = readFileSync(join(v1, "workers/default/bundle", mainModule), "utf8");
    expect(code).toContain("/ping");
    expect(code).not.toContain("unminifiedRequestUrl");
    expect(existsSync(join(repo, "pages/.cloudflare"))).toBe(false);
    expect(existsSync(join(repo, "dist"))).toBe(false);
  }, 60_000);

  it("builds an assets-only game, replacing the previous Build Output", async () => {
    const repo = fixtureRepo(false);
    mkdirSync(join(repo, BUILD_OUTPUT, "v0"), { recursive: true });
    await buildGame(repo);
    const v1 = expectDeliverable(repo, false);
    expect(tree(join(v1, "workers/default/assets"))).toEqual(
      expect.arrayContaining(["index.html", "play/index.html", "robots.txt", "site.txt"]),
    );
    expect(existsSync(join(repo, "pages/.cloudflare"))).toBe(false);
  }, 60_000);

  it("fails without the repository's config file, naming it", async () => {
    const repo = fixtureRepo(false);
    rmSync(join(repo, CLOUDFLARE_CONFIG));
    await expect(buildGame(repo)).rejects.toThrow(
      `The Cloudflare config ${join(repo, CLOUDFLARE_CONFIG)} does not exist.`,
    );
    expect(existsSync(join(repo, BUILD_OUTPUT))).toBe(false);
  }, 60_000);

  it("fails a config file without a Worker", async () => {
    const repo = fixtureRepo(false);
    writeFileSync(
      join(repo, "cloudflare.config.ts"),
      `export default { accountId: "${ACCOUNT_ID}" };\n`,
    );
    await expect(buildGame(repo)).rejects.toThrow(
      "cloudflare.config.ts must define a Worker using the `worker` property.",
    );
  }, 60_000);
});

describe("the Cloudflare plugins", () => {
  const SERVE: ConfigEnv = { command: "serve", mode: "development" };
  const TEST: ConfigEnv = { command: "serve", mode: "test" };
  const BUILD: ConfigEnv = { command: "build", mode: "production" };
  const PREVIEW: ConfigEnv = { command: "serve", isPreview: true, mode: "production" };
  const plugins = cloudflarePlugins((path) => join("/repo", path), WORKER_ENVIRONMENT);

  it("apply to vite build and vite preview, not the dev server or Vitest", () => {
    const names = (env: ConfigEnv) =>
      plugins
        .filter((plugin) => typeof plugin.apply === "function" && plugin.apply({}, env))
        .map(({ name }) => name);
    expect(names(SERVE)).toEqual([]);
    expect(names(TEST)).toEqual([]);
    expect(names(BUILD)).toEqual(
      expect.arrayContaining([
        "game-kit-cloudflare-config",
        "game-kit-cloudflare-output",
        "vite-plugin-cloudflare",
      ]),
    );
    expect(names(PREVIEW)).toContain("vite-plugin-cloudflare");
    expect(names(PREVIEW)).not.toContain("game-kit-cloudflare-output");
  });

  it("preview the Build Output under the repository", async () => {
    const hook = plugins[0]?.config;
    const handler = typeof hook === "object" ? hook.handler : hook;
    expect(await handler?.call({} as never, {}, PREVIEW)).toEqual({ root: join("/repo", ".") });
  });

  it.each([
    ["a Worker", true, true],
    ["no Worker", false, true],
    ["no cloudflare.config.ts", false, false],
  ])(
    "leave Vitest running a game with %s",
    (_case, worker, configured) => {
      const repo = fixtureRepo(worker);
      if (!configured) {
        rmSync(join(repo, CLOUDFLARE_CONFIG));
      }
      symlinkSync(join(KIT, "node_modules"), join(repo, "node_modules"));
      const output = execFileSync(
        process.execPath,
        [join(KIT, "node_modules/vitest/vitest.mjs"), "run", "--configLoader", "native"],
        {
          cwd: repo,
          encoding: "utf8",
          env: {
            HOME: process.env.HOME,
            NO_COLOR: "1",
            PATH: process.env.PATH,
            TMPDIR: process.env.TMPDIR,
          },
        },
      );
      expect(output).toMatch(/Tests\s+1 passed/);
      expect(existsSync(join(repo, ".cloudflare"))).toBe(false);
      expect(existsSync(join(repo, "pages/.cloudflare"))).toBe(false);
    },
    60_000,
  );
});
