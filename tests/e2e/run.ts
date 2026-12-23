// The browser install and update check (docs/guides/development.md#standalone-verification). It
// builds the fixture game's deployments with the kit's precachePlugin and serves them with
// Cloudflare's HTTP/3 headers. The default mode checks modal touch and the status canvas, then
// seeds the per-file build an earlier version stored, launches it offline and updates it to a
// grouped build, with every page and service worker throttled to a slow mobile link and every
// page to a 4x slower CPU over CDP. --grouped drives grouped installs and updates (grouped.ts),
// and --long a grouped first install that takes over five minutes. Runs only inside the
// Playwright container that `npm run test:e2e` starts.
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { chromium, type Page } from "playwright-core";

import {
  ACTIVE_RECORD_PATH,
  BUILD_HASH_HEADER,
  BUILD_POINTER_URL,
  buildCacheName,
  buildGroupUrl,
  buildManifestUrl,
  recordsCacheName,
  STAGED_RECORD_PATH,
} from "../../src/web/pwa/buildContract.ts";
import { installedManifest, installedPointer } from "../../src/web/pwa/buildRecords.ts";
import { buildDeployment, type Deployment, type FixtureSize } from "./build.ts";
import { type BrowserNetwork, connectBrowserNetwork, type NetworkConditions } from "./cdp.ts";
import type { E2eState } from "./fixture/play/main.ts";
import { POLICY, SAVE_MS } from "./fixture/policy.ts";
import { checkModalTouch } from "./modal-touch.ts";
import { type RequestRecord, startServer } from "./server.ts";

function readMode() {
  try {
    const { values } = parseArgs({
      options: {
        grouped: { type: "boolean" },
        long: { type: "boolean" },
        "modal-touch": { type: "boolean" },
      },
    });
    if (values["modal-touch"] && (values.long || values.grouped)) {
      throw new Error("--modal-touch is a standalone mode.");
    }
    if (values.long && values.grouped) {
      throw new Error("--long is a standalone mode.");
    }
    return values;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return process.exit(2);
  }
}

const mode = readMode();
const LONG = mode.long === true;
const GROUPED = mode.grouped === true;
const SIZE: FixtureSize = { fileBytes: 16_000, files: 80 };
// About 1.6 Mbit/s with 300 ms latency: a slow mobile link.
const THROTTLE: NetworkConditions = {
  downloadThroughput: 200_000,
  latency: 300,
  offline: false,
  uploadThroughput: 100_000,
};
// A slow mobile CPU, as a multiple of the container's.
const CPU_SLOWDOWN = 4;
const CDP_PORT = 9333;
// The fixture page's createLaunch soundFormat.
const SOUND_FORMAT = "ogg";
// The version of the partial per-file staging the seeded device holds.
const PARTIAL_VERSION = "0123456789abcdef";

if (!existsSync("/.dockerenv")) {
  console.error("Run this through `npm run test:e2e`, which starts the Playwright container.");
  process.exit(2);
}

interface Result {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}
const results: Result[] = [];
const check = (name: string, ok: boolean, detail = "") => {
  results.push({ detail, name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  return ok;
};
class Abort extends Error {}
const ensure = (name: string, ok: boolean, detail = "") => {
  if (!check(name, ok, detail)) {
    throw new Abort(name);
  }
};

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const sleep = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

// Evaluates in the page, retrying while a navigation replaces its document.
async function evaluate<T, A>(page: Page, fn: (arg: A) => T | Promise<T>, arg: A): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      // Each attempt waits for the one before it.
      // eslint-disable-next-line no-await-in-loop
      return await page.evaluate(fn as (value: unknown) => T | Promise<T>, arg as unknown);
    } catch (error) {
      if (attempt >= 40) {
        throw error;
      }
      // eslint-disable-next-line no-await-in-loop
      await sleep(250);
    }
  }
}

const state = (page: Page) =>
  evaluate(page, () => (window.e2e === undefined ? undefined : { ...window.e2e }), undefined);

async function waitFor(
  page: Page,
  label: string,
  timeoutMs: number,
  predicate: (value: E2eState) => boolean,
): Promise<E2eState> {
  const deadline = Date.now() + timeoutMs;
  let last: E2eState | undefined;
  while (Date.now() < deadline) {
    // Polls in turn.
    // eslint-disable-next-line no-await-in-loop
    last = await state(page).catch(() => undefined);
    if (last !== undefined && predicate(last)) {
      return last;
    }
    // eslint-disable-next-line no-await-in-loop
    await sleep(200);
  }
  throw new Abort(
    `Timed out after ${seconds(timeoutMs)} waiting for ${label}: ${JSON.stringify(last)}`,
  );
}

