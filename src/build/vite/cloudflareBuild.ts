// The Cloudflare Workers build every game's gameViteConfig runs.
//
// @cloudflare/vite-plugin reads cloudflare.config.ts from the Vite root and writes the Build Output
// under it, and a game's Vite root is pages/. These plugins give it the repository's config file
// instead and move the Build Output to the repository's .cloudflare/output/, where cf and Delivery
// Kit read it. They apply to `vite build` and `vite preview` only, so the dev server and Vitest run
// without them.
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm, rmdir } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";

import { loadAndParseConfig } from "@cloudflare/config";
import { cloudflare } from "@cloudflare/vite-plugin";
import type { ConfigEnv, Plugin, UserConfig } from "vite";

// The Build Output's directory relative to a project root, holding the v1/ version directory.
export const BUILD_OUTPUT = ".cloudflare/output";

// The Cloudflare config file, relative to the repository.
export const CLOUDFLARE_CONFIG = "cloudflare.config.ts";

// The variable cf sets for a Cloudflare preview build, which a production Build Output is not.
const PREVIEW_BUILD_VARIABLE = "CLOUDFLARE_PREVIEW_BUILD";

type CloudflareConfig = Awaited<ReturnType<typeof loadAndParseConfig>>["config"];

// Whether plugin applies for env under its own apply, which may be a command or a function.
function applies(config: UserConfig, env: ConfigEnv, plugin: Plugin): boolean {
  const { apply } = plugin;
  if (apply === undefined) {
    return true;
  }
  return typeof apply === "function" ? apply(config, env) : apply === env.command;
}

// plugin, applied only to `vite build` and `vite preview` and then as its own apply allows.
function buildOrPreview(plugin: Plugin): Plugin {
  return {
    ...plugin,
    apply: (config, env) =>
      (env.command === "build" || env.isPreview === true) && applies(config, env, plugin),
  };
}

// loaded with a relative Worker entrypoint resolved against directory, the config file's.
function withEntrypoint(directory: string, loaded: CloudflareConfig | undefined) {
  if (loaded?.worker === undefined) {
    throw new Error(`${CLOUDFLARE_CONFIG} must define a Worker using the \`worker\` property.`);
  }
  const { entrypoint } = loaded.worker;
  return {
    ...loaded,
    worker: {
      ...loaded.worker,
      ...(entrypoint === undefined || isAbsolute(entrypoint) || !entrypoint.startsWith(".")
        ? {}
        : { entrypoint: resolve(directory, entrypoint) }),
    },
  };
}

// The plugins that build the game's site and any Worker its cloudflare.config.ts defines, the
// Worker in the environment named workerEnvironment. A relative Worker entrypoint in the file names
// a path relative to the file.
export function cloudflarePlugins(
  repoPath: (path: string) => string,
  workerEnvironment: string,
): Plugin[] {
  const configPath = repoPath(CLOUDFLARE_CONFIG);
  const output = repoPath(BUILD_OUTPUT);
  let loaded: CloudflareConfig | undefined;
  const setup: Plugin = {
    buildApp: {
      // A failed build leaves no earlier Build Output behind to deploy.
      handler: () => rm(output, { force: true, recursive: true }),
      order: "pre",
    },
    config: {
      async handler(_config, env) {
        if (env.isPreview === true) {
          // Preview runs the Build Output it finds under the Vite root.
          return { root: repoPath(".") };
        }
        if (!existsSync(configPath)) {
          throw new Error(
            `The Cloudflare config ${configPath} does not exist. Every game builds its site and ` +
              `any Worker from ${CLOUDFLARE_CONFIG} at its repository root.`,
          );
        }
        ({ config: loaded } = await loadAndParseConfig(configPath, {
          isPreview: process.env[PREVIEW_BUILD_VARIABLE] === "true",
          mode: env.mode,
        }));
        return undefined;
      },
      order: "pre",
    },
    configEnvironment(name) {
      // Vite leaves a server-side build unminified by default.
      return name === workerEnvironment ? { build: { minify: true } } : undefined;
    },
    name: "game-kit-cloudflare-config",
  };
  const move: Plugin = {
    apply: "build",
    buildApp: {
      async handler(builder) {
        const built = join(builder.config.root, BUILD_OUTPUT);
        await mkdir(dirname(output), { recursive: true });
        await rename(built, output);
        const state = dirname(built);
        if ((await readdir(state)).length === 0) {
          await rmdir(state);
        }
      },
      // After the Cloudflare plugin writes the Build Output in its own post-ordered buildApp.
      order: "post",
    },
    name: "game-kit-cloudflare-output",
  };
  const plugins = cloudflare({
    config: () => withEntrypoint(dirname(configPath), loaded),
    viteEnvironment: { name: workerEnvironment },
  });
  return [setup, ...plugins, move].map(buildOrPreview);
}
