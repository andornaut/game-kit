import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, vi } from "vitest";

import {
  adoptArtifact,
  GAME_KIT_TEST_SCRIPT,
  GAME_TYPECHECK_SCRIPT,
  requireGameScripts,
  unsafeArchiveModes,
  unsafeArchivePaths,
} from "./release-consumer-job.ts";

const source = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function fixture(name: string) {
  const root = mkdtempSync(join(tmpdir(), "kit-release-version-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, "bin"));
  mkdirSync(join(root, ".claude/cache"), { recursive: true });
  const output = join(root, ".claude/proof-output");
  mkdirSync(output);
  for (const file of [
    "check-release-consumers.ts",
    "pack.ts",
    "release-source.ts",
    "runtime.ts",
    "source-fingerprint.ts",
  ]) {
    copyFileSync(join(source, "scripts", file), join(root, "scripts", file));
  }
  writeFileSync(join(root, ".nvmrc"), "24.21.0\n");
  writeFileSync(join(root, ".gitignore"), ".claude/\nbin/\n");
  // Model the isolated runner's status, compact copy-out, and cleanup commands.
  writeFileSync(
    join(root, "bin/docker"),
    `#!/bin/sh
case "$1" in
  create) printf "%s\\n" "$@" > "$CAPTURE"; echo fixture ;;
  start) [ -z "$FAILED_GAME" ] ;;
  inspect) echo "false 0" ;;
  cp)
    [ "$2" = fixture:/tmp/scratch/result/. ] || exit 8
    [ "$MISSING_RESULTS" = 1 ] && exit 0
    for game in archie chibi; do
      if grep -q "target=/repos/$game.git" "$CAPTURE"; then
        result=PASS
        [ "$game" = "$FAILED_GAME" ] && result=FAIL
        printf '%s\\n' "$result" > "$3/$game.RESULT"
      fi
    done ;;
esac
`,
    { mode: 0o755 },
  );
  git("init", "--quiet");
  git("config", "user.name", "Release fixture");
  git("config", "user.email", "release@example.invalid");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name, version: "0.1.0" }));
  git("add", ".");
  git("-c", "core.hooksPath=/dev/null", "commit", "--quiet", "--no-verify", "-m", "Fixture source");
  const revision = git("rev-parse", "HEAD");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name, version: "0.3.0" }));
  git("add", "package.json");
  git("-c", "core.hooksPath=/dev/null", "commit", "--quiet", "--no-verify", "-m", "Fixture head");
  const artifact = join(root, ".claude/release.tgz");
  writeFileSync(artifact, "opaque artifact, not a trusted version source");
  const hash = createHash("sha256").update(readFileSync(artifact)).digest("hex");
  const capture = join(root, ".claude/captured");
  const guard = join(root, ".claude/cache-guard.mjs");
  writeFileSync(
    guard,
    [
      `import { checkReleaseConsumers } from ${JSON.stringify(join(root, "scripts/check-release-consumers.ts"))};`,
      "const env = {...process.env};",
      "Object.defineProperty(env, process.env.FORBIDDEN_CACHE, {get(){throw new Error('Unselected cache read');}});",
      "checkReleaseConsumers(env, process.cwd(), process.argv.slice(2));",
    ].join("\n"),
  );
  const caches = {
    GAME_KIT_ARCHIE_CACHE: join(root, ".claude/cache"),
    GAME_KIT_CHIBI_CACHE: join(root, ".claude/cache"),
  };
  const run = (
    args = [artifact, hash, revision, root, revision, root, revision],
    cacheEnv: NodeJS.ProcessEnv = caches,
    forbiddenCache?: string,
  ) =>
    spawnSync(
      process.execPath,
      [forbiddenCache ? guard : join(root, "scripts/check-release-consumers.ts"), ...args],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          GAME_KIT_ARCHIE_CACHE: undefined,
          GAME_KIT_CHIBI_CACHE: undefined,
          GAME_KIT_PROOF_OPERATION: "gk-fixture",
          GAME_KIT_PROOF_OWNER: "game-kit",
          GAME_KIT_PROOF_DIRECTORY: output,
          ...cacheEnv,
          CAPTURE: capture,
          CHECK_ADMISSION: "true",
          FORBIDDEN_CACHE: forbiddenCache,
          PATH: `${root}/bin:${process.env.PATH}`,
        },
      },
    );
  const readReceipt = () => {
    const [attempt, ...other] = readdirSync(output);
    expect(other).toEqual([]);
    const directory = join(output, attempt!);
    expect(readdirSync(directory)).toEqual(["receipt.json"]);
    return JSON.parse(readFileSync(join(directory, "receipt.json"), "utf8"));
  };
  return { artifact, hash, capture, revision, root, run, readReceipt };
}