const records = (page: Page) =>
  evaluate(
    page,
    async ({ active, name, staged }) => {
      const cache = await caches.open(name);
      const read = async (path: string) =>
        ((await (await cache.match(path))?.json()) as { version?: string } | undefined)?.version;
      return { active: await read(active), staged: await read(staged) };
    },
    { active: ACTIVE_RECORD_PATH, name: recordsCacheName(POLICY), staged: STAGED_RECORD_PATH },
  );

// Ticks advance while the fixture plays and stop while its prompt pauses it.
async function ticking(page: Page): Promise<boolean> {
  const before = (await state(page))?.ticks ?? 0;
  await sleep(1000);
  return ((await state(page))?.ticks ?? 0) > before;
}

// Stores a build as the per-file installer of an earlier version left it: each file of the
// device's sound format in the build's cache under its digest header, the manifest record and the
// active record, with the router registered. It adds the partial staging an interrupted update
// left behind: a manifest record and one stored file, with no staged record.
async function seedPerFileBuild(page: Page, deployment: Deployment, partialVersion: string) {
  const manifest = installedManifest(SOUND_FORMAT, deployment.manifest);
  await evaluate(
    page,
    async ({ active, files, hashHeader, partial, recordsName, stored }) => {
      const records = await caches.open(recordsName);
      const record = (value: unknown) =>
        new Response(JSON.stringify(value), {
          headers: { "content-type": "application/json; charset=utf-8" },
        });
      const cache = await caches.open(stored.cacheName);
      const staging = await caches.open(partial.cacheName);
      for (const [index, file] of files.entries()) {
        // Files are fetched in turn, as the seeding page has no lanes to model.
        // eslint-disable-next-line no-await-in-loop
        const response = await fetch(file.url, { cache: "no-store" });
        if (response.status !== 200) {
          throw new Error(`Seed file ${file.url}: ${response.status}`);
        }
        // eslint-disable-next-line no-await-in-loop
        const body = await response.arrayBuffer();
        const headers = new Headers({ [hashHeader]: file.sha256 });
        const contentType = response.headers.get("content-type");
        if (contentType !== null) {
          headers.set("content-type", contentType);
        }
        // eslint-disable-next-line no-await-in-loop
        await cache.put(file.url, new Response(body, { headers }));
        if (index === 0) {
          // eslint-disable-next-line no-await-in-loop
          await staging.put(file.url, new Response(body, { headers }));
        }
      }
      await records.put(stored.manifestUrl, record(stored.manifest));
      await records.put(partial.manifestUrl, record(partial.manifest));
      await records.put(active, record({ version: stored.manifest.version }));
      await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      await navigator.serviceWorker.ready;
    },
    {
      active: ACTIVE_RECORD_PATH,
      files: manifest.files,
      hashHeader: BUILD_HASH_HEADER,
      partial: {
        cacheName: buildCacheName(POLICY, partialVersion),
        manifest: { ...manifest, version: partialVersion },
        manifestUrl: buildManifestUrl(partialVersion),
      },
      recordsName: recordsCacheName(POLICY),
      stored: {
        cacheName: buildCacheName(POLICY, manifest.version),
        manifest,
        manifestUrl: buildManifestUrl(manifest.version),
      },
    },
  );
}

// Whether the build's cache or its manifest record is still stored.
const storedBuild = (page: Page, version: string) =>
  evaluate(
    page,
    async ({ cacheName, manifestUrl, recordsName }) => ({
      cache: await caches.has(cacheName),
      manifest: (await caches.match(manifestUrl, { cacheName: recordsName })) !== undefined,
    }),
    {
      cacheName: buildCacheName(POLICY, version),
      manifestUrl: buildManifestUrl(version),
      recordsName: recordsCacheName(POLICY),
    },
  );

