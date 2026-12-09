// A game's whole Vite and Vitest config, for its vite.config.ts to export:
//
//   import { gameViteConfig } from "@andornaut/game-kit/build/gameConfig";
//   import type * as ConfigModules from "./src/tools/viteConfigModules";
//   export default gameViteConfig<typeof ConfigModules>({ ... });
//
// The game installs the compiled release artifact, with its vite and vitest dependencies. Vite
// and its module runner resolve the kit's explicit package exports before and after loading the
// config, so the config modules can import kit plugins such as phaserBuildPlugin.
//
// The game's repository is laid out as: pages/ (Vite's root; each HTML page's path under it is its
// URL, and pages load modules as /src/...), public/ (copied as is, unless publicFilesPlugin ships
// only the files the output names), src/, and package.json (its version is __APP_VERSION__). The
// build writes dist/, or with the cloudflare option the Cloudflare Build Output at
// .cloudflare/output/v1/ (build/cloudflareBuild). Vitest runs the game's own src/ tests.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { type Plugin, type PluginOption, runnerImport } from "vite";
import type { ViteUserConfig } from "vitest/config";

import type { BuildMetadata } from "../buildVersion.ts";
import { PHASER_ENTRY_ID } from "../phaserBuild.ts";
import { gitBuildMetadata } from "./gitHead.ts";

// A Cloudflare Workers build, from build/cloudflareBuild's cloudflareBuild().
export interface GameCloudflareBuild {
  // The plugins that build the site and any Worker into the Build Output, given repoPath.
  readonly plugins: (repoPath: (path: string) => string) => Plugin[];
  // The Vite environment that builds the Worker.
  readonly workerEnvironment: string;
}

export interface GameViteOptions<Modules> {
  // The size in kB past which the build warns about a chunk: just above the largest, so growth
  // still warns.
  readonly chunkSizeWarningLimit: number;
  // cloudflareBuild(), to build the site and any Worker into the Cloudflare Build Output at
  // .cloudflare/output/v1/ in place of dist/. Absent for a game that builds dist/.
  readonly cloudflare?: GameCloudflareBuild;
  // The module (relative to repoRoot) that exports what plugins needs from the game's code.
  readonly configModules: string;
  // Each page's entry name and HTML file, relative to repoRoot, in build input order.
  readonly pages: Readonly<Record<string, string>>;
  // The game's plugins, given configModules' exports and repoPath.
  readonly plugins: (
    modules: Modules,
    repoPath: (path: string) => string,
    metadata: BuildMetadata,
  ) => PluginOption[];
  // A host name the dev and preview servers answer besides localhost, or undefined for none.
  readonly previewHost: string | undefined;
  // The repository's root: import.meta.dirname in vite.config.ts.
  readonly repoRoot: string;
  // Vitest's per-test time limit, in ms.
  readonly testTimeout: number;
}

async function flatPlugins(option: PluginOption): Promise<Plugin[]> {
  const value = await option;
  if (Array.isArray(value)) {
    return (await Promise.all(value.map(flatPlugins))).flat();
  }
  return value ? [value] : [];
}

// The plugins, each kept out of the environment named name and otherwise applied to an
// environment as its own applyToEnvironment allows.
export async function outsideEnvironment(
  name: string,
  plugins: readonly PluginOption[],
): Promise<Plugin[]> {
  return (await flatPlugins([...plugins])).map((plugin) => ({
    ...plugin,
    applyToEnvironment: (environment) =>
      environment.name !== name &&
      (plugin.applyToEnvironment === undefined || plugin.applyToEnvironment(environment)),
  }));
}

// The Vite and Vitest config for a game laid out as above. Phaser and phaserBuildPlugin's entry
// go in their own chunk, so a game code change keeps the Phaser chunk's hashed name and a new
// service worker's precache gets it from the browser's HTTP cache. __APP_VERSION__ and
// __COMMIT__ (declared by build/vite/buildInfo) are fixed per commit, so two builds of one
// commit match. The commit is CI_COMMIT_VARIABLE in process.env, else the repository's HEAD.
export async function gameViteConfig<Modules>(
  options: GameViteOptions<Modules>,
): Promise<ViteUserConfig> {
  // An absolute path in the repository. Vite resolves relative paths against root, which is
  // pages/, so every path goes through here instead.
  const repoPath = (path: string) => resolve(options.repoRoot, path);
  const metadata = gitBuildMetadata(repoPath("."), process.env);
  // configFile: false, so the runner resolves its own config from these options alone rather than
  // loading vite.config.ts, which calls this function, again.
  const { module } = await runnerImport<Modules>(repoPath(options.configModules), {
    configFile: false,
  });
  const packageVersion: string = JSON.parse(readFileSync(repoPath("package.json"), "utf8")).version;
  const hosts = options.previewHost === undefined ? [] : [options.previewHost];
  const rolldownOptions = {
    input: Object.fromEntries(
      Object.entries(options.pages).map(([name, page]) => [name, repoPath(page)]),
    ),
    output: {
      codeSplitting: {
        groups: [
          {
            name: "phaser",
            test: (id: string) =>
              id === PHASER_ENTRY_ID || /[\\/]node_modules[\\/]phaser[\\/]/.test(id),
          },
        ],
      },
    },
  };
  const plugins = options.plugins(module, repoPath, metadata);
  const { cloudflare } = options;
  return {
    ...(cloudflare === undefined
      ? {
          build: {
            chunkSizeWarningLimit: options.chunkSizeWarningLimit,
            // Outside root, so Vite would leave the previous build's files in place without it.
            emptyOutDir: true,
            outDir: repoPath("dist"),
            rolldownOptions,
          },
          plugins,
        }
      : {
          // The Cloudflare plugin sets each environment's output directory. The pages and the
          // game's plugins belong to the client environment: a Worker environment inherits the
          // top-level build options, and its build has no pages.
          build: { chunkSizeWarningLimit: options.chunkSizeWarningLimit },
          environments: { client: { build: { rolldownOptions } } },
          plugins: [
            ...(await outsideEnvironment(cloudflare.workerEnvironment, plugins)),
            ...cloudflare.plugins(repoPath),
          ],
        }),
    define: {
      __APP_VERSION__: JSON.stringify(packageVersion),
      __BUILD_ID__: metadata.buildId === undefined ? "undefined" : JSON.stringify(metadata.buildId),
      __COMMIT__: JSON.stringify(metadata.commit),
    },
    preview: { allowedHosts: hosts },
    publicDir: repoPath("public"),
    // The pages load their modules as /src/..., which names the repository's src/ rather than
    // pages/src/.
    resolve: { alias: { "/src": repoPath("src") } },
    root: repoPath("pages"),
    server: {
      allowedHosts: hosts,
      // The dev server serves src/ and node_modules/ from outside root, as /@fs/ URLs.
      fs: { allow: [repoPath(".")] },
    },
    test: {
      environment: "node",
      include: ["src/**/*.test.ts"],
      // At most four test files run at once, the CPU limit of the games' check containers.
      maxWorkers: 4,
      root: repoPath("."),
      // The kit's phaser/ adapters import phaser at runtime. Inlining the kit lets a test's
      // vi.mock("phaser") reach them; an external kit module would load the real Phaser.
      server: { deps: { inline: ["@andornaut/game-kit"] } },
      testTimeout: options.testTimeout,
    },
  };
}
