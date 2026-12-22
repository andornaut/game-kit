// Host orchestration for working-tree verification and committed release proof.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  CHECK_EVIDENCE,
  isWorkingTreePart,
  NPM_CACHE_MISS,
  refuseWorkerOverrides,
  type WorkingTreePart,
} from "./container-check.ts";
import { pinReleaseSource, type ReleaseSource, requireReleaseCheckout } from "./release-source.ts";
import {
  CONTAINER_UID,
  containerLimits,
  type ContainerRun,
  deferSignals,
  errorMessage,
  git,
  main,
  nodeImage,
  NPM_CACHE_MOUNT,
  npmCacheVolume,
  readOnlyMount,
  runContainer,
  ScriptError,
} from "./runtime.ts";
import { isStockExcluded, sourceFingerprint } from "./source-fingerprint.ts";

// A working-tree check runs every part, or only the part named. vitestArgs go to the test part.
type CheckMode =
  | { mode: "working-tree"; part?: WorkingTreePart; vitestArgs?: readonly string[] }
  | { mode: "release"; releaseDirectory: string | undefined };

function allowContainerReads(directory: string): void {
  chmodSync(directory, (statSync(directory).mode & 0o777) | 0o555);
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      allowContainerReads(path);
    } else if (entry.isFile()) {
      chmodSync(path, (statSync(path).mode & 0o777) | 0o444);
    }
  }
}

function checkFingerprint(
  root: string,
  mode: CheckMode["mode"],
  before: string,
  failure: unknown,
): void {
  const also = failure === undefined ? "" : `\nThe gate also failed: ${errorMessage(failure)}`;
  let after;
  try {
    after = sourceFingerprint([root], mode);
  } catch (error) {
    throw new ScriptError(
      `Cannot verify source fingerprints: ${errorMessage(error)}${also}\nDiscard the gate result.`,
    );
  }
  if (after !== before) {
    throw new ScriptError(`Source changed during verification.${also}\nDiscard the gate result.`);
  }
}

export function checkLocal(env: NodeJS.ProcessEnv, checkout: string, options: CheckMode): void {
  // Refuse a bad limit before pinning source.
  containerLimits(env);
  // An interrupt then fails the running container, so the scratch cleanup still runs.
  deferSignals(() => verify(env, checkout, options));
}

/** The allowlisted working-tree source copy under `scratch`, as the stock e2e wrapper makes it. */
function copyWorkingTree(env: NodeJS.ProcessEnv, root: string, scratch: string): string {
  return execFileSync(
    "bash",
    [
      "--norc",
      "-euc",
      [
        'source "$1/tests/container/stock"',
        'stock_begin "$1"',
        "stock_copy_source",
        "trap - EXIT",
        'printf "%s" "$stock_source"',
      ].join("\n"),
      "check-source",
      root,
    ],
    { encoding: "utf8", env: { ...env, BASH_ENV: "/dev/null", TMPDIR: scratch } },
  );
}

interface CheckContainers {
  /** Run one check container with the shared user, scratch and time limit. */
  launch(args: string[], network: "none" | "bridge", run?: ContainerRun): void;
  /** Run a `tests/container/node` task on the source in the Node image. */
  node(task: string[], network: "none" | "bridge", copyOut?: ContainerRun["copyOut"]): void;
}

/** The container launchers for one check of `source`, or of the pinned `release` archive. */
function checkContainers(
  env: NodeJS.ProcessEnv,
  source: string,
  release: ReleaseSource | undefined,
  cache: string | undefined,
): CheckContainers {
  const id = `${CONTAINER_UID}:${CONTAINER_UID}`;
  const workOptions = `rw,exec,nosuid,size=${env.CHECK_WORK_SIZE || "2g"},mode=1777`;
  const work = ["--tmpfs", `/work:${workOptions},uid=${CONTAINER_UID},gid=${CONTAINER_UID}`];
  const archive = "tar -xf - -C /work";
  const common = [
    "--user",
    id,
    "--env",
    "HOME=/tmp",
    "--env",
    "TMPDIR=/scratch",
    "--workdir",
    "/work",
    "--tmpfs",
    `/scratch:rw,exec,nosuid,size=${env.CHECK_SCRATCH_SIZE || "1g"},mode=1777`,
  ];
  function launch(args: string[], network: "none" | "bridge", run: ContainerRun = {}): void {
    runContainer(
      env,
      {
        ...run,
        timeout: env.CHECK_TIMEOUT_SECONDS || "900",
      },
      [
        ...common,
        ...["--network", network],
        ...(run.copyOut === undefined
          ? ["--tmpfs", `/tmp:rw,exec,nosuid,size=${env.CHECK_TMP_SIZE || "1g"},mode=1777`]
          : ["--mount", "type=volume,target=/tmp"]),
        ...args,
      ],
    );
  }
  function node(
    task: string[],
    network: "none" | "bridge",
    copyOut?: ContainerRun["copyOut"],
  ): void {
    const stage = release === undefined ? "cp -R -P /source/. /work/" : archive;
    launch(
      [
        ...(release === undefined ? readOnlyMount(source, "/source") : []),
        ...work,
        ...(cache === undefined
          ? []
          : [
              "--mount",
              `type=volume,source=${cache},target=${NPM_CACHE_MOUNT}`,
              "--env",
              `npm_config_cache=${NPM_CACHE_MOUNT}`,
            ]),
        "--entrypoint",
        "/bin/sh",
        release?.image ?? (env.NODE_IMAGE || nodeImage(source)),
        "-ec",
        `${stage}\nexec sh tests/container/node "$@"`,
        "check-node",
        ...task,
      ],
      network,
      {
        ...(release === undefined ? {} : { input: release.archive }),
        ...(copyOut === undefined ? {} : { copyOut }),
      },
    );
  }
  return { launch, node };
}

