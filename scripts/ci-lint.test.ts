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

it("tests in CI through the local runner and packages on the runner", () => {
  const workflow = read(".github/workflows/test.yml");
  const verify = /\n {2}verify:\n([\s\S]*?)(?:\n {2}\S|$)/.exec(workflow)?.[1] ?? "";
  expect(verify).toMatch(/\n {6}- run: make test$/m);
  expect(verify).not.toMatch(/- run: npm (?:run )?test\b/);
  expect(verify).toContain("npm run build");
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
