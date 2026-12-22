// Prove one tarball against immutable offline consumer snapshots; preserve evidence.
// GAME_KIT_ARCHIE_CACHE and GAME_KIT_CHIBI_CACHE name each game's populated offline npm cache.
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { committedVersion } from "./release-source.ts";
import {
  containerOptions,
  errorMessage,
  git,
  main,
  nodeImage,
  readOnlyMount,
  runContainer,
  ScriptError,
} from "./runtime.ts";
import { sourceFingerprint } from "./source-fingerprint.ts";

const SCRATCH = "/tmp/scratch";
const OWNER = /^[a-z0-9][a-z0-9-]{0,79}$/;
const OPERATION = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const USAGE =
  "Usage: check-release-consumers.ts <artifact.tgz> <sha256> <source-commit> " +
  "<Archie repository> <Archie revision> <Chibi repository> <Chibi revision>\n" +
  "or: check-release-consumers.ts --game <archie|chibi> <artifact.tgz> <sha256> " +
  "<source-commit> <repository> <revision>\n" +
  "GAME_KIT_ARCHIE_CACHE and GAME_KIT_CHIBI_CACHE must name each selected game's populated npm cache.\n" +
  "Set GAME_KIT_PROOF_OPERATION to an existing work or release operation ID, " +
  "GAME_KIT_PROOF_OWNER to its owner, and GAME_KIT_PROOF_DIRECTORY to an existing absolute directory.";

const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const commit = (root: string, revision: string) =>
  git(root, "rev-parse", "--verify", `${revision}^{commit}`);

/** The validated arguments and environment of one proof, with every path and revision resolved. */
function proofRequest(env: NodeJS.ProcessEnv, kit: string, args: string[]) {
  const single = args[0] === "--game";
  if (args.length !== 7 || (args[0]!.startsWith("--") && !single)) {
    throw new ScriptError(USAGE, 2);
  }
  const game = args[1];
  if (single && game !== "archie" && game !== "chibi") {
    throw new ScriptError(`Unsupported game selection: ${game}\n${USAGE}`, 2);
  }
  const selected = single
    ? [{ game: game!, repository: args[5]!, revision: args[6]! }]
    : [
        { game: "archie", repository: args[3]!, revision: args[4]! },
        { game: "chibi", repository: args[5]!, revision: args[6]! },
      ];
  const caches = selected.map(({ game }) => {
    const name = `GAME_KIT_${game.toUpperCase()}_CACHE`;
    const cache = env[name];
    if (!cache) {
      throw new ScriptError(`${name} must name the game's populated npm cache.\n${USAGE}`, 2);
    }
    return cache;
  });
  const {
    GAME_KIT_PROOF_DIRECTORY: directory,
    GAME_KIT_PROOF_OPERATION: operation,
    GAME_KIT_PROOF_OWNER: owner,
  } = env;
  if (!operation || !OPERATION.test(operation)) {
    throw new ScriptError(
      `GAME_KIT_PROOF_OPERATION must be 1 to 128 letters, digits, ".", "_" or "-", ` +
        `starting with a letter or digit.\n${USAGE}`,
      2,
    );
  }
  if (!owner || !OWNER.test(owner)) {
    throw new ScriptError(
      `GAME_KIT_PROOF_OWNER must be 1 to 80 lowercase letters, digits or "-", ` +
        `starting with a letter or digit.\n${USAGE}`,
      2,
    );
  }
  if (!directory || !isAbsolute(directory)) {
    throw new ScriptError(`GAME_KIT_PROOF_DIRECTORY must be an absolute path.\n${USAGE}`, 2);
  }
  const [artifactPath, hash, source] = args.slice(single ? 2 : 0, single ? 5 : 3) as [
    string,
    string,
    string,
  ];
  if (!/^[0-9a-f]{64}$/.test(hash)) {
    throw new ScriptError("Expected SHA256 must be 64 lowercase hex digits.", 2);
  }
  const artifact = realpathSync(artifactPath);
  const sourceRevision = commit(kit, source);
  const version = committedVersion(kit, sourceRevision);
  const consumers = selected.map((entry, index) => {
    const repository = realpathSync(entry.repository);
    return {
      game: entry.game,
      repository,
      revision: commit(repository, entry.revision),
      cache: realpathSync(caches[index]!),
      git: git(repository, "rev-parse", "--path-format=absolute", "--git-common-dir"),
    };
  });
  if (sha256(artifact) !== hash) {
    throw new ScriptError("Artifact SHA256 mismatch.");
  }
  return {
    artifact,
    consumers,
    directory,
    game,
    hash,
    operation,
    owner,
    single,
    sourceRevision,
    version,
  };
}

