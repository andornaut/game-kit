import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

const scripts = fileURLToPath(new URL(".", import.meta.url));
const LIBRARIES = [
  "namespace-boundary.ts",
  "package-source.ts",
  "release-source.ts",
  "runtime.ts",
  "source-fingerprint.ts",
];

/** Each entry point with an argument list it must refuse before doing any work. */
const REFUSED: Record<string, string[]> = {
  "check-local.ts": ["deploy"],
  "check-release-consumers.ts": ["artifact.tgz"],
  "check.ts": ["release", "extra"],
  "ci-release-artifact.ts": ["extra"],
  "container-check.ts": ["lint", "extra"],
  "npm-cache.ts": ["save"],
  "pack.ts": [],
  "release-artifact.ts": [],
  "release-build.ts": [],
  "release-consumer-job.ts": ["--game", "archie"],
  "typecheck.ts": ["extra"],
};

function run(file: string, args: string[]) {
  return spawnSync(process.execPath, [`${scripts}${file}`, ...args], {
    cwd: scripts,
    encoding: "utf8",
    // Nothing a refused or help invocation may start is on this path.
    env: { ...process.env, PATH: "/nonexistent" },
  });
}

it("covers every script entry point", () => {
  const entries = readdirSync(scripts).filter(
    (file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !LIBRARIES.includes(file),
  );
  expect(entries.sort()).toEqual(Object.keys(REFUSED).sort());
});

it.each(Object.keys(REFUSED))("%s prints usage for either help flag", (file) => {
  for (const flag of ["--help", "-h"]) {
    const result = run(file, [flag]);
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^Usage: /);
    expect(result.stderr).toBe("");
  }
});

it.each(Object.entries(REFUSED))("%s refuses %j with usage and status 2", (file, args) => {
  const result = run(file, args);
  expect(result.status).toBe(2);
  expect(result.stderr).toMatch(/^Usage: /);
  expect(result.stderr).not.toMatch(/\n\s+at /);
});

it.each([
  ["check-local.ts", ["test", "--maxWorkers=8"]],
  ["check-local.ts", ["test", "src/rect.test.ts", "--minWorkers", "2"]],
  ["container-check.ts", ["working-tree", "test", "--maxWorkers=8"]],
])("%s refuses the worker override in %j before starting work", (file, args) => {
  const result = run(file, args);
  expect(result.status).toBe(2);
  expect(result.stderr).toMatch(/^Test worker limits are set in vitest\.config\.ts\.$/m);
});

it.each([["lint"], ["build"]])("check-local.ts refuses arguments after %s", (part) => {
  const result = run("check-local.ts", [part, "src/rect.test.ts"]);
  expect(result.status).toBe(2);
  expect(result.stderr).toMatch(/^Usage: /);
});
