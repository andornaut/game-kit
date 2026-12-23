import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";

import { packageSnapshot, sourceCommit } from "./package-source.ts";

const revision = "a".repeat(40);
it.each([
  { SOURCE_COMMIT: "short", SOURCE_DATE_EPOCH: "1700000000" },
  { SOURCE_COMMIT: revision, SOURCE_DATE_EPOCH: "" },
])("rejects missing or malformed source identity %o", (env) => {
  expect(() => sourceCommit(env)).toThrow();
});

it("packs a source snapshot into the tarball, SOURCE_COMMIT and SHA256SUMS of both", () => {
  const root = mkdtempSync(join(tmpdir(), "release-source-test-"));
  const output = join(root, "release");
  mkdirSync(join(root, "scripts"));
  writeFileSync(join(root, "fixture.txt"), "Pinned input\n");
  writeFileSync(
    join(root, "scripts/release-build.ts"),
    [
      'import { copyFileSync, writeFileSync } from "node:fs";',
      'import { join } from "node:path";',
      'copyFileSync("fixture.txt", join(process.argv[2], "fixture.txt"));',
      'writeFileSync(join(process.argv[2], "package.json"),',
      '  JSON.stringify({name: "game-kit-fixture", version: "0.1.0"}));',
    ].join("\n"),
  );
  const env = { ...process.env, SOURCE_COMMIT: revision, SOURCE_DATE_EPOCH: "1700000000" };
  const artifact = packageSnapshot(env, root, output);
  const extract = (file: string) =>
    execFileSync("tar", ["-xOf", artifact, `package/${file}`], { encoding: "utf8" });
  expect(extract("fixture.txt")).toBe("Pinned input\n");
  expect(extract("SOURCE_COMMIT")).toBe(`${revision}\n`);
  expect(readdirSync(output).sort()).toEqual(["SHA256SUMS", "SOURCE_COMMIT", "game-kit-0.1.0.tgz"]);
  const sha256 = (name: string) =>
    createHash("sha256")
      .update(readFileSync(join(output, name)))
      .digest("hex");
  expect(readFileSync(join(output, "SHA256SUMS"), "utf8")).toBe(
    `${sha256("game-kit-0.1.0.tgz")}  game-kit-0.1.0.tgz\n${sha256("SOURCE_COMMIT")}  SOURCE_COMMIT\n`,
  );
});
