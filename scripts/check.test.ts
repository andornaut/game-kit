import { execFileSync, spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, vi } from "vitest";

import { check } from "./check.ts";
import { checkLocal } from "./check-local.ts";
import { CHECK_EVIDENCE, NPM_CACHE_MISS } from "./container-check.ts";
import { pack } from "./pack.ts";
import { git, runContainer, ScriptError } from "./runtime.ts";

vi.mock("./runtime.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./runtime.ts")>()),
  runContainer: vi.fn(),
}));

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "local-check-"));
  mkdirSync(join(root, "tests/container"), { recursive: true });
  copyFileSync(
    new URL("../tests/container/stock", import.meta.url),
    join(root, "tests/container/stock"),
  );
  writeFileSync(join(root, ".gitignore"), ".claude/\n");
  writeFileSync(join(root, ".nvmrc"), "v24.21.0\n");
  writeFileSync(join(root, "example.txt"), "pinned content");
  git(root, "init", "--quiet");
  git(root, "config", "user.email", "fixture@example.invalid");
  git(root, "config", "user.name", "Release fixture");
  git(root, "add", ".");
  git(root, "commit", "--no-verify", "--quiet", "-m", "Pinned release");
  const revision = git(root, "rev-parse", "HEAD");
  const destination = join(root, ".claude/output");
  const run = vi.mocked(runContainer);
  run.mockReset();
  return { destination, revision, root, run };
}

function mountedSource(args: string[]): string {
  const mount = args.find(
    (arg) => arg.startsWith("type=bind,source=") && arg.endsWith(",readonly"),
  )!;
  return mount.slice("type=bind,source=".length, mount.indexOf(",target="));
}

it("keeps checks, cache fill and packaging proof on the pinned source even if HEAD moves", () => {
  const { destination, revision, root, run } = fixture();
  git(root, "config", "tar.umask", "0077");
  const inputs: string[] = [];
  run.mockImplementation((_, { copyOut, input }, args) => {
    if (input === undefined) {
      expect(args).toContain("/bin/shellcheck");
      const file = join(mountedSource(args), "example.txt");
      expect(readFileSync(file, "utf8")).toBe("pinned content");
      expect(statSync(file).mode & 0o004).toBe(0o004);
      return;
    }
    inputs.push(execFileSync("git", ["get-tar-commit-id"], { encoding: "utf8", input }).trim());
    if (inputs.length === 1) {
      writeFileSync(join(copyOut!.to, NPM_CACHE_MISS), "");
      writeFileSync(join(root, "example.txt"), "replacement content");
      git(root, "commit", "--all", "--no-verify", "--quiet", "-m", "Moved HEAD");
      throw new ScriptError("Confirmed offline miss.");
    }
  });
  expect(() => check({}, root, destination)).toThrow(/Source changed/);
  expect(inputs).toEqual(Array<string>(4).fill(revision));
  const args = run.mock.calls.map(([, , parameters]) => parameters);
  expect(args.map((parameters) => parameters[parameters.indexOf("--network") + 1])).toEqual([
    "none",
    "none",
    "bridge",
    "none",
    "none",
  ]);
  expect(args[4]!.slice(-3, -1)).toEqual(["artifact", revision]);
  expect(existsSync(destination)).toBe(false);
});

it("reports a non-cache failure after one offline attempt", () => {
  const { destination, root, run } = fixture();
  const installError = new ScriptError("Offline npm ci failed with EUSAGE.");
  run
    .mockImplementationOnce(() => {})
    .mockImplementationOnce((_, { copyOut }) => {
      writeFileSync(join(copyOut!.to, "transient-diagnostic.txt"), "container diagnostics");
      throw installError;
    });
  expect(() => check({}, root, destination)).toThrow(installError);
  expect(run).toHaveBeenCalledTimes(2);
  expect(existsSync(destination)).toBe(false);
  expect(existsSync(run.mock.calls[1]![1].copyOut!.to)).toBe(false);
  expect(existsSync(join(root, ".claude"))).toBe(false);
});

it("reports both source movement and a failed check", () => {
  const { destination, root, run } = fixture();
  run
    .mockImplementationOnce(() => {})
    .mockImplementationOnce(() => {
      writeFileSync(join(root, "example.txt"), "changed during verification");
      throw new ScriptError("Offline npm ci failed with EUSAGE.");
    });
  const diagnostics = [
    "Source changed during verification.",
    "The gate also failed: Offline npm ci failed with EUSAGE.",
  ].join("\n");
  expect(() => check({}, root, destination)).toThrow(diagnostics);
  expect(existsSync(destination)).toBe(false);
});

it("exports only the artifacts copied from the offline proof container", () => {
  const { destination, revision, root, run } = fixture();
  run.mockImplementation((_, { copyOut }, args) => {
    if (args.includes("artifact")) {
      expect(existsSync(destination)).toBe(false);
      expect(copyOut?.from).toBe(join(CHECK_EVIDENCE, "release"));
      writeFileSync(join(copyOut!.to, "game-kit-0.1.0.tgz"), "checked tarball");
      writeFileSync(join(copyOut!.to, "SOURCE_COMMIT"), revision);
    }
  });
  check({}, root, destination);
  expect(readFileSync(join(destination, "game-kit-0.1.0.tgz"), "utf8")).toBe("checked tarball");
  expect(readFileSync(join(destination, "SOURCE_COMMIT"), "utf8")).toBe(revision);
});

