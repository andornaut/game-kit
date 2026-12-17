import { appendFileSync, readFileSync } from "node:fs";

import { errorMessage, main, ScriptError } from "./runtime.ts";

interface PublishedRelease {
  assets?: { browser_download_url?: string; digest?: string; name?: string; state?: string }[];
  draft?: boolean;
  immutable?: boolean;
  tag_name?: string;
}

export async function releaseArtifactDisposition(
  repository: string,
  ref: string,
  version: string,
  lookup: (tag: string) => Promise<Response>,
): Promise<{ upload: boolean; reference?: string }> {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new ScriptError("Expected the package's exact release version.");
  }
  const tag = `v${version}`;
  if (ref !== "refs/heads/main" && ref !== `refs/tags/${tag}`) {
    return { upload: false };
  }

  const response = await lookup(tag);
  if (response.status === 404) {
    return { upload: true };
  }
  if (!response.ok) {
    throw new ScriptError(`Cannot verify release ${tag}: GitHub returned ${response.status}.`);
  }
  const release = (await response.json()) as PublishedRelease;
  if (release.tag_name === tag && release.draft === true) {
    return { upload: true };
  }
  if (release.tag_name !== tag || release.draft !== false || release.immutable !== true) {
    throw new ScriptError(`Published release ${tag} is missing immutable provenance.`);
  }
  const base = `https://github.com/${repository}/releases/download/${tag}`;
  const references = [`game-kit-${version}.tgz`, "SOURCE_COMMIT", "SHA256SUMS"].map((name) => {
    const url = `${base}/${name}`;
    const asset = release.assets?.find((asset) => asset.name === name);
    if (
      asset?.state !== "uploaded" ||
      asset.browser_download_url !== url ||
      !/^sha256:[a-f0-9]{64}$/.test(asset.digest ?? "")
    ) {
      throw new ScriptError(`Published release ${tag} has no verified ${name} reference.`);
    }
    return `${url} ${asset.digest}`;
  });
  return { reference: references.join("\n"), upload: false };
}

async function writeDisposition(env: NodeJS.ProcessEnv): Promise<void> {
  const {
    GH_TOKEN: token,
    GITHUB_API_URL: api,
    GITHUB_OUTPUT: output,
    GITHUB_REF: ref,
    GITHUB_REPOSITORY: repository,
  } = env;
  if (!api || !output || !ref || !repository || !token) {
    throw new ScriptError("GitHub Actions environment is required.");
  }
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  const { reference, upload } = await releaseArtifactDisposition(repository, ref, version, (tag) =>
    fetch(`${api}/repos/${repository}/releases/tags/${tag}`, {
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15000),
    }),
  );
  appendFileSync(output, `upload=${upload}\n`);
  if (reference !== undefined) {
    console.log(`Verified published release assets:\n${reference}`);
  }
}

const USAGE =
  "Usage: ci-release-artifact.ts\n" +
  "Run in GitHub Actions with GH_TOKEN; writes upload=true|false to GITHUB_OUTPUT.";

main(import.meta.url, USAGE, (args) => {
  if (args.length !== 0) {
    throw new ScriptError(USAGE, 2);
  }
  void writeDisposition(process.env).catch((error: unknown) => {
    console.error(errorMessage(error));
    process.exitCode = 1;
  });
});
