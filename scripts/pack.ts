// The release files of the committed HEAD: the full release gate, exported into an empty directory.
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { check } from "./check.ts";
import { main, ScriptError } from "./runtime.ts";

/**
 * Run the release gate on `root`'s committed HEAD and write `game-kit-<version>.tgz`,
 * `SOURCE_COMMIT` and `SHA256SUMS` to `out`, which must be empty or absent. A relative `out`
 * resolves from `root`.
 */
export function pack(env: NodeJS.ProcessEnv, root: string, out: string): void {
  const output = resolve(root, out);
  // Refused before the gate starts, which creates the directory only once every check passes.
  if (existsSync(output) && (!statSync(output).isDirectory() || readdirSync(output).length !== 0)) {
    throw new ScriptError(`Output directory ${out} must be empty`);
  }
  check(env, root, output);
}

const USAGE =
  "Usage: node scripts/pack.ts <empty-directory>\n" +
  "or: make pack OUT=<empty-directory>\n" +
  "Writes the tarball, SOURCE_COMMIT and SHA256SUMS of the committed HEAD.";

main(import.meta.url, USAGE, (args) => {
  const [out] = args;
  if (args.length !== 1 || out === undefined || out.startsWith("-")) {
    throw new ScriptError(USAGE, 2);
  }
  pack(process.env, resolve(dirname(fileURLToPath(import.meta.url)), ".."), out);
});
