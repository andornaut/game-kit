import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeEach, expect, it, vi } from "vitest";

import {
  containerLimits,
  containerOptions,
  nodeImage,
  npmCacheVolume,
  runContainer,
} from "./runtime.ts";

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return { ...actual, spawnSync: vi.fn(actual.spawnSync) };
});

beforeEach(() => {
  vi.mocked(spawnSync).mockReset();
});

function exited(status: number, stdout = "", signal: NodeJS.Signals | null = null) {
  return { pid: 0, output: [], stdout, stderr: "", status, signal } as SpawnSyncReturns<string>;
}

const ADMISSION = fileURLToPath(new URL("../tests/container/admit", import.meta.url));

/**
 * Record every child command and answer Docker as a container that ran to `state`, with `start`
 * as the attached client's own result and `admission` as the admission command's.
 */
function fakeDocker(
  state = "false 0",
  start: Partial<SpawnSyncReturns<string>> = {},
  admission: Partial<SpawnSyncReturns<string>> = {},
) {
  const calls: string[][] = [];
  vi.mocked(spawnSync).mockImplementation(((command: string, args: string[]) => {
    calls.push([command, ...args]);
    if (command !== "docker") {
      return { ...exited(0), ...admission };
    }
    if (args[0] === "start") {
      return { ...exited(0), ...start };
    }
    return exited(0, args[0] === "create" ? "fixture\n" : args[0] === "inspect" ? state : "");
  }) as typeof spawnSync);
  return calls;
}

it.each(["24.21.0", "v24.21.0"])("uses root Node version %s for every container job", (version) => {
  const root = mkdtempSync(join(tmpdir(), "kit-image-"));
  writeFileSync(join(root, ".nvmrc"), `${version}\n`);
  expect(nodeImage(root)).toBe("node:24.21.0");
});

it.each([
  [{}, "game-kit-npm-cache"],
  [{ GAME_KIT_NPM_CACHE: "kit-cache.2" }, "kit-cache.2"],
])("names the npm cache volume from %o", (env, volume) => {
  expect(npmCacheVolume(env)).toBe(volume);
});

it.each(["/home/cache", "cache/sub"])("refuses the host path %s as a cache", (path) => {
  expect(() => npmCacheVolume({ GAME_KIT_NPM_CACHE: path })).toThrow(/Docker volume/);
});

it("runs every container as the dedicated identity with each checkout group", () => {
  const root = mkdtempSync(join(tmpdir(), "kit-identity-"));
  expect(containerOptions(root, root).join(" ")).toBe(
    `--user 19001:19001 --group-add ${statSync(root).gid} -e HOME=/tmp --mount type=volume,dst=/tmp`,
  );
});

it("limits every container and honours the memory and open-file overrides", () => {
  expect(containerLimits({}).join(" ")).toBe(
    "--read-only --cap-drop ALL --security-opt no-new-privileges --cpus 4 " +
      "--memory 4294967296 --pids-limit 512 --ulimit nofile=256:256",
  );
  const lowered = containerLimits({ CHECK_MEMORY: "512m", CHECK_NOFILE: "4096" }).join(" ");
  expect(lowered).toContain("--memory 536870912");
  expect(lowered).toContain("--ulimit nofile=4096:4096");
  expect(() => containerLimits({ CHECK_MEMORY: "5g" })).toThrow(/at or below 4 GiB/);
});

it.each(["0.5", "1", "3.25", "4", "4.0"])("accepts %s CPUs", (cpus) => {
  const limits = containerLimits({ CHECK_CPUS: cpus });
  expect(limits[limits.indexOf("--cpus") + 1]).toBe(cpus);
});

it.each(["0", "0.0", "-1", "4.5", "5", ".5", "4.", "1e0", "two"])(
  "refuses %s CPUs with status 2",
  (cpus) => {
    expect(() => containerLimits({ CHECK_CPUS: cpus })).toThrow(
      expect.objectContaining({ status: 2, message: expect.stringMatching(/^CHECK_CPUS must/) }),
    );
  },
);