it("packs into an empty or absent directory, a relative one resolved from the checkout", () => {
  const { destination, revision, root, run } = fixture();
  run.mockImplementation((_, { copyOut }, args) => {
    if (args.includes("artifact")) {
      writeFileSync(join(copyOut!.to, "SOURCE_COMMIT"), revision);
    }
  });
  const cwd = process.cwd();
  process.chdir(tmpdir());
  try {
    pack({}, root, ".claude/output");
  } finally {
    process.chdir(cwd);
  }
  expect(readdirSync(destination)).toEqual(["SOURCE_COMMIT"]);
});

it.each(["a file in it", "a file in its place"])(
  "refuses to pack into a directory with %s before starting a container",
  (kind) => {
    const { destination, root, run } = fixture();
    if (kind === "a file in it") {
      mkdirSync(destination, { recursive: true });
      writeFileSync(join(destination, "stale.tgz"), "stale");
    } else {
      mkdirSync(join(root, ".claude"));
      writeFileSync(destination, "stale");
    }
    expect(() => pack({}, root, ".claude/output")).toThrow(
      "Output directory .claude/output must be empty",
    );
    expect(run).not.toHaveBeenCalled();
  },
);

it("verifies dirty working-tree bytes and refuses to use them for a release", () => {
  const { destination, root, run } = fixture();
  writeFileSync(join(root, "example.txt"), "dirty content");
  run.mockImplementation((_, { copyOut }, args) => {
    expect(readFileSync(join(mountedSource(args), "example.txt"), "utf8")).toBe("dirty content");
    expect(copyOut).toBeUndefined();
  });
  checkLocal(process.env, root, { mode: "working-tree" });
  expect(run).toHaveBeenCalledTimes(2);
  expect(run.mock.calls[1]![2].at(-1)).toBe("working-tree");
  expect(() => check({}, root, destination)).toThrow(/requires a clean checkout/);
  expect(run).toHaveBeenCalledTimes(2);
  expect(existsSync(destination)).toBe(false);
});

it.each([
  ["lint", ["shellcheck", "working-tree lint"]],
  ["test", ["working-tree test"]],
  ["build", ["working-tree build"]],
] as const)("runs only the %s part of a working-tree check", (part, launches) => {
  const { root, run } = fixture();
  checkLocal(process.env, root, { mode: "working-tree", part });
  expect(
    run.mock.calls.map(([, , args]) =>
      args.includes("/bin/shellcheck") ? "shellcheck" : args.slice(-2).join(" "),
    ),
  ).toEqual(launches);
});

it("passes Vitest arguments to the test part of a working-tree check", () => {
  const { root, run } = fixture();
  const vitestArgs = ["src/rect.test.ts", "-t", "area"];
  checkLocal(process.env, root, { mode: "working-tree", part: "test", vitestArgs });
  expect(run).toHaveBeenCalledTimes(1);
  expect(run.mock.calls[0]![2].slice(-5)).toEqual(["working-tree", "test", ...vitestArgs]);
});

it("rejects oversized memory before launching a container", () => {
  const { root, run } = fixture();
  const mode = { mode: "release", releaseDirectory: undefined } as const;
  expect(() => checkLocal({ CHECK_MEMORY: "5g" }, root, mode)).toThrow(/at or below 4 GiB/);
  expect(run).not.toHaveBeenCalled();
});

it("removes the container and its scratch when a check is interrupted", async () => {
  const { root } = fixture();
  const work = mkdtempSync(join(tmpdir(), "local-check-interrupt-"));
  const [bin, temp] = [join(work, "bin"), join(work, "tmp")];
  mkdirSync(bin);
  mkdirSync(temp);
  const [log, ready] = [join(work, "docker.log"), join(work, "ready")];
  // Like Docker, the client exits 0 on an interrupt and leaves the container running.
  writeFileSync(
    join(bin, "docker"),
    `#!/bin/sh
case "$1" in
  create) echo fixture ;;
  start)
    trap 'echo signalled >> "${log}"; exit 0' INT TERM
    : > "${ready}"
    i=0
    while [ "$i" -lt 150 ]; do sleep 0.1; i=$((i + 1)); done
    exit 7 ;;
  inspect) echo "true 0" ;;
  rm) echo "$*" >> "${log}" ;;
esac
`,
    { mode: 0o755 },
  );
  const driver = join(work, "driver.mjs");
  const checkLocalModule = fileURLToPath(new URL("check-local.ts", import.meta.url));
  writeFileSync(
    driver,
    [
      `import { checkLocal } from ${JSON.stringify(checkLocalModule)};`,
      "try {",
      '  checkLocal(process.env, process.argv[2], { mode: "working-tree", part: "build" });',
      "} catch (error) {",
      "  console.error(error.message);",
      "  process.exitCode = error.status ?? 1;",
      "}",
    ].join("\n"),
  );
  // A process group of its own stands in for the terminal's foreground group.
  const child = spawn(process.execPath, [driver, root], {
    detached: true,
    env: {
      ...process.env,
      CHECK_ADMISSION: "true",
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      TMPDIR: temp,
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  const exit = new Promise<number | null>((resolve) => {
    child.on("exit", resolve);
  });
  await vi.waitFor(() => expect(existsSync(ready)).toBe(true), { timeout: 20_000, interval: 50 });
  process.kill(-child.pid!, "SIGINT");
  expect([await exit, stderr]).toEqual([130, "Container run was interrupted.\n"]);
  const calls = readFileSync(log, "utf8");
  expect(calls).toMatch(/^signalled\n/);
  expect(calls).toMatch(/\nrm --force --volumes fixture\n$/);
  expect(readdirSync(temp)).toEqual([]);
}, 30_000);
