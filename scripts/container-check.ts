// Project checks run directly inside the isolated source snapshot, without nested containers.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";

import { packageSnapshot, sourceCommit } from "./package-source.ts";
import { main, ScriptError } from "./runtime.ts";

export const NPM_CACHE_MISS = "NPM_CACHE_MISS";
export const CHECK_EVIDENCE = "/tmp/check-evidence";
const INSTALL = ["ci", "--ignore-scripts", "--no-audit", "--no-fund"];
const USAGE =
  "Usage: container-check.ts working-tree [lint|test [vitest arguments]|build] | release | " +
  "artifact <commit> <epoch> | fill-cache | install-offline <directory> | " +
  "lint | test [vitest arguments] | build";

// The parts of a working-tree check, in the order a full check runs them.
const WORKING_TREE_PARTS = ["lint", "test", "build"] as const;
export type WorkingTreePart = (typeof WORKING_TREE_PARTS)[number];

export function isWorkingTreePart(value: string): value is WorkingTreePart {
  return (WORKING_TREE_PARTS as readonly string[]).includes(value);
}

/** Refuse Vitest arguments that override the worker limit, which vitest.config.ts sets. */
export function refuseWorkerOverrides(vitestArgs: readonly string[]): void {
  if (vitestArgs.some((arg) => /^--(?:max|min)Workers(?:=|$)/.test(arg))) {
    throw new ScriptError("Test worker limits are set in vitest.config.ts.", 2);
  }
}

export function isNpmCacheMiss(diagnostic: string): boolean {
  const codes = [...diagnostic.matchAll(/^npm (?:ERR!|error) code ([A-Z0-9]+)\s*$/gm)];
  if (codes.length > 0) {
    return codes.every((match) => match[1] === "ENOTCACHED");
  }
  return diagnostic.split(/\r?\n/).some((line) => {
    const message = /^npm (?:ERR!|error) request to .+ failed: (.+)$/.exec(line)?.[1];
    return (
      message !== undefined &&
      /^cache mode is ['"]only-if-cached['"] but no cached response is available\.?$/.test(message)
    );
  });
}

function installOffline(env: NodeJS.ProcessEnv, evidence: string): void {
  const result = spawnSync("npm", [...INSTALL, "--offline"], {
    encoding: "utf8",
    env,
  });
  if (result.error) {
    throw result.error;
  }
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  if (result.status !== 0) {
    const diagnostic = `${result.stderr}\n${result.stdout}`;
    writeFileSync(join(evidence, "npm-ci-offline.log"), diagnostic);
    if (isNpmCacheMiss(diagnostic)) {
      writeFileSync(join(evidence, NPM_CACHE_MISS), "");
    }
    throw new ScriptError("Offline npm ci failed.", result.status ?? 1);
  }
}

export function containerCheck(env: NodeJS.ProcessEnv, args: string[]): void {
  const [task, ...focused] = args;
  if (task === "install-offline" && focused.length === 1) {
    installOffline(env, focused[0]!);
    return;
  }
  const tools = {
    ...env,
    PATH: `${resolve("node_modules/.bin")}${delimiter}${env.PATH ?? ""}`,
    npm_config_cache: env.npm_config_cache ?? "/scratch/npm-cache",
  };
  const run = (command: string, parameters: string[], env = tools) => {
    const result = spawnSync(command, parameters, { env, stdio: "inherit" });
    if (result.error) {
      throw result.error;
    }
    if (result.status !== 0) {
      throw new ScriptError(`${command} failed.`, result.status ?? 1);
    }
  };
  const test = (paths: string[] = []) => {
    refuseWorkerOverrides(paths);
    run(process.execPath, ["node_modules/vitest/vitest.mjs", "run", ...paths]);
  };
  // ShellCheck is not among these: the host runner starts it in its own image.
  const lint = () => {
    for (const script of ["lint:types", "lint:node", "lint:markdown"]) {
      run("npm", ["run", script]);
    }
  };
  // The unstamped distribution compile; its output stays in the container.
  const build = () => {
    run(process.execPath, ["scripts/release-build.ts", "/scratch/unstamped-distribution"]);
  };
  switch (task) {
    case "test":
      test(focused);
      return;
    case "lint":
      if (focused.length !== 0) {
        break;
      }
      lint();
      return;
    case "build":
      if (focused.length !== 0) {
        break;
      }
      build();
      return;
    case "working-tree": {
      // Installs dependencies, then runs every part or the one part named. Only the test part
      // takes arguments, which go to Vitest.
      const [part, ...rest] = focused;
      if (
        (part !== undefined && !isWorkingTreePart(part)) ||
        (rest.length !== 0 && part !== "test")
      ) {
        break;
      }
      refuseWorkerOverrides(rest);
      const parts = { build, lint, test: () => test(rest) } satisfies Record<
        WorkingTreePart,
        () => void
      >;
      run("npm", [...INSTALL, "--maxsockets=1"]);
      for (const name of part === undefined ? WORKING_TREE_PARTS : [part]) {
        parts[name]();
      }
      return;
    }
    case "fill-cache":
      if (focused.length !== 0) {
        break;
      }
      run("npm", [...INSTALL, "--maxsockets=1"]);
      return;
    case "release": {
      if (focused.length !== 0) {
        break;
      }
      mkdirSync(CHECK_EVIDENCE);
      installOffline(tools, CHECK_EVIDENCE);
      lint();
      test();
      return;
    }
    case "artifact": {
      if (focused.length !== 2) {
        break;
      }
      const releaseEnv = {
        ...tools,
        GAME_KIT_ARTIFACT_EVIDENCE: CHECK_EVIDENCE,
        SOURCE_COMMIT: focused[0],
        SOURCE_DATE_EPOCH: focused[1],
      };
      sourceCommit(releaseEnv);
      mkdirSync(CHECK_EVIDENCE);
      installOffline(tools, CHECK_EVIDENCE);
      const artifact = packageSnapshot(releaseEnv, process.cwd(), join(CHECK_EVIDENCE, "release"));
      run(process.execPath, ["scripts/release-artifact.ts", artifact], releaseEnv);
      return;
    }
  }
  throw new ScriptError(USAGE, 2);
}

main(import.meta.url, USAGE, (args) => containerCheck(process.env, args));