/** Read each game result the container wrote into `incoming`; a missing or malformed one stays. */
function recordResults(incoming: string, games: { game: string; result: string }[]): void {
  for (const game of games) {
    const path = join(incoming, `${game.game}.RESULT`);
    const file = lstatSync(path, { throwIfNoEntry: false });
    if (file?.isFile() && file.size === 5) {
      const result = readFileSync(path, "utf8").trim();
      if (result === "PASS" || result === "FAIL") {
        game.result = result;
      }
    }
  }
}

export function checkReleaseConsumers(env: NodeJS.ProcessEnv, kit: string, args: string[]): void {
  const {
    artifact,
    consumers,
    directory,
    game,
    hash,
    operation,
    owner,
    single,
    sourceRevision,
    version,
  } = proofRequest(env, kit, args);
  const scope = single ? "incomplete-release-proof" : "archie-chibi-proof";
  const roots = [kit, ...consumers.map(({ repository }) => repository)];
  const before = sourceFingerprint(roots);
  const harness = git(kit, "rev-parse", "HEAD");
  const output = mkdtempSync(join(realpathSync(directory), `${operation}.consumers.`));
  const receipt = join(output, "receipt.json");
  const incoming = join(output, "incoming");
  const games = consumers.map(({ game, revision }) => ({ game, revision, result: "UNKNOWN" }));
  const proof = {
    operation,
    owner,
    receipt,
    scope,
    games,
    harness,
    sourceRevision,
    version,
    artifactSha256: hash,
    sourceBefore: before,
    sourceAfter: null as string | null,
    status: "RUNNING",
    failure: null as string | null,
    rawPayloadExpires: "container exit",
    receiptExpires: "after the last consumer records the outcome",
  };
  const writeReceipt = () => writeFileSync(receipt, `${JSON.stringify(proof, null, 2)}\n`);
  writeReceipt();
  console.log(`Release consumer receipt: ${receipt}`);
  let failure: unknown;
  try {
    mkdirSync(incoming);
    runContainer(env, { copyOut: { from: `${SCRATCH}/result`, to: incoming } }, [
      ...containerOptions(
        kit,
        ...consumers.flatMap(({ cache, repository }) => [repository, cache]),
      ),
      ...["--network", "none"],
      ...readOnlyMount(kit, "/harness"),
      ...readOnlyMount(artifact, "/assets/release.tgz"),
      ...consumers.flatMap(({ cache, game, git: repository }) => [
        ...readOnlyMount(repository, `/repos/${game}.git`),
        ...readOnlyMount(cache, `/caches/${game}`),
      ]),
      ...["-e", `npm_config_logs_dir=${SCRATCH}/npm-logs`],
      ...["-e", `npm_config_userconfig=${SCRATCH}/npm-user-config`],
      ...["-e", `npm_config_globalconfig=${SCRATCH}/npm-global-config`],
      ...[nodeImage(kit), "timeout", "600s", "node", "/harness/scripts/release-consumer-job.ts"],
      ...(single
        ? ["--game", game!, hash, sourceRevision, version, consumers[0]!.revision]
        : [hash, sourceRevision, version, ...consumers.map(({ revision }) => revision)]),
    ]);
  } catch (error) {
    failure = error;
  } finally {
    try {
      recordResults(incoming, games);
    } catch (error) {
      failure ??= error;
    } finally {
      rmSync(incoming, { recursive: true, force: true });
    }
  }
  if (games.some(({ result }) => result !== "PASS")) {
    failure ??= new ScriptError("One or more selected consumer results did not pass.");
  }
  try {
    proof.sourceAfter = sourceFingerprint(roots);
    if (before !== proof.sourceAfter || sha256(artifact) !== hash) {
      throw new ScriptError("Source or artifact changed during proof.");
    }
    proof.status = failure === undefined ? (single ? "PARTIAL PASS" : "PASS") : "FAIL";
  } catch (error) {
    proof.status = "INVALID";
    failure = error;
  }
  proof.failure = failure === undefined ? null : errorMessage(failure);
  writeReceipt();
  if (failure !== undefined) {
    throw failure;
  }
}

main(import.meta.url, USAGE, (args) =>
  checkReleaseConsumers(process.env, resolve(dirname(fileURLToPath(import.meta.url)), ".."), args),
);
