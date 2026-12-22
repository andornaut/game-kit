// The release gate: the local check runner in release mode, on the committed HEAD.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { checkLocal } from "./check-local.ts";
import { main, ScriptError } from "./runtime.ts";

/** Verify and prove the committed release, optionally exporting the checked artifacts. */
export function check(env: NodeJS.ProcessEnv, root: string, releaseDirectory?: string): void {
  checkLocal(env, root, { mode: "release", releaseDirectory });
}

const USAGE = "Usage: check.ts [release-directory]";

main(import.meta.url, USAGE, (args) => {
  if (args.length > 1) {
    throw new ScriptError(USAGE, 2);
  }
  check(process.env, resolve(dirname(fileURLToPath(import.meta.url)), ".."), args[0]);
});
