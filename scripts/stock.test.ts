import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it, vi } from "vitest";

const stock = fileURLToPath(new URL("../tests/container/stock", import.meta.url));
const SCRIPT = 'source "$1"; stock_begin "$2"; stock_run_image image -- true';

/**
 * A Docker stand-in that records each argument of every call in `args` and each call on one line
 * in `calls`. `run` writes its cidfile, records `started`, then runs for `RUN_SECONDS` (default 0).
 * Admission passes unless `CHECK_ADMISSION` names `refuse-admission`, which exits 75.
 */
function standIn(env: NodeJS.ProcessEnv) {
  const root = mkdtempSync(join(tmpdir(), "kit-stock-"));
  const bin = join(root, "bin");
  const temp = join(root, "tmp");
  mkdirSync(bin);
  mkdirSync(temp);
  const capture = join(root, "args");
  const calls = join(root, "calls");
  writeFileSync(
    join(bin, "docker"),
    `#!/bin/sh
printf '%s\\n' "$@" >> "${capture}"
printf '%s\\n' "$*" >> "${calls}"
if [ "$1" = run ]; then
  while [ "$#" -gt 0 ]; do
    if [ "$1" = --cidfile ]; then printf fake-id > "$2"; fi
    shift
  done
  printf 'started\\n' >> "${calls}"
  if [ -n "\${RUN_STATUS:-}" ]; then exit "\${RUN_STATUS}"; fi
  exec sleep "\${RUN_SECONDS:-0}"
fi
`,
    { mode: 0o755 },
  );
  writeFileSync(join(bin, "refuse-admission"), "#!/bin/sh\nexit 75\n", { mode: 0o755 });
  const read = (path: string) =>
    existsSync(path) ? readFileSync(path, "utf8").trim().split("\n") : [];
  return {
    args: () => read(capture),
    calls: () => read(calls),
    env: {
      ...process.env,
      CHECK_ADMISSION: "true",
      ...env,
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      TMPDIR: temp,
    },
    temp,
  };
}

/** Start one image container through the stock helper against a Docker stand-in. */
function runStock(env: NodeJS.ProcessEnv) {
  const docker = standIn(env);
  const result = spawnSync("bash", ["--norc", "-c", SCRIPT, "stock", stock, docker.temp], {
    encoding: "utf8",
    env: docker.env,
  });
  return { args: docker.args(), result };
}

/**
 * Start a long container run in a process group of its own, which stands in for the terminal's
 * foreground group, optionally signal it once the container starts, and resolve once every
 * process holding its stderr has ended.
 */
