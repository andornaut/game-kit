// Derive the distribution interface from the explicit source exports.
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { main, ScriptError } from "./runtime.ts";

// Source exports are module paths or types-only entries; built exports may add an import.
interface Manifest {
  devDependencies?: unknown;
  exports: Record<string, string | { import?: string; types: string }>;
  files?: string[];
  scripts?: unknown;
}

function copyAsset(source: string, target: string): void {
  copyFileSync(source, target);
  chmodSync(target, 0o644);
}

/** Compile the current directory's source and write its distribution manifest to `destination`. */
function releaseBuild(destination: string): void {
  execFileSync(
    process.execPath,
    [
      "node_modules/typescript/bin/tsc",
      "-p",
      "tsconfig.release.json",
      "--outDir",
      `${destination}/dist`,
    ],
    { stdio: "inherit" },
  );
  const manifest = JSON.parse(readFileSync("package.json", "utf8")) as Manifest;
  for (const [name, entry] of Object.entries(manifest.exports)) {
    if (name === "./package.json") {
      continue;
    }
    if (typeof entry === "object") {
      const target = entry.types.replace("./src/", "./dist/");
      mkdirSync(dirname(resolve(destination, target)), { recursive: true });
      copyAsset(entry.types, resolve(destination, target));
      manifest.exports[name] = { types: target };
    } else if (/\.(?:css|json|mjs)$/.test(entry)) {
      const target = entry.replace("./src/", "./dist/");
      mkdirSync(dirname(resolve(destination, target)), { recursive: true });
      copyAsset(entry, resolve(destination, target));
      manifest.exports[name] = target;
    } else {
      const target = entry.replace("./src/", "./dist/").replace(/\.ts$/, ".js");
      manifest.exports[name] = { types: target.replace(/\.js$/, ".d.ts"), import: target };
    }
  }
  delete manifest.devDependencies;
  delete manifest.scripts;
  manifest.files = ["dist", "README.md", "LICENSE", "SOURCE_COMMIT"];
  writeFileSync(`${destination}/package.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  for (const file of ["README.md", "LICENSE"]) {
    copyAsset(file, `${destination}/${file}`);
  }
}

const USAGE = "Usage: release-build.ts <destination>";

main(import.meta.url, USAGE, (args) => {
  if (args.length !== 1) {
    throw new ScriptError(USAGE, 2);
  }
  releaseBuild(resolve(args[0]!));
});