/** Lint the container shell scripts of the read-only `source` copy with ShellCheck. */
function lintShell(
  env: NodeJS.ProcessEnv,
  source: string,
  launch: CheckContainers["launch"],
): void {
  const shellcheck =
    env.SHELLCHECK_IMAGE ||
    "koalaman/shellcheck:v0.12.0@sha256:58f379f5dc85dd049c9795f66706745f7cf9c8638f5149f4a5b87c0d42de4149";
  launch(
    [
      ...readOnlyMount(source, "/work"),
      ...["--entrypoint", "/bin/shellcheck", shellcheck],
      ...[
        "-x",
        "-P",
        "SCRIPTDIR",
        "tests/container/admit",
        "tests/container/stock",
        "tests/container/check-stock",
        "tests/container/node",
        "tests/container/e2e",
      ],
    ],
    "none",
  );
}

function verify(env: NodeJS.ProcessEnv, checkout: string, options: CheckMode): void {
  const root = realpathSync(checkout);
  const cache = options.mode === "release" ? npmCacheVolume(env) : undefined;
  const before = sourceFingerprint([root], options.mode);
  const scratch = mkdtempSync(join(tmpdir(), "game-kit-check-"));
  const evidence = join(scratch, "offline-install");
  const publication = join(scratch, "publication");
  try {
    const revision = options.mode === "release" ? git(root, "rev-parse", "HEAD") : undefined;
    if (revision !== undefined) {
      requireReleaseCheckout(root, revision);
    }
    const release =
      revision === undefined ? undefined : pinReleaseSource(root, revision, isStockExcluded);
    let source: string;
    if (release === undefined) {
      // Keep using the same allowlisted source copy as the stock e2e wrapper.
      source = copyWorkingTree(env, root, scratch);
    } else {
      source = join(scratch, "source");
      mkdirSync(source);
      // The stock ShellCheck image only contains its binary. Give it the same pinned bytes.
      execFileSync("tar", ["-xf", "-", "-C", source], { input: release.archive });
      allowContainerReads(source);
      mkdirSync(evidence);
      const archiveHash = createHash("sha256").update(release.archive).digest("hex");
      console.log(`Pinned release source ${release.revision}, archive SHA-256 ${archiveHash}`);
    }
    checkFingerprint(root, options.mode, before, undefined);
    const { launch, node } = checkContainers(env, source, release, cache);
    const part = options.mode === "working-tree" ? options.part : undefined;
    let failure: unknown;
    try {
      if (part === undefined || part === "lint") {
        lintShell(env, source, launch);
      }
      if (release === undefined) {
        const vitestArgs = options.mode === "working-tree" ? (options.vitestArgs ?? []) : [];
        node(["working-tree", ...(part === undefined ? [] : [part, ...vitestArgs])], "bridge");
      } else {
        console.log("Checking types, lint and tests offline in a fresh container.");
        try {
          node(["release"], "none", { from: CHECK_EVIDENCE, to: evidence });
        } catch (error) {
          const marker = join(evidence, NPM_CACHE_MISS);
          if (!existsSync(marker)) {
            throw error;
          }
          rmSync(marker);
          console.log("The npm cache is incomplete; populating it in a container.");
          node(["fill-cache"], "bridge");
          node(["release"], "none");
        }
        console.log("Packing and checking the tarball offline in a fresh container.");
        const exportArtifact = options.mode === "release" && options.releaseDirectory !== undefined;
        if (exportArtifact) {
          mkdirSync(publication);
        }
        node(
          ["artifact", release.revision, release.dateEpoch],
          "none",
          exportArtifact ? { from: join(CHECK_EVIDENCE, "release"), to: publication } : undefined,
        );
      }
    } catch (error) {
      failure = error;
    }
    checkFingerprint(root, options.mode, before, failure);
    console.log(`Source fingerprints matched: ${before}`);
    if (failure !== undefined) {
      throw failure;
    }
    if (options.mode === "release" && options.releaseDirectory !== undefined) {
      const destination = resolve(options.releaseDirectory);
      mkdirSync(destination, { recursive: true });
      for (const file of readdirSync(publication)) {
        copyFileSync(join(publication, file), join(destination, file));
      }
      console.log(`Checked release artifacts: ${destination}`);
    }
  } finally {
    rmSync(scratch, { force: true, recursive: true });
  }
}

const USAGE = "Usage: check-stock [lint|test [vitest arguments]|build]";

main(import.meta.url, USAGE, (args) => {
  const [part, ...rest] = args;
  if ((part !== undefined && !isWorkingTreePart(part)) || (rest.length !== 0 && part !== "test")) {
    throw new ScriptError(USAGE, 2);
  }
  // Refused here too, before any container starts.
  refuseWorkerOverrides(rest);
  checkLocal(process.env, resolve(dirname(fileURLToPath(import.meta.url)), ".."), {
    mode: "working-tree",
    ...(part === undefined ? {} : { part, vitestArgs: rest }),
  });
});
