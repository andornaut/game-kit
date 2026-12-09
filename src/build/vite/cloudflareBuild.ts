// The Cloudflare Workers build a game passes as gameViteConfig's cloudflare option:
//
//   import { cloudflareBuild } from "@andornaut/game-kit/build/cloudflareBuild";
//   export default gameViteConfig<typeof ConfigModules>({ cloudflare: cloudflareBuild(), ... });
//
// @cloudflare/vite-plugin reads cloudflare.config.ts from the Vite root and writes the Build Output
// under it, and a game's Vite root is pages/. These plugins give it the repository's config file
// instead and move the Build Output to the repository's .cloudflare/output/, where cf and Delivery
// Kit read it. They apply to `vite build` and `vite preview` only, so the dev server and Vitest run
// as they do without the option. The module imports the optional peers @cloudflare/vite-plugin and
// @cloudflare/config, so only a game that builds with Cloudflare imports it.
import { mkdir, readdir, rename, rm, rmdir } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";

import { loadAndParseConfig } from "@cloudflare/config";
import { cloudflare } from "@cloudflare/vite-plugin";
import type { ConfigEnv, Plugin, UserConfig } from "vite";

import type { GameCloudflareBuild } from "./gameConfig.ts";

export interface CloudflareBuildOptions {
  // The Cloudflare config file, relative to the repository: cloudflare.config.ts when absent.
  readonly config?: string;
}

// The Build Output's directory relative to a project root, holding the v1/ version directory.
export const BUILD_OUTPUT = ".cloudflare/output";

// The Vite environment that builds the game's Worker.
export const WORKER_ENVIRONMENT = "worker";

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
function withEntrypoint(directory: string, loaded: CloudflareConfig | undefined, file: string) {
  if (loaded?.worker === undefined) {
    throw new Error(`${file} must define a Worker using the \`worker\` property.`);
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

// The Cloudflare plugins for the game's site and any Worker its config file defines. A relative
// Worker entrypoint in the file names a path relative to the file.
export function cloudflareBuild(options: CloudflareBuildOptions = {}): GameCloudflareBuild {
  const file = options.config ?? "cloudflare.config.ts";
  return {
    plugins(repoPath) {
      const configPath = repoPath(file);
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
          return name === WORKER_ENVIRONMENT ? { build: { minify: true } } : undefined;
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
        config: () => withEntrypoint(dirname(configPath), loaded, file),
        viteEnvironment: { name: WORKER_ENVIRONMENT },
      });
      return [setup, ...plugins, move].map(buildOrPreview);
    },
    workerEnvironment: WORKER_ENVIRONMENT,
  };
}