it("passes the version from the pinned source rather than current HEAD or artifact", () => {
  const { capture, hash, readReceipt, revision, root, run } = fixture("@andornaut/game-kit");
  expect(run().status).toBe(0);
  const args = readFileSync(capture, "utf8").trim().split("\n");
  expect(args.slice(-4)).toEqual([revision, "0.1.0", revision, revision]);
  expect(args).toContain("--network");
  expect(args.join(" ")).toContain("--cap-drop ALL --security-opt no-new-privileges");
  expect(args.join(" ")).toContain("--pids-limit 512");
  expect(args.some((arg) => arg.includes("target=/repos/archie.git"))).toBe(true);
  expect(args.some((arg) => arg.includes("target=/repos/chibi.git"))).toBe(true);
  expect(
    args.filter((arg) => arg.startsWith("type=bind")).every((arg) => arg.endsWith(",readonly")),
  ).toBe(true);
  const receipt = readReceipt();
  expect(receipt).toMatchObject({
    operation: "gk-fixture",
    owner: "game-kit",
    artifactSha256: hash,
    sourceRevision: revision,
    status: "PASS",
    scope: "archie-chibi-proof",
    games: ["archie", "chibi"].map((game) => ({ game, revision, result: "PASS" })),
    receipt: expect.stringContaining(join(root, ".claude/proof-output/gk-fixture.consumers.")),
  });
  expect(receipt.sourceAfter).toBe(receipt.sourceBefore);
});

it("rejects a source revision belonging to another package before launching Docker", () => {
  const { capture, run } = fixture("another-package");
  const result = run();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Source revision is not @andornaut/game-kit");
  expect(() => readFileSync(capture)).toThrow();
});

it("validates argument count and checksum shape", () => {
  const { revision, root, run } = fixture("@andornaut/game-kit");
  expect(run([]).status).toBe(2);
  const artifact = join(root, ".claude/release.tgz");
  const result = run([artifact, "ABC", revision, root, revision, root, revision]);
  expect(result.status).toBe(2);
  expect(result.stderr).toContain("64 lowercase hex digits");
});

it.each<[string, string | undefined]>([
  ["GAME_KIT_PROOF_OPERATION", undefined],
  ["GAME_KIT_PROOF_OPERATION", "gk/fixture"],
  ["GAME_KIT_PROOF_OWNER", undefined],
  ["GAME_KIT_PROOF_OWNER", "Game-Kit"],
  ["GAME_KIT_PROOF_DIRECTORY", undefined],
  ["GAME_KIT_PROOF_DIRECTORY", "relative/proof"],
])("names %s when it is %j, before launching Docker", (name, value) => {
  const { capture, root, run } = fixture("@andornaut/game-kit");
  const cache = join(root, ".claude/cache");
  const result = run(undefined, {
    GAME_KIT_ARCHIE_CACHE: cache,
    GAME_KIT_CHIBI_CACHE: cache,
    [name]: value,
  });
  expect(result.status).toBe(2);
  expect(result.stderr).toMatch(new RegExp(`^${name} must be `, "m"));
  expect(() => readFileSync(capture)).toThrow();
});

it.each<[string, Record<string, string>]>([
  ["only the Archie cache", { GAME_KIT_ARCHIE_CACHE: "/cache" }],
  ["only the Chibi cache", { GAME_KIT_CHIBI_CACHE: "/cache" }],
])("requires both game caches before launching Docker: %s", (_, cacheEnv) => {
  const { capture, run } = fixture("@andornaut/game-kit");
  const result = run(undefined, cacheEnv);
  const missing = "GAME_KIT_ARCHIE_CACHE" in cacheEnv ? "CHIBI" : "ARCHIE";
  expect(result.status).toBe(2);
  expect(result.stderr).toMatch(new RegExp(`^GAME_KIT_${missing}_CACHE must name `, "m"));
  expect(() => readFileSync(capture)).toThrow();
});

