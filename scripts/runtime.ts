// Shared host policy for the containers that verify, package and prove the kit.
import { execFileSync, spawnSync, type SpawnSyncOptions } from "node:child_process";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { loadavg } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The dedicated container identity, which owns nothing on the host. */
export const CONTAINER_UID = 19001;
export const DEFAULT_NPM_CACHE_VOLUME = "game-kit-npm-cache";
// Mounted where the image holds a sticky world-writable directory, which a new volume inherits.
export const NPM_CACHE_MOUNT = "/var/tmp";
/** Containers start only below this one-minute load average. */
export const LOAD_LIMIT = 20;
const ADMISSION_MINUTES = 15;
// The status a shell reports for an interrupted command.
const INTERRUPTED = 130;
// The status GNU timeout reports for a command that ran out of time.
const TIMED_OUT = 124;

/** A failure whose message is the whole report, with the process exit status to use. */
export class ScriptError extends Error {
  readonly status: number;
  constructor(message: string, status = 1) {
    super(message);
    this.status = status;
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function nodeImage(root: string): string {
  return `node:${readFileSync(join(root, ".nvmrc"), "utf8").trim().replace(/^v/, "")}`;
}

export function npmCacheVolume(env: NodeJS.ProcessEnv): string {
  const name = env.GAME_KIT_NPM_CACHE || DEFAULT_NPM_CACHE_VOLUME;
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(name)) {
    throw new ScriptError("GAME_KIT_NPM_CACHE must name a Docker volume, not a path.", 2);
  }
  return name;
}

/** Docker memory sizes use powers of 1024. Return bounded, positive bytes. */
function memoryLimit(value = "4g"): string {
  const parts = /^([+]?\d+(?:\.\d*)?|[+]?\.\d+)(e[+-]?\d+)? *(b|[kmgtp](?:b|ib)?)?$/i.exec(value);
  const unit = parts?.[3]?.[0]?.toLowerCase() ?? "b";
  const bytes = Number((parts?.[1] ?? "NaN") + (parts?.[2] ?? "")) * 1024 ** "bkmgtp".indexOf(unit);
  if (!Number.isFinite(bytes) || bytes < 1 || bytes > 4 * 1024 ** 3) {
    throw new ScriptError("CHECK_MEMORY must be a positive Docker size at or below 4 GiB.", 2);
  }
  return String(Math.floor(bytes));
}

/** Docker takes fractional CPUs. Accept a decimal above zero and at most four, as stock does. */
function cpuLimit(value = "4"): string {
  if (!/^([0-3](\.[0-9]+)?|4(\.0+)?)$/.test(value) || /^0(\.0+)?$/.test(value)) {
    throw new ScriptError("CHECK_CPUS must be a decimal greater than zero and at most 4.", 2);
  }
  return value;
}

/**
 * Security options and resource limits that `runContainer` gives every container. `CHECK_CPUS`
 * lowers the four CPUs, `CHECK_MEMORY` the 4 GiB memory cap, and `CHECK_NOFILE` sets the
 * open-file limit.
 */
export function containerLimits(env: NodeJS.ProcessEnv): string[] {
  // A low descriptor limit makes a build that opens too many files at once fail with EMFILE here.
  const nofile = env.CHECK_NOFILE || "256";
  return [
    "--read-only",
    ...["--cap-drop", "ALL"],
    ...["--security-opt", "no-new-privileges"],
    ...["--cpus", cpuLimit(env.CHECK_CPUS || undefined)],
    ...["--memory", memoryLimit(env.CHECK_MEMORY || undefined)],
    ...["--pids-limit", "512"],
    ...["--ulimit", `nofile=${nofile}:${nofile}`],
  ];
}

/** The dedicated identity and per-run scratch for a container; checkout groups grant reads. */
export function containerOptions(...checkouts: string[]): string[] {
  const id = `${CONTAINER_UID}:${CONTAINER_UID}`;
  const groups = new Set(checkouts.map((checkout) => String(statSync(checkout).gid)));
  return [
    ...["--user", id],
    ...[...groups].flatMap((group) => ["--group-add", group]),
    ...["-e", "HOME=/tmp"],
    // A per-run volume rather than tmpfs, so results survive for docker cp after exit.
    ...["--mount", "type=volume,dst=/tmp"],
  ];
}

export function readOnlyMount(source: string, target: string): string[] {
  return ["--mount", `type=bind,source=${source},target=${target},readonly`];
}

export function git(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
}

const SIGNALS = ["SIGHUP", "SIGINT", "SIGTERM"] as const;

function deferSignal(): void {}

/**
 * Run `body` with terminal and process-group signals deferred, so its `finally` cleanup runs. The
 * same signal stops the foreground child, whose failure then ends the run. A synchronous body never
 * yields to the handler, so a signal sent to this process alone waits for the current child.
 */
export function deferSignals<T>(body: () => T): T {
  for (const signal of SIGNALS) {
    process.on(signal, deferSignal);
  }
  try {
    return body();
  } finally {
    for (const signal of SIGNALS) {
      process.off(signal, deferSignal);
    }
  }
}

/** Wait up to 15 minutes for the one-minute load average to fall below `LOAD_LIMIT`. */
export function admitContainer(): void {
  let load = loadavg()[0]!;
  if (!(load < LOAD_LIMIT)) {
    const deadline = performance.now() + ADMISSION_MINUTES * 60_000;
    console.log(`Waiting for one-minute load below ${LOAD_LIMIT} (current ${load}).`);
    while (!(load < LOAD_LIMIT)) {
      const remaining = deadline - performance.now();
      if (remaining <= 0) {
        throw new ScriptError(
          `One-minute load stayed at or above ${LOAD_LIMIT} for ${ADMISSION_MINUTES} minutes (current ${load}).`,
        );
      }
      // A child sleep, unlike an in-process wait, ends on a terminal interrupt.
      const pause = spawnSync("sleep", [String(Math.min(remaining, 10_000) / 1000)]);
      if (pause.error) {
        throw pause.error;
      }
      if (pause.signal !== null) {
        throw new ScriptError("Interrupted while waiting for load to fall.", INTERRUPTED);
      }
      load = loadavg()[0]!;
    }
  }
  console.log(`Starting container at one-minute load ${load}.`);
}

export interface ContainerRun {
  /** Host directory receiving the contents of `from` after the container exits. */
  copyOut?: { from: string; to: string };
  input?: Buffer;
  /** Destination of the container's stdout and stderr: inherited, or an open file descriptor. */
  output?: "inherit" | number;
  /** Optional limit in seconds for the attached container; the run then fails with status 124. */
  timeout?: string;
}

function timeoutMilliseconds(seconds: string): number {
  if (!/^\d+(\.\d+)?$/.test(seconds) || Number(seconds) <= 0) {
    throw new ScriptError("CHECK_TIMEOUT_SECONDS must be a positive number of seconds.", 2);
  }
  return Number(seconds) * 1000;
}

function docker(args: string[], options: SpawnSyncOptions = {}): string {
  const result = spawnSync("docker", args, { encoding: "utf8", ...options });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new ScriptError(`docker ${args[0]} exited with status ${result.status}.`);
  }
  return String(result.stdout ?? "").trim();
}

