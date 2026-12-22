import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { expect, it } from "vitest";

import vitestConfig from "../vitest.config.ts";
import { containerCheck, isNpmCacheMiss, NPM_CACHE_MISS } from "./container-check.ts";

const miss = [
  "npm error request to https://example.invalid/pkg failed:",
  "cache mode is 'only-if-cached' but no cached response is available.",
].join(" ");

it("classifies only an npm cache-miss code or the precise offline response diagnostic", () => {
  expect(isNpmCacheMiss("npm ERR! code ENOTCACHED\n")).toBe(true);
  expect(isNpmCacheMiss(miss)).toBe(true);
  expect(isNpmCacheMiss(`npm error code EUSAGE\n${miss}`)).toBe(false);
  expect(isNpmCacheMiss("npm error code EINTEGRITY\n")).toBe(false);
  expect(isNpmCacheMiss("npm error the lockfile mentions ENOTCACHED\n")).toBe(false);
});

it.each([
  ["npm error code ENOTCACHED", true],
  ["npm error code EUSAGE", false],
] as const)(
  "preserves the npm failure and marks only confirmed cache misses: %s",
  (diagnostic, marked) => {
    const evidence = mkdtempSync(join(tmpdir(), "release-npm-offline-"));
    writeFileSync(join(evidence, "npm"), '#!/bin/sh\nprintf "%s\\n" "$DIAGNOSTIC" >&2\nexit 7\n', {
      mode: 0o755,
    });
    const env = {
      ...process.env,
      DIAGNOSTIC: diagnostic,
      PATH: `${evidence}${delimiter}${process.env.PATH}`,
    };
    expect(() => containerCheck(env, ["install-offline", evidence])).toThrow(
      expect.objectContaining({ status: 7 }),
    );
    expect(readFileSync(join(evidence, "npm-ci-offline.log"), "utf8")).toContain(diagnostic);
    expect(existsSync(join(evidence, NPM_CACHE_MISS))).toBe(marked);
  },
);

it.each([
  ["working-tree", "deploy"],
  ["working-tree", "lint", "test"],
  ["build", "extra"],
  ["lint", "extra"],
])("rejects an unknown working-tree part before installing: %s %s", (...args) => {
  const bin = mkdtempSync(join(tmpdir(), "working-tree-part-"));
  writeFileSync(join(bin, "npm"), `#!/bin/sh\ntouch "${join(bin, "installed")}"\n`, {
    mode: 0o755,
  });
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` };
  expect(() => containerCheck(env, args)).toThrow(expect.objectContaining({ status: 2 }));
  expect(existsSync(join(bin, "installed"))).toBe(false);
});

it("lints through the npm lint scripts", () => {
  const bin = mkdtempSync(join(tmpdir(), "container-lint-"));
  const calls = join(bin, "calls");
  writeFileSync(join(bin, "npm"), `#!/bin/sh\necho "$*" >> "${calls}"\n`, { mode: 0o755 });
  containerCheck({ ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` }, ["lint"]);
  expect(readFileSync(calls, "utf8").trim().split("\n")).toEqual([
    "run lint:types",
    "run lint:node",
    "run lint:markdown",
  ]);
});

it("caps test workers only in the Vitest config", () => {
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  expect(vitestConfig.test?.maxWorkers).toBe(4);
  expect(JSON.stringify(manifest.scripts)).not.toMatch(/Workers/);
  expect(() => containerCheck(process.env, ["test", "--maxWorkers=8"])).toThrow(
    expect.objectContaining({ status: 2 }),
  );
});

it("installs, then passes the arguments after working-tree test to Vitest", () => {
  const root = mkdtempSync(join(tmpdir(), "working-tree-test-"));
  const calls = join(root, "calls");
  mkdirSync(join(root, "node_modules/vitest"), { recursive: true });
  writeFileSync(
    join(root, "node_modules/vitest/vitest.mjs"),
    [
      'import { appendFileSync } from "node:fs";',
      `appendFileSync(${JSON.stringify(calls)}, "vitest " + process.argv.slice(2).join(" ") + "\\n");`,
    ].join("\n"),
  );
  writeFileSync(join(root, "npm"), `#!/bin/sh\necho "npm $1" >> "${calls}"\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${root}${delimiter}${process.env.PATH}` };
  // The dispatcher runs Vitest by its path under the working directory.
  const cwd = process.cwd();
  process.chdir(root);
  try {
    containerCheck(env, ["working-tree", "test", "src/rect.test.ts", "-t", "area"]);
  } finally {
    process.chdir(cwd);
  }
  expect(readFileSync(calls, "utf8").trim().split("\n")).toEqual([
    "npm ci",
    "vitest run src/rect.test.ts -t area",
  ]);
});
