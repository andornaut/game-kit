import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { join } from "node:path";

import { beforeEach, expect, it, vi } from "vitest";

import {
  admitContainer,
  containerLimits,
  containerOptions,
  nodeImage,
  npmCacheVolume,
  runContainer,
} from "./runtime.ts";

vi.mock("node:os", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:os")>()),
  loadavg: vi.fn(() => [0, 0, 0]),
}));

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return { ...actual, spawnSync: vi.fn(actual.spawnSync) };
});

beforeEach(() => {
  vi.mocked(loadavg).mockReset().mockReturnValue([0, 0, 0]);
  vi.mocked(spawnSync).mockReset();
});

function exited(status: number, stdout = "", signal: NodeJS.Signals | null = null) {
  return { pid: 0, output: [], stdout, stderr: "", status, signal } as SpawnSyncReturns<string>;
}

/** Record every child command and answer Docker as a container that ran to `state`. */
function fakeDocker(state = "false 0") {
  const calls: string[][] = [];
  vi.mocked(spawnSync).mockImplementation(((command: string, args: string[]) => {
    calls.push([command, ...args]);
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

it("creates each container with the shared limits after load admission", () => {
  const calls = fakeDocker();
  runContainer({}, {}, ["--network", "none", "image", "true"]);
  const create = calls.find((call) => call[1] === "create")!;
  expect(create.slice(2)).toEqual([...containerLimits({}), "--network", "none", "image", "true"]);
  expect(vi.mocked(loadavg)).toHaveBeenCalledOnce();
  expect(calls.at(-1)).toEqual(["docker", "rm", "--force", "--volumes", "fixture"]);
});

it("refuses an oversized memory override before load admission or Docker", () => {
  const calls = fakeDocker();
  expect(() => runContainer({ CHECK_MEMORY: "5g" }, {}, ["image"])).toThrow(/4 GiB/);
  expect(calls).toEqual([]);
  expect(vi.mocked(loadavg)).not.toHaveBeenCalled();
});

it("keeps the timeout in the foreground so an interrupt reaches Docker", () => {
  const calls = fakeDocker();
  runContainer({}, { timeout: "900" }, ["image"]);
  expect(calls.find((call) => call[0] === "timeout")).toEqual([
    ...["timeout", "--foreground", "--signal=TERM", "--kill-after=10", "900"],
    ...["docker", "start", "--attach", "fixture"],
  ]);
});

it("reports an interrupted run when Docker returns while the container still runs", () => {
  const calls = fakeDocker("true 0");
  expect(() => runContainer({}, {}, ["image"])).toThrow(
    expect.objectContaining({ message: "Container run was interrupted.", status: 130 }),
  );
  expect(calls.at(-1)).toEqual(["docker", "rm", "--force", "--volumes", "fixture"]);
});

it("waits for load below 20 before a container start", () => {
  vi.mocked(loadavg)
    .mockReturnValueOnce([20, 0, 0])
    .mockReturnValueOnce([25, 0, 0])
    .mockReturnValueOnce([15, 0, 0]);
  const calls = fakeDocker();
  admitContainer();
  expect(calls).toEqual([
    ["sleep", "10"],
    ["sleep", "10"],
  ]);
});

it("stops waiting for load when the wait is interrupted", () => {
  vi.mocked(loadavg).mockReturnValue([30, 0, 0]);
  vi.mocked(spawnSync).mockReturnValue(exited(0, "", "SIGINT"));
  expect(() => admitContainer()).toThrow(expect.objectContaining({ status: 130 }));
  expect(spawnSync).toHaveBeenCalledOnce();
});