/**
 * Run one container with the shared limits once load admits it, copy its results out as the host
 * user, then remove it with its volumes, also after an interrupt.
 */
export function runContainer(
  env: NodeJS.ProcessEnv,
  { copyOut, input, output = "inherit", timeout }: ContainerRun,
  args: string[],
): void {
  const limits = containerLimits(env);
  const limit = timeout === undefined ? undefined : timeoutMilliseconds(timeout);
  admitContainer();
  deferSignals(() => {
    const create = input === undefined ? ["create"] : ["create", "--interactive"];
    const id = docker([...create, ...limits, ...args], { stdio: ["ignore", "pipe", "inherit"] });
    try {
      const start = input === undefined ? ["start", "--attach"] : ["start", "--attach", "-i"];
      // Node enforces the limit rather than a timeout command, since uutils timeout reports an
      // interrupt as a timeout. The client stays in this process group, so an interrupt reaches it.
      const result = spawnSync("docker", [...start, id], {
        input,
        stdio: [input === undefined ? "ignore" : "pipe", output, output],
        ...(limit === undefined ? {} : { killSignal: "SIGKILL", timeout: limit }),
      });
      const timedOut = (result.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
      if (result.error && !timedOut) {
        throw result.error;
      }
      // An interrupted Docker client can exit 0 and leave the container running, so the
      // container's own state decides.
      const state = docker(["inspect", "--format", "{{.State.Running}} {{.State.ExitCode}}", id]);
      if (
        !timedOut &&
        (result.signal !== null ||
          state.startsWith("true ") ||
          (result.status === 0 && state !== "false 0"))
      ) {
        throw new ScriptError("Container run was interrupted.", INTERRUPTED);
      }
      let copied = true;
      if (copyOut) {
        copied =
          spawnSync("docker", ["cp", `${id}:${copyOut.from}/.`, copyOut.to], { stdio: "inherit" })
            .status === 0;
      }
      if (timedOut) {
        throw new ScriptError(`Container ran longer than ${timeout} seconds.`, TIMED_OUT);
      }
      if (result.status !== 0) {
        throw new ScriptError(
          `Container exited with status ${result.status}.`,
          timeout === undefined ? 1 : (result.status ?? 1),
        );
      }
      if (!copied) {
        throw new ScriptError(`Cannot copy ${copyOut?.from} out of the container.`);
      }
    } finally {
      spawnSync("docker", ["rm", "--force", "--volumes", id], { stdio: "ignore" });
    }
  });
}

const HELP = new Set(["--help", "-h"]);

function isHelp(args: string[]): boolean {
  return args.length === 1 && HELP.has(args[0]!);
}

function exitStatus(error: unknown): number {
  console.error(errorMessage(error));
  return error instanceof ScriptError ? error.status : 1;
}

/**
 * Run a script's entry point when it is the process main module. A lone `--help` or `-h` prints
 * `usage`; the entry refuses other arguments it does not accept with `ScriptError(usage, 2)`.
 */
export function main(url: string, usage: string, entry: (args: string[]) => void): void {
  const invoked = process.argv[1];
  if (invoked === undefined || realpathSync(invoked) !== fileURLToPath(url)) {
    return;
  }
  const args = process.argv.slice(2);
  if (isHelp(args)) {
    console.log(usage);
    return;
  }
  try {
    entry(args);
  } catch (error) {
    process.exitCode = exitStatus(error);
  }
}

/**
 * The arguments of a script whose module body is its entry point. Help and a `ScriptError` from
 * `validate` end the process here, as `main` would.
 */
export function moduleArguments(usage: string, validate: (args: string[]) => void): string[] {
  const args = process.argv.slice(2);
  if (isHelp(args)) {
    console.log(usage);
    process.exit(0);
  }
  try {
    validate(args);
  } catch (error) {
    process.exit(exitStatus(error));
  }
  return args;
}
