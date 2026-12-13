// Checks a game against its build's Phaser (build/phaserBuild): a test calls
// phaserBuildProblems with the game's PhaserBuild and its shipped modules, and expects []. Node
// only, for tests; it needs the game's typescript dependency.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import {
  PHASER_ESM_FLAGS,
  type PhaserBuild,
  type PhaserExports,
  phaserExports,
  phaserFlags,
} from "../../phaserBuild.ts";
import { phaserSourceDir } from "./phaserSource.ts";
import { flagBlocks, type LackingNames, phaserUses } from "./phaserUseScan.ts";

// What a feature flag set false takes from the build's Phaser beyond what its `typeof <FLAG>`
// blocks register (flagGatedNames): the constant that asks for the renderer it removes, and for
// FEATURE_SOUND the sound manager (game.sound, a scene's sound) and the loader file types that
// decode through it. A flag with no row removes nothing a game reaches.
const FLAG_FEATURES: Readonly<
  Record<string, Pick<LackingNames, "imports" | "loaders" | "systems">>
> = {
  CANVAS_RENDERER: { imports: new Set(["CANVAS"]), loaders: new Set(), systems: new Set() },
  FEATURE_SOUND: {
    imports: new Set(),
    loaders: new Set(["audio", "audioSprite"]),
    systems: new Set(["sound"]),
  },
  WEBGL_RENDERER: { imports: new Set(["WEBGL"]), loaders: new Set(), systems: new Set() },
};

const FACTORY = /GameObject(?:Factory|Creator)\.register\('(\w+)'/g;
const PLUGIN = /PluginCache\.register\('\w+',\s*\w+,\s*'(\w+)'/g;
const GAME_OBJECT = /GameObjects\.(\w+) = require/g;
const REQUIRE = /require\('(\.[^']+)'\)/g;

// Phaser's source files under dir, a folder under phaser/src/.
function phaserFiles(sourceDir: string, dir: string): string[] {
  return (readdirSync(join(sourceDir, dir), { recursive: true }) as string[])
    .filter((path) => path.endsWith(".js"))
    .map((path) => join(sourceDir, dir, path));
}

function matches(pattern: RegExp, text: string): string[] {
  return [...text.matchAll(pattern)].map(([, name]) => name ?? "");
}

// The factories and game object classes that Phaser's source registers only inside its
// `typeof <flag>` blocks, directly or in a module a block requires.
function flagGatedNames(
  sourceDir: string,
  flag: string,
): Pick<LackingNames, "factories" | "gameObjects"> {
  const factories = new Set<string>();
  const gameObjects = new Set<string>();
  for (const file of phaserFiles(sourceDir, ".")) {
    for (const block of flagBlocks(flag, readFileSync(file, "utf8"))) {
      const required = matches(REQUIRE, block).map((module) => {
        const path = join(dirname(file), module);
        return path.endsWith(".js") ? path : `${path}.js`;
      });
      const texts = [
        block,
        ...required.filter(existsSync).map((path) => readFileSync(path, "utf8")),
      ];
      texts.flatMap((text) => matches(FACTORY, text)).forEach((name) => factories.add(name));
      matches(GAME_OBJECT, block).forEach((name) => gameObjects.add(name));
    }
  }
  return { factories, gameObjects };
}

// What the build's Phaser lacks: the omitted namespaces, what only their folders register, and
// what each feature flag the build sets false takes out (FLAG_FEATURES, flagGatedNames).
function lackingNames(sourceDir: string, exports: PhaserExports, build: PhaserBuild): LackingNames {
  const folders = build.omitted.flatMap((name) => {
    const module = exports.namespaces.get(name) ?? "";
    return module.split("/").length === 2 ? [module] : [];
  });
  const texts = folders
    .flatMap((folder) => phaserFiles(sourceDir, folder))
    .map((file) => readFileSync(file, "utf8"));
  const offFlags = Object.entries(phaserFlags(build))
    .filter(([flag, on]) => !on && flag in FLAG_FEATURES)
    .map(([flag]) => flag);
  const gated = offFlags.map((flag) => flagGatedNames(sourceDir, flag));
  const features = offFlags.flatMap((flag) => FLAG_FEATURES[flag] ?? []);
  return {
    factories: new Set([
      ...texts.flatMap((text) => matches(FACTORY, text)),
      ...gated.flatMap(({ factories }) => [...factories]),
    ]),
    gameObjects: new Set(gated.flatMap(({ gameObjects }) => [...gameObjects])),
    imports: new Set([...build.omitted, ...features.flatMap(({ imports }) => [...imports])]),
    loaders: new Set(features.flatMap(({ loaders }) => [...loaders])),
    plugins: new Set(["physics", ...texts.flatMap((text) => matches(PLUGIN, text))]),
    systems: new Set(features.flatMap(({ systems }) => [...systems])),
  };
}

// Every TypeScript module under each of dirs (relative to root) but the tests: what a game ships.
export function shippedModules(root: string, dirs: readonly string[]): string[] {
  return dirs.flatMap((dir) =>
    (readdirSync(join(root, dir), { recursive: true }) as string[])
      .filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"))
      .map((path) => join(root, dir, path)),
  );
}

// What is wrong with build for a game whose shipped modules are files (absolute paths, reported
// relative to root): an omitted namespace or a flag Phaser does not have, and each use of
// something the build leaves out, as "<file>: <use>". [] when the build serves the game.
export function phaserBuildProblems(
  build: PhaserBuild,
  root: string,
  files: readonly string[],
): string[] {
  const sourceDir = phaserSourceDir();
  const exports = phaserExports(readFileSync(join(sourceDir, "phaser-esm.js"), "utf8"));
  const names = lackingNames(sourceDir, exports, build);
  return [
    ...build.omitted
      .filter((name) => !exports.namespaces.has(name))
      .map((name) => `Phaser exports no namespace ${name}`),
    ...Object.keys(build.flags)
      .filter((flag) => !(flag in PHASER_ESM_FLAGS))
      .map((flag) => `Phaser has no feature flag ${flag}`),
    ...files.flatMap((file) =>
      phaserUses(names, readFileSync(file, "utf8")).map((use) => `${relative(root, file)}: ${use}`),
    ),
  ];
}
