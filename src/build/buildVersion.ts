import { isBuildId } from "../web/pwa/index.ts";

export { isBuildId } from "../web/pwa/index.ts";

// What the build shows when it knows no commit: no CI variable and no git repository.
export const UNKNOWN_COMMIT = "dev";
const SHORT_LENGTH = 8;
const COMMIT_SHA = /^[0-9a-f]{40}$/;

// The variable Cloudflare Workers Builds sets to the commit it builds.
export const CI_COMMIT_VARIABLE = "WORKERS_CI_COMMIT_SHA";

// A build without a readable Git repository attests its source with these two variables: the
// full commit hash its tree was snapshotted from, and "true" when the snapshot matched that commit
// with no tracked changes and no nonignored untracked files, else "false".
export const SOURCE_REVISION_VARIABLE = "GAME_KIT_SOURCE_REVISION";
export const SOURCE_CLEAN_VARIABLE = "GAME_KIT_SOURCE_CLEAN";

export interface BuildMetadata {
  readonly buildId: string | undefined;
  readonly commit: string;
}

interface SourceState {
  readonly dirty: boolean;
  readonly head: string;
}

// Resolve one identity for app constants and plugin options. readSource (Git) wins; only when it
// throws does env's source attestation stand in. A CI label still works without either, but a
// grouped build needs a clean, known HEAD matching that identity.
export function buildMetadata(
  readSource: () => SourceState,
  env: Readonly<Record<string, string | undefined>>,
): BuildMetadata {
  let source: SourceState | undefined;
  try {
    source = readSource();
  } catch {
    source = attestedSource(env);
  }
  const head = source?.head.trim() ?? "";
  const ci = env[CI_COMMIT_VARIABLE]?.trim().toLowerCase() ?? "";
  const full = isBuildId(ci) ? ci : head;
  return Object.freeze({
    buildId: source?.dirty === false && isBuildId(full) && full === head ? full : undefined,
    commit: shortCommit(() => head, env),
  });
}

// env's source attestation, or undefined unless SOURCE_REVISION_VARIABLE is a full commit hash
// and SOURCE_CLEAN_VARIABLE is exactly "true" or "false". A malformed pair attests nothing.
function attestedSource(
  env: Readonly<Record<string, string | undefined>>,
): SourceState | undefined {
  const head = env[SOURCE_REVISION_VARIABLE]?.trim().toLowerCase() ?? "";
  const clean = env[SOURCE_CLEAN_VARIABLE]?.trim();
  if (!isBuildId(head) || (clean !== "true" && clean !== "false")) {
    return undefined;
  }
  return { dirty: clean === "false", head };
}

// The build's commit, shortened to 8 characters: env's CI_COMMIT_VARIABLE, else readHead (git's
// HEAD, such as build/vite/gitHead), else UNKNOWN_COMMIT. A full hash shortened here, rather
// than git's --short, has the same length on every machine.
export function shortCommit(
  readHead: () => string,
  env: Readonly<Record<string, string | undefined>>,
): string {
  const fromCi = env[CI_COMMIT_VARIABLE]?.trim().toLowerCase() ?? "";
  if (COMMIT_SHA.test(fromCi)) {
    return fromCi.slice(0, SHORT_LENGTH);
  }
  try {
    const head = readHead().trim();
    return COMMIT_SHA.test(head) ? head.slice(0, SHORT_LENGTH) : UNKNOWN_COMMIT;
  } catch {
    return UNKNOWN_COMMIT;
  }
}