async function runLongStock(env: NodeJS.ProcessEnv, signal?: NodeJS.Signals, group = false) {
  const docker = standIn({ RUN_SECONDS: "30", ...env });
  const child = spawn("bash", ["--norc", "-c", SCRIPT, "stock", stock, docker.temp], {
    detached: true,
    env: docker.env,
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  const closed = new Promise<number | null>((resolve) => {
    child.on("close", resolve);
  });
  try {
    if (signal !== undefined) {
      await vi.waitFor(() => expect(docker.calls()).toContain("started"), {
        timeout: 5_000,
        interval: 20,
      });
      if (group) {
        process.kill(-child.pid!, signal);
      } else {
        child.kill(signal);
      }
    }
    const status = await closed;
    return { calls: docker.calls(), status, stderr, temp: readdirSync(docker.temp) };
  } finally {
    try {
      process.kill(-child.pid!, "SIGKILL");
    } catch {
      // The group has already exited.
    }
  }
}

it.each([undefined, "0.5", "3.25", "4", "4.0"])("starts the container with %s CPUs", (cpus) => {
  const { args, result } = runStock(cpus === undefined ? {} : { CHECK_CPUS: cpus });
  expect(result.status).toBe(0);
  expect(args[args.indexOf("--cpus") + 1]).toBe(cpus ?? "4");
});

it.each(["0", "0.0", "-1", "4.5", "5", ".5", "4.", "two"])(
  "refuses %s CPUs before Docker starts",
  (cpus) => {
    const { args, result } = runStock({ CHECK_CPUS: cpus });
    expect(result.status).toBe(2);
    expect(result.stderr).toBe("CHECK_CPUS must be a decimal greater than zero and at most 4.\n");
    expect(args.filter((arg) => arg === "run")).toEqual([]);
  },
);

it("ends the E2E launcher with admission status 75 before Docker starts", () => {
  const docker = standIn({ CHECK_ADMISSION: "refuse-admission" });
  const launcher = fileURLToPath(new URL("../tests/container/e2e", import.meta.url));
  const result = spawnSync("bash", ["--norc", launcher], { encoding: "utf8", env: docker.env });
  expect(result.status).toBe(75);
  expect(docker.args()).toEqual([]);
  expect(readdirSync(docker.temp)).toEqual([]);
});

it.each(["0", "0.0", "-1", ".5", "1.", "1e3", " 1", "ten"])(
  "refuses a time limit of %j seconds before Docker starts",
  (seconds) => {
    const { args, result } = runStock({ CHECK_TIMEOUT_SECONDS: seconds });
    expect(result.status).toBe(2);
    expect(result.stderr).toBe("CHECK_TIMEOUT_SECONDS must be a positive number of seconds.\n");
    expect(args.filter((arg) => arg === "run")).toEqual([]);
  },
);

it("fails a container that outlives the time limit with status 124 and removes it", async () => {
  const started = Date.now();
  const { calls, status, stderr, temp } = await runLongStock({ CHECK_TIMEOUT_SECONDS: "0.5" });
  expect([status, stderr, temp]).toEqual([124, "", []]);
  expect(calls.at(-1)).toBe("rm --force -- fake-id");
  expect(Date.now() - started).toBeLessThan(10_000);
}, 15_000);

it.each([
  ["SIGINT", true, 130],
  ["SIGINT", false, 130],
  ["SIGTERM", false, 143],
  ["SIGHUP", false, 129],
] as const)(
  "exits on %s (to the process group: %s) with status %i and removes the container",
  async (signal, group, expected) => {
    const { calls, status, stderr, temp } = await runLongStock({}, signal, group);
    expect([status, stderr, temp]).toEqual([expected, "", []]);
    expect(calls.at(-1)).toBe("rm --force -- fake-id");
  },
  15_000,
);

it.each(["stock_jobs=", "stock_jobs+="])(
  "leaves no process when a signal arrives before %s records a job",
  (assignment) => {
    const docker = standIn({ RUN_SECONDS: "30" });
    // The DEBUG trap runs before each command, also in functions with `set -T`. The pause lets the
    // job start, since one that has not started fails once its scratch directory is gone. Bash would
    // defer a signal sent here until after the assignment, so exit as the signal's trap does.
    const trap = `set -T; trap '[[ $BASH_COMMAND != ${assignment}*\\$!* ]] || { sleep 0.5; exit 129; }' DEBUG`;
    const result = spawnSync(
      "bash",
      ["--norc", "-c", `${trap}; ${SCRIPT}`, "stock", stock, docker.temp],
      { encoding: "utf8", env: docker.env, timeout: 5_000 },
    );
    // A process left behind holds the output pipes open until the time limit.
    expect([result.error, result.status, result.stderr]).toEqual([undefined, 129, ""]);
    expect(readdirSync(docker.temp)).toEqual([]);
  },
  15_000,
);

it("returns a fast container's own status on every one of 300 runs, 24 at a time", () => {
  const docker = standIn({ CHECK_TIMEOUT_SECONDS: "2", RUN_STATUS: "7" });
  // Each run prints its status. A run that lost its client's status would wait for the time limit
  // and print 124.
  const one = `bash --norc -c '${SCRIPT}' stock "${stock}" "${docker.temp}"; echo $?`;
  const result = spawnSync(
    "bash",
    ["--norc", "-c", `seq 300 | xargs -P 24 -I{} sh -c '${one.replaceAll("'", "'\\''")}'`],
    {
      encoding: "utf8",
      env: docker.env,
    },
  );
  expect(result.stderr).toBe("");
  expect([...new Set(result.stdout.trim().split("\n"))]).toEqual(["7"]);
  expect(readdirSync(docker.temp)).toEqual([]);
}, 30_000);
