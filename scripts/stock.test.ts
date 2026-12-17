import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

const stock = fileURLToPath(new URL("../tests/container/stock", import.meta.url));

/** Start one image container through the stock helper against a Docker stand-in. */
function runStock(env: NodeJS.ProcessEnv) {
  const root = mkdtempSync(join(tmpdir(), "kit-stock-"));
  const bin = join(root, "bin");
  mkdirSync(bin);
  const capture = join(root, "docker-args");
  writeFileSync(join(bin, "docker"), `#!/bin/sh\nprintf '%s\\n' "$@" >> "${capture}"\n`, {
    mode: 0o755,
  });
  const script = 'source "$1"; stock_begin "$2"; stock_run_image image -- true';
  const result = spawnSync("bash", ["--norc", "-c", script, "stock", stock, root], {
    encoding: "utf8",
    env: { ...process.env, ...env, PATH: `${bin}${delimiter}${process.env.PATH}`, TMPDIR: root },
  });
  const args = existsSync(capture) ? readFileSync(capture, "utf8").trim().split("\n") : [];
  return { args, result };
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