it("requires the snapshot's type check and kit test scripts", () => {
  const root = mkdtempSync(join(tmpdir(), "kit-consumer-test-script-"));
  const manifest = (scripts: Record<string, string>) =>
    writeFileSync(join(root, "package.json"), JSON.stringify({ scripts }));
  const kitTest = { [GAME_KIT_TEST_SCRIPT]: "vitest run src/a.test.ts" };
  manifest({ [GAME_TYPECHECK_SCRIPT]: "tsc", test: "vitest run" });
  expect(() => requireGameScripts("archie", root)).toThrow(
    'Archie snapshot defines no "test:game-kit" npm script',
  );
  manifest({ ...kitTest, check: "tsc" });
  expect(() => requireGameScripts("archie", root)).toThrow(
    'Archie snapshot defines no "typecheck" npm script',
  );
  manifest({ ...kitTest, [GAME_TYPECHECK_SCRIPT]: "tsc" });
  expect(() => requireGameScripts("archie", root)).not.toThrow();
});

it("refuses archive members outside package/ or with parent segments", () => {
  const listing = ["package/", "package/a.js", "other/b.js", "package/../c", "package/x/.."];
  expect(unsafeArchivePaths(`${listing.join("\n")}\n`)).toEqual(listing.slice(2));
});

it("refuses archive links and special files", () => {
  const modes = ["drwxr-xr-x 0/0 0 package/", "-rw-r--r-- 0/0 1 package/a", "lrwxrwxrwx 0/0 0 x"];
  expect(unsafeArchiveModes(modes.join("\n"))).toEqual([modes[2]]);
});

it("adapts only the declared kit dependency to the exact tarball", () => {
  const root = mkdtempSync(join(tmpdir(), "kit-consumer-manifest-"));
  const manifest = { dependencies: { "@andornaut/game-kit": "1.0.0", other: "2.0.0" }, name: "x" };
  writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
  adoptArtifact("/assets/release.tgz", root);
  expect(JSON.parse(readFileSync(join(root, "package.json"), "utf8"))).toEqual({
    ...manifest,
    dependencies: { "@andornaut/game-kit": "file:/assets/release.tgz", other: "2.0.0" },
  });
  writeFileSync(join(root, "package.json"), "{}");
  expect(() => adoptArtifact("/assets/release.tgz", root)).toThrow(/must declare game-kit/);
});

it.each(["chibi", "archie"] as const)(
  "isolates the %s CLI without reading or mounting the omitted game cache",
  (game) => {
    const { artifact, capture, hash, readReceipt, revision, root, run } =
      fixture("@andornaut/game-kit");
    const other = game === "chibi" ? "archie" : "chibi";
    const selectedCache = game === "chibi" ? "GAME_KIT_CHIBI_CACHE" : "GAME_KIT_ARCHIE_CACHE";
    const forbiddenCache = game === "chibi" ? "GAME_KIT_ARCHIE_CACHE" : "GAME_KIT_CHIBI_CACHE";
    const result = run(
      ["--game", game, artifact, hash, revision, root, revision],
      {
        [selectedCache]: join(root, ".claude/cache"),
        [forbiddenCache]: "/unselected-must-not-resolve",
      },
      forbiddenCache,
    );
    expect(result.status, result.stderr).toBe(0);
    const args = readFileSync(capture, "utf8").trim().split("\n");
    expect(args.slice(-6)).toEqual(["--game", game, hash, revision, "0.1.0", revision]);
    expect(args.some((arg) => arg.includes(`/repos/${game}.git`))).toBe(true);
    expect(
      args.some((arg) => arg.includes(`/repos/${other}.git`) || arg.includes(`/caches/${other}`)),
    ).toBe(false);
    expect(args.some((arg) => arg.includes("unselected-must-not-resolve"))).toBe(false);
    expect(readReceipt()).toMatchObject({
      status: "PARTIAL PASS",
      scope: "incomplete-release-proof",
      games: [{ game, revision, result: "PASS" }],
    });
  },
);

