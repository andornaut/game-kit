import { expect, it, vi } from "vitest";

import { releaseArtifactDisposition } from "./ci-release-artifact.ts";

const REPOSITORY = "andornaut/game-kit";
const VERSION = "0.102.2";
const TAG = `v${VERSION}`;
const BASE = `https://github.com/${REPOSITORY}/releases/download/${TAG}`;
const DIGEST = `sha256:${"a".repeat(64)}`;

const assets = [`game-kit-${VERSION}.tgz`, "SOURCE_COMMIT", "SHA256SUMS"].map((name) => ({
  browser_download_url: `${BASE}/${name}`,
  digest: DIGEST,
  name,
  state: "uploaded",
}));

it("skips branches, pull requests and mismatched tags without consulting releases", async () => {
  const lookup = vi.fn();
  const refs = ["refs/heads/work", "refs/pull/12/merge", "refs/tags/v0.102.1"];
  const results = await Promise.all(
    refs.map((ref) => releaseArtifactDisposition(REPOSITORY, ref, VERSION, lookup)),
  );
  expect(results).toEqual(refs.map(() => ({ upload: false })));
  expect(lookup).not.toHaveBeenCalled();
});

it.each(["refs/heads/main", `refs/tags/${TAG}`])(
  "keeps the checked package for pending release ref %s",
  async (ref) => {
    const notPublished = vi.fn(async () => new Response(null, { status: 404 }));
    await expect(
      releaseArtifactDisposition(REPOSITORY, ref, VERSION, notPublished),
    ).resolves.toEqual({ upload: true });
    expect(notPublished).toHaveBeenCalledExactlyOnceWith(TAG);
  },
);

it("uses the immutable package and provenance references for a published version", async () => {
  await expect(
    releaseArtifactDisposition(REPOSITORY, "refs/heads/main", VERSION, async () =>
      Response.json({ assets, draft: false, immutable: true, tag_name: TAG }),
    ),
  ).resolves.toEqual({
    reference: assets.map((asset) => `${asset.browser_download_url} ${DIGEST}`).join("\n"),
    upload: false,
  });
});

it("distinguishes a draft awaiting assets from an unverified publication", async () => {
  const lookup = async () => Response.json({ draft: true, tag_name: TAG });
  await expect(
    releaseArtifactDisposition(REPOSITORY, `refs/tags/${TAG}`, VERSION, lookup),
  ).resolves.toEqual({ upload: true });
  await expect(
    releaseArtifactDisposition(REPOSITORY, "refs/heads/main", VERSION, async () =>
      Response.json({ draft: false, immutable: true, tag_name: TAG }),
    ),
  ).rejects.toThrow("no verified game-kit");
  await expect(
    releaseArtifactDisposition(
      REPOSITORY,
      "refs/heads/main",
      VERSION,
      async () => new Response(null, { status: 403 }),
    ),
  ).rejects.toThrow("GitHub returned 403");
});