it("creates each container with the shared limits after the kit's admission admits it", () => {
  const calls = fakeDocker();
  runContainer({}, {}, ["--network", "none", "image", "true"]);
  expect(calls[0]).toEqual([ADMISSION]);
  const create = calls.find((call) => call[1] === "create")!;
  expect(create.slice(2)).toEqual([...containerLimits({}), "--network", "none", "image", "true"]);
  expect(calls.at(-1)).toEqual(["docker", "rm", "--force", "--volumes", "fixture"]);
});

it("admits through the command CHECK_ADMISSION names", () => {
  const calls = fakeDocker();
  runContainer({ CHECK_ADMISSION: "fixture-admission" }, {}, ["image"]);
  expect(calls[0]).toEqual(["fixture-admission"]);
  expect(calls[1]?.[1]).toBe("create");
});

it.each([
  ["refuses under load", 75, { status: 75 }],
  ["fails on any other admission status", 1, { status: 2 }],
  ["stops on an interrupted admission", 130, { signal: "SIGINT" as const, status: null }],
])("%s with status %i before Docker", (_, status, admission) => {
  const calls = fakeDocker("false 0", {}, admission);
  expect(() => runContainer({}, {}, ["image"])).toThrow(expect.objectContaining({ status }));
  expect(calls).toEqual([[ADMISSION]]);
});

it("refuses an oversized memory override before admission or Docker", () => {
  const calls = fakeDocker();
  expect(() => runContainer({ CHECK_MEMORY: "5g" }, {}, ["image"])).toThrow(/4 GiB/);
  expect(calls).toEqual([]);
});

it("limits the attached client in Node, with no timeout command between it and an interrupt", () => {
  const calls = fakeDocker();
  runContainer({}, { timeout: "900" }, ["image"]);
  expect(calls.some((call) => call[0] === "timeout")).toBe(false);
  const start = vi.mocked(spawnSync).mock.calls.find(([, args]) => args?.[0] === "start")!;
  expect(start[1]).toEqual(["start", "--attach", "fixture"]);
  expect(start[2]).toMatchObject({ killSignal: "SIGKILL", timeout: 900_000 });
});

it("reports a run past its limit with status 124 and removes the container", () => {
  const error = Object.assign(new Error("spawnSync docker ETIMEDOUT"), { code: "ETIMEDOUT" });
  const calls = fakeDocker("true 0", { error, signal: "SIGKILL", status: null });
  expect(() => runContainer({}, { timeout: "900" }, ["image"])).toThrow(
    expect.objectContaining({ message: "Container ran longer than 900 seconds.", status: 124 }),
  );
  expect(calls.at(-1)).toEqual(["docker", "rm", "--force", "--volumes", "fixture"]);
});

it.each(["15m", "0", "-1", ""])("refuses the time limit %j before Docker", (seconds) => {
  const calls = fakeDocker();
  expect(() => runContainer({}, { timeout: seconds }, ["image"])).toThrow(
    expect.objectContaining({ status: 2 }),
  );
  expect(calls).toEqual([]);
});

it.each([
  ["a client that exits 0 while the container runs", "true 0", {}],
  ["a client that exits 124 while the container runs", "true 0", { status: 124 }],
  ["a client that exits 0 for a container stopped by the signal", "false 130", {}],
  ["a client killed by the signal", "false 0", { signal: "SIGINT" as const, status: null }],
])("reports %s as interrupted", (_, state, start) => {
  const calls = fakeDocker(state, start);
  expect(() => runContainer({}, { timeout: "900" }, ["image"])).toThrow(
    expect.objectContaining({ message: "Container run was interrupted.", status: 130 }),
  );
  expect(calls.at(-1)).toEqual(["docker", "rm", "--force", "--volumes", "fixture"]);
});

it("passes a failing container's status through when the run has a limit", () => {
  fakeDocker("false 3", { status: 3 });
  expect(() => runContainer({}, { timeout: "900" }, ["image"])).toThrow(
    expect.objectContaining({ message: "Container exited with status 3.", status: 3 }),
  );
});

it("reports an interrupted run when Docker returns while the container still runs", () => {
  const calls = fakeDocker("true 0");
  expect(() => runContainer({}, {}, ["image"])).toThrow(
    expect.objectContaining({ message: "Container run was interrupted.", status: 130 }),
  );
  expect(calls.at(-1)).toEqual(["docker", "rm", "--force", "--volumes", "fixture"]);
});