it("rejects unsupported single-game selection before resolving inputs or launching Docker", () => {
  const { capture, run } = fixture("@andornaut/game-kit");
  expect(run(["--game", "both", "/not-read", "bad", "bad", "/not-read", "bad"]).status).toBe(2);
  expect(() => readFileSync(capture)).toThrow();
});

it.each([
  [{ FAILED_GAME: "chibi" }, "FAIL"],
  [{ MISSING_RESULTS: "1" }, "UNKNOWN"],
] as const)("does not record a partial pass when the result is %j", (fault, outcome) => {
  const { artifact, hash, readReceipt, revision, root, run } = fixture("@andornaut/game-kit");
  const result = run(["--game", "chibi", artifact, hash, revision, root, revision], {
    GAME_KIT_CHIBI_CACHE: join(root, ".claude/cache"),
    ...fault,
  });
  expect(result.status).toBe(1);
  expect(readReceipt()).toMatchObject({
    status: "FAIL",
    games: [{ game: "chibi", revision, result: outcome }],
  });
});

it.each([
  ["both", false],
  ["chibi", false],
  ["archie", false],
  ["chibi", true],
  ["invalid", false],
] as const)("runs only selected job invocations for %s (failure: %s)", async (mode, fail) => {
  const fs = await import("node:fs");
  const cp = await import("node:child_process");
  const calls: { command: string; args: readonly string[]; cwd: string }[] = [];
  const bytes = "fixture artifact";
  const hash = createHash("sha256").update(bytes).digest("hex");
  vi.resetModules();
  vi.doMock("node:fs", () => ({
    ...fs,
    readFileSync: (path: string, ...args: unknown[]) => {
      if (path === "/harness/.nvmrc") {
        return process.versions.node;
      }
      if (path === "/assets/release.tgz") {
        return bytes;
      }
      if (path.startsWith("/tmp/work/") && path.endsWith("/package.json")) {
        return JSON.stringify({
          dependencies: { "@andornaut/game-kit": "0.19.0" },
          scripts: { "test:game-kit": "vitest run", typecheck: "tsc" },
        });
      }
      return Reflect.apply(fs.readFileSync, undefined, [path, ...args]);
    },
  }));
  vi.doMock("node:child_process", () => ({
    ...cp,
    execFileSync: (_command: string, args: readonly string[]) =>
      args[0] === "-tzf"
        ? "package/\n"
        : args[0] === "-tvzf"
          ? "drwxr-xr-x 0/0 0 package/\n"
          : Buffer.from(""),
    spawnSync: (command: string, args: readonly string[], options: { cwd: string }) => {
      calls.push({ args, command, cwd: options.cwd });
      return { status: fail && command === "npm" && args[0] === "ci" ? 1 : 0 };
    },
  }));
  const reported = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const { releaseConsumerJob } = await import("./release-consumer-job.ts");
    const args =
      mode === "both"
        ? [hash, "source", "0.20.0", "archie-ref", "chibi-ref"]
        : ["--game", mode, hash, "source", "0.20.0", "selected-ref"];
    if (fail || mode === "invalid") {
      expect(() => releaseConsumerJob(args)).toThrow();
      if (fail) {
        expect(reported).toHaveBeenCalledWith(
          expect.stringMatching(/^chibi release proof failed at selected-ref: npm ci .* status 1$/),
        );
      }
    } else {
      expect(() => releaseConsumerJob(args)).not.toThrow();
    }
    const expected = mode === "both" ? ["archie", "chibi"] : mode === "invalid" ? [] : [mode];
    expect([...new Set(calls.map((call) => call.cwd))]).toEqual(
      expected.map((game) => `/tmp/work/${game}`),
    );
    for (const game of expected) {
      expect(
        calls.some(
          (call) =>
            call.cwd === `/tmp/work/${game}` && call.command === "npm" && call.args[0] === "ci",
        ),
      ).toBe(true);
    }
    for (const game of expected) {
      expect(fs.readFileSync(`/tmp/scratch/result/${game}.RESULT`, "utf8")).toBe(
        fail ? "FAIL\n" : "PASS\n",
      );
    }
  } finally {
    reported.mockRestore();
    vi.doUnmock("node:fs");
    vi.doUnmock("node:child_process");
    vi.resetModules();
  }
});