// A device that an earlier version left with a stored per-file build launches it offline and
// updates it to a grouped build. Returns how many checks failed.
async function main(): Promise<number> {
  await checkModalTouch();
  if (mode["modal-touch"]) {
    return 0;
  }
  const started = Date.now();
  const outRoot = join(process.env.TMPDIR ?? "/scratch", "e2e");
  mkdirSync(outRoot, { recursive: true });
  const archiveOnly = (url: string) => /^\/(?:assets\/[fs]\/|data\/)/.test(url);
  const updateGroup = (_classification: unknown, url: string) =>
    url.startsWith("/assets/s/") ? "audio" : "game";
  // Every file of the stored build stays a loose output, so the seeding page can fetch each one.
  const stored = await buildDeployment(
    { groupedFirstInstall: { archiveOnly: () => false }, outRoot, size: SIZE, updateGroup },
    "a",
  );
  // The update serves its game files only inside groups, so a per-file request for one fails.
  const update = await buildDeployment(
    {
      groupedFirstInstall: { archiveOnly: (_classification, url) => archiveOnly(url) },
      outRoot,
      size: SIZE,
      updateGroup,
    },
    "b",
  );
  const buildMs = Date.now() - started;
  console.log(
    `Built 2 deployments of ${stored.manifest.files.length} files in ${seconds(buildMs)}`,
  );

  const server = await startServer();
  server.deploy(stored.directory);
  const since = (mark: number) => server.log.slice(mark);
  const paths = (log: readonly RequestRecord[]) =>
    [...new Set(log.map((r) => r.path))].join(", ") || "none";

  const profile = join(outRoot, "profile");
  const context = await chromium.launchPersistentContext(profile, {
    args: [`--remote-debugging-port=${CDP_PORT}`, "--disable-dev-shm-usage"],
    channel: "chromium",
    headless: true,
  });
  const page = context.pages()[0] ?? (await context.newPage());
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      console.log(`[page ${message.type()}] ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => console.log(`[page error] ${error.message}`));
  const url = `${server.origin}/play/`;
  let connected: BrowserNetwork | undefined;

  try {
    // A same-origin document that starts no launch. Seeding runs before the link is throttled.
    await page.goto(server.origin + BUILD_POINTER_URL);
    await seedPerFileBuild(page, stored, PARTIAL_VERSION);
    connected = await connectBrowserNetwork(
      { cpuSlowdown: CPU_SLOWDOWN, port: CDP_PORT },
      THROTTLE,
    );
    const network = connected;
    ensure(
      "the seeded device holds an active per-file build and a partial staging",
      (await records(page)).active === stored.manifest.version &&
        (await storedBuild(page, PARTIAL_VERSION)).cache,
    );

    // Offline launch from the stored per-file build.
    await network.setConditions({ ...THROTTLE, offline: true });
    server.refuse(true);
    const offlineMark = server.log.length;
    await page.goto(url);
    const offline = await waitFor(
      page,
      "offline play from the stored per-file build",
      60_000,
      (s) => s.phase === "playing" || s.failures.length > 0 || s.errors.length > 0,
    );
    ensure(
      "a stored per-file build plays offline",
      offline.phase === "playing" &&
        offline.variant === "a" &&
        offline.bootVariant === "a" &&
        offline.gameVariant === "a" &&
        offline.failures.length === 0 &&
        offline.errors.length === 0 &&
        since(offlineMark).length === 0 &&
        (await ticking(page)),
      `phase ${offline.phase}, boot index ${offline.bootVariant}, ${offline.bootFiles} boot ` +
        `files, failures [${offline.failures.join(", ")}], errors [${offline.errors.join(", ")}], ` +
        `${since(offlineMark).length} requests reached the server`,
    );
    const reclaimDeadline = Date.now() + 30_000;
    let partial = await storedBuild(page, PARTIAL_VERSION);
    while ((partial.cache || partial.manifest) && Date.now() < reclaimDeadline) {
      // eslint-disable-next-line no-await-in-loop
      await sleep(200);
      // eslint-disable-next-line no-await-in-loop
      partial = await storedBuild(page, PARTIAL_VERSION);
    }
    const kept = await storedBuild(page, stored.manifest.version);
    check(
      "the launch reclaims the partial per-file staging and keeps the active build",
      !partial.cache && !partial.manifest && kept.cache && kept.manifest,
      `partial ${JSON.stringify(partial)}, active ${JSON.stringify(kept)}`,
    );

    // The grouped update: staged from its groups alone, offered, then applied.
    server.deploy(update.directory);
    server.refuse(false);
    await network.setConditions(THROTTLE);
    const updateMark = server.log.length;
    await page.reload();
    const offered = await waitFor(
      page,
      "the grouped update to stage",
      10 * 60_000,
      (s) => s.updateReady.length > 0 || s.updateProgress.some((p) => p.phase === "failed"),
    );
    ensure(
      "a stored per-file build stages the deployed grouped build and offers it",
      offered.variant === "a" &&
        offered.updateReady.length === 1 &&
        offered.updateReady[0] === update.pointer.version &&
        offered.failures.length === 0,
      `running ${offered.variant}, offers [${offered.updateReady.join(", ")}], phases ${offered.updateProgress
        .map((p) => p.phase)
        .join(" > ")}`,
    );
    const groups = installedPointer(SOUND_FORMAT, update.pointer).groups ?? [];
    const transports = groups.map(buildGroupUrl);
    const fileUrls = new Set(
      [stored, update].flatMap(({ manifest }) => manifest.files.map((file) => file.url)),
    );
    const stagingLog = since(updateMark);
    const transportLog = stagingLog.filter((r) => r.path.startsWith("/.game-kit/group-"));
    const fileLog = stagingLog.filter((r) => fileUrls.has(r.path));
    const stagedRecords = await records(page);
    check(
      "staging requests each group of the device's sound format once and no build file",
      transports.length > 0 &&
        transports.length < (update.pointer.groups ?? []).length &&
        transportLog.length === transports.length &&
        transports.every((path) => transportLog.some((r) => r.path === path && r.status === 200)) &&
        fileLog.length === 0 &&
        stagedRecords.active === stored.manifest.version &&
        stagedRecords.staged === update.pointer.version,
      `${transportLog.length} of ${transports.length} group requests, build files requested: ` +
        `${paths(fileLog)}, records ${JSON.stringify(stagedRecords)}`,
    );

    const switchMark = server.log.length;
    const clickedAt = Date.now();
    await page.click("#update-now");
    const switched = await waitFor(
      page,
      "Update now",
      60_000,
      (s) => (s.variant === "b" && s.phase === "playing") || s.errors.length > 0,
    );
    await sleep(1500);
    const saved = switched.lastSave;
    const switchedRecords = await records(page);
    const switchFiles = since(switchMark).filter(
      (r) => fileUrls.has(r.path) || r.path.startsWith("/.game-kit/group-"),
    );
    check(
      "Update now saves, then switches the per-file build to the grouped build with no download",
      switched.variant === "b" &&
        switched.bootVariant === "b" &&
        switched.gameVariant === "b" &&
        switched.errors.length === 0 &&
        switched.failures.length === 0 &&
        saved !== undefined &&
        saved.variant === "a" &&
        saved.at - clickedAt >= SAVE_MS - 100 &&
        saved.at <= switched.timeOrigin &&
        switchedRecords.active === update.pointer.version &&
        switchedRecords.staged === undefined &&
        switchFiles.length === 0,
      `running ${switched.variant}, errors [${switched.errors.join(", ")}], saved ` +
        `${JSON.stringify(saved)}, records ${JSON.stringify(switchedRecords)}, requests: ${paths(
          switchFiles,
        )}`,
    );

    // Offline play from the grouped build.
    await network.setConditions({ ...THROTTLE, offline: true });
    server.refuse(true);
    const groupedMark = server.log.length;
    await page.reload();
    const grouped = await waitFor(
      page,
      "offline play from the grouped build",
      60_000,
      (s) => s.phase === "playing" || s.failures.length > 0 || s.errors.length > 0,
    );
    check(
      "the grouped build plays offline afterwards",
      grouped.phase === "playing" &&
        grouped.variant === "b" &&
        grouped.bootVariant === "b" &&
        grouped.failures.length === 0 &&
        grouped.errors.length === 0 &&
        since(groupedMark).length === 0 &&
        (await ticking(page)),
      `phase ${grouped.phase}, running ${grouped.variant}, boot index ${grouped.bootVariant}, ` +
        `${since(groupedMark).length} requests reached the server`,
    );
  } finally {
    connected?.close();
    await context.close();
    await server.close();
  }
  const failedCount = results.filter((r) => !r.ok).length;
  console.log(
    `e2e: ${results.length - failedCount} passed, ${failedCount} failed in ` +
      `${seconds(Date.now() - started)} (builds ${seconds(buildMs)})`,
  );
  return failedCount;
}

const runMode = async (): Promise<number> => {
  if (GROUPED || LONG) {
    const { runGroupedAcceptance, runLongInstall } = await import("./grouped.ts");
    return LONG ? runLongInstall() : runGroupedAcceptance();
  }
  if (!mode["modal-touch"]) {
    await import("./switch-status-canvas.ts");
  }
  return main();
};
runMode().then(
  (failedCount) => {
    process.exitCode = failedCount === 0 ? 0 : 1;
  },
  (error: unknown) => {
    if (!(error instanceof Abort)) {
      console.error(error);
    } else {
      console.error(`Stopped: ${error.message}`);
    }
    const failedCount = results.filter((r) => !r.ok).length;
    if (!GROUPED && !LONG) {
      console.log(
        `e2e: stopped after ${results.length - failedCount} passed, ${failedCount} failed`,
      );
    }
    process.exitCode = 1;
  },
);
