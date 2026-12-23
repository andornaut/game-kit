import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

it("lints in CI through the local runner and its digest-pinned ShellCheck image", () => {
  const workflow = read(".github/workflows/test.yml");
  const lint = /\n {2}lint:\n([\s\S]*?)\n {2}\S/.exec(workflow)?.[1] ?? "";
  expect(lint).toMatch(/\n {6}- run: make lint$/m);
  expect(lint).not.toContain("npm run lint");
  expect(read("Makefile")).toMatch(/^lint build:\n\t@\.\/tests\/container\/check-stock \$@$/m);
  expect(read("scripts/check-local.ts")).toMatch(
    /"koalaman\/shellcheck:v[\d.]+@sha256:[0-9a-f]{64}"/,
  );
  const manifest = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
  expect(Object.values(manifest.scripts).join("\n")).not.toContain("shellcheck");
});

it("verifies in CI through the release gate and keeps the published-version handoff", () => {
  const workflow = read(".github/workflows/test.yml");
  const verify = /\n {2}verify:\n([\s\S]*?)(?:\n {2}\S|$)/.exec(workflow)?.[1] ?? "";
  expect(verify).toMatch(/\n {8}run: make pack OUT=\.claude\/release-output$/m);
  expect(verify).not.toMatch(/npm (?:ci|run|test)\b/);
  expect(verify.indexOf("make pack")).toBeLessThan(
    verify.indexOf("scripts/ci-release-artifact.ts"),
  );
  expect(verify).toContain("steps.release.outputs.upload == 'true'");
  for (const file of ["game-kit-*.tgz", "SHA256SUMS", "SOURCE_COMMIT"]) {
    expect(verify).toContain(`.claude/release-output/${file}`);
  }
  expect(read("Makefile")).toMatch(
    /^pack:\n\t@node scripts\/pack\.ts \$\(if \$\(OUT\),"\$\(OUT\)"\)$/m,
  );
  const { scripts } = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
  expect(scripts).not.toHaveProperty("build");
});

it("routes verify, focused tests and both browser modes through the Makefile", () => {
  const makefile = read("Makefile");
  expect(makefile).toMatch(/^test:\n\t@\.\/tests\/container\/check-stock test \$\(ARGS\)$/m);
  expect(makefile).toMatch(
    /^e2e:\n\t@\.\/tests\/container\/e2e\n\t@\.\/tests\/container\/e2e --grouped$/m,
  );
  expect(makefile).not.toMatch(/^check:.*e2e/m);
  const { scripts } = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
  expect(scripts.verify).toBe("make check");
  expect(scripts).not.toHaveProperty("check");
});

it("pins the package version in the README install command", () => {
  const { version } = JSON.parse(read("package.json")) as { version: string };
  expect(read("README.md")).toMatch(new RegExp(`^version=${version.replaceAll(".", "\\.")}$`, "m"));
});
