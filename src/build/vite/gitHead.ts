import { execFileSync } from "node:child_process";

import { type BuildMetadata, buildMetadata } from "../buildVersion.ts";

// The repository's HEAD and whether its source tree differs from it.
export interface GitSourceState {
  // Whether tracked files differ from HEAD or nonignored untracked files exist. True when git
  // status cannot be read.
  readonly dirty: boolean;
  // HEAD's full hash, trimmed.
  readonly head: string;
}

// Shared HEAD/status evidence for app metadata and grouped precache validation. Outside a
// readable repository, env's SOURCE_REVISION_VARIABLE and SOURCE_CLEAN_VARIABLE attest it.
export function gitBuildMetadata(
  dir: string,
  env: Readonly<Record<string, string | undefined>>,
): BuildMetadata {
  return buildMetadata(() => gitSourceState(dir), env);
}

// HEAD's full hash, trimmed, for build/buildVersion's shortCommit. Throws when git is missing or
// dir is not in a repository.
export function gitHead(dir: string): string {
  return execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

// dir's repository HEAD and cleanliness. Untracked nonignored files count as a dirty source
// tree, and unknown cleanliness counts as dirty. Throws as gitHead does.
export function gitSourceState(dir: string): GitSourceState {
  const head = gitHead(dir);
  let dirty = true;
  try {
    dirty =
      execFileSync("git", ["status", "--porcelain=v1", "--untracked-files=all"], {
        cwd: dir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim().length !== 0;
  } catch {
    // Unknown cleanliness withholds grouped identity while retaining the HEAD label.
  }
  return { dirty, head };
}
