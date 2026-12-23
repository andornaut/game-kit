// The grouped modes of the browser check (run.ts): installs, updates, their interruptions and a
// first install that takes over five minutes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, chromium, type Page, type Response } from "playwright-core";

import {
  ACTIVE_RECORD_PATH,
  BUILD_HASH_HEADER,
  BUILD_POINTER_URL,
  buildCacheName,
  buildGroupUrl,
  type BuildPointer,
  recordsCacheName,
  STAGED_RECORD_PATH,
} from "../../src/web/pwa/buildContract.ts";
import { installedPointer } from "../../src/web/pwa/buildRecords.ts";
import { storedGroupPath } from "../../src/web/pwa/dom/storage/buildGroupStore.ts";
import { buildDeployment, type Deployment } from "./build.ts";
import { connectBrowserNetwork, type NetworkConditions } from "./cdp.ts";
import type { E2eState } from "./fixture/play/main.ts";
import { POLICY, SAVE_MS } from "./fixture/policy.ts";
import { type FixtureServer, type RequestRecord, startServer } from "./server.ts";

const ROUTER_PATH = "/sw.js";
const WAIT = 45_000;
const CDP_PORT = 9334;
// About 1.6 Mbit/s with 300 ms latency: a slow mobile link.
const SLOW_LINK: NetworkConditions = {
  downloadThroughput: 200_000,
  latency: 300,
  offline: false,
  uploadThroughput: 100_000,
};
const UNTHROTTLED: NetworkConditions = {
  downloadThroughput: -1,
  latency: 0,
  offline: false,
  uploadThroughput: -1,
};

declare global {
  interface Window {
    groupedCacheWrites: string[];
  }
}

async function playing(page: Page, deployment: Deployment, timeout = WAIT): Promise<E2eState> {
  await page.waitForFunction(
    (variant) => {
      const state = window.e2e;
      return (
        state?.variant === variant &&
        (state.phase === "playing" || state.errors.length > 0 || state.failures.length > 0)
      );
    },
    deployment.variant,
    { timeout },
  );
  const state = await page.evaluate(() => window.e2e);
  assert.deepEqual(state.errors, []);
  assert.deepEqual(state.failures, []);
  assert.equal(state.phase, "playing");
  assert.equal(state.bootVariant, deployment.variant);
  assert.equal(state.gameVariant, deployment.variant);
  return state;
}

const records = (page: Page) =>
  page.evaluate(
    async ({ active, cacheName, staged }) => {
      const read = async (path: string) =>
        (
          (await (await caches.match(path, { cacheName }))?.json()) as
            { version: string } | undefined
        )?.version;
      return { active: await read(active), staged: await read(staged) };
    },
    { active: ACTIVE_RECORD_PATH, cacheName: recordsCacheName(POLICY), staged: STAGED_RECORD_PATH },
  );

// Resolves once the page has an update offer or a failed update.
const updateSettled = (page: Page) =>
  page.waitForFunction(
    () =>
      window.e2e?.updateReady.length > 0 ||
      window.e2e?.updateProgress.some(({ phase }) => phase === "failed"),
    undefined,
    { timeout: WAIT },
  );

const pinnedVariant = (page: Page) =>
  page.evaluate(async () => {
    const response = await fetch("/data/index.json", { cache: "reload" });
    if (!response.ok) {
      throw new Error(`Pinned document's data failed: ${response.status}`);
    }
    return ((await response.json()) as { variant: string }).variant;
  });

// The fixture page's createLaunch soundFormat.
const SOUND_FORMAT = "ogg";
const devicePointer = (deployment: Deployment) =>
  installedPointer(SOUND_FORMAT, deployment.pointer);

// The group marker records each group's decoded identity without its transport.
const storedPointer = (pointer: BuildPointer) => ({
  ...pointer,
  groups: pointer.groups!.map(({ byteSize, schema, sha256, soundFormat }) => ({
    byteSize,
    schema,
    sha256,
    ...(soundFormat === undefined ? {} : { soundFormat }),
  })),
});

const isTransport = (path: string) => path.startsWith("/.game-kit/group-");

// Wire bytes against decoded archive bytes for the groups a device downloaded.
function compressedTransfer(requests: readonly RequestRecord[], groups: BuildPointer["groups"]) {
  const wire = requests.reduce((bytes, request) => bytes + request.bytes, 0);
  const raw = (groups ?? []).reduce((bytes, group) => bytes + group.byteSize, 0);
  assert(wire > 0 && wire < raw * 0.7, `Group wire bytes ${wire} are not well below ${raw}`);
  return `${wire} wire of ${raw} archive bytes`;
}

async function verifyStoredTransport(page: Page, deployment: Deployment): Promise<void> {
  const pointer = devicePointer(deployment);
  const { groups, version } = pointer;
  assert(groups);
  const bodies = groups.map((group) => ({
    byteSize: group.byteSize,
    path: storedGroupPath(group),
    sha256: group.sha256,
    stamped: group.sha256,
  }));
  const stored = await page.evaluate(
    async ({ cacheName, hashHeader, marker, paths, recordsName }) => {
      if (!(await caches.has(cacheName))) {
        throw new Error("Missing candidate cache");
      }
      const cache = await caches.open(cacheName);
      const storedBodies = await Promise.all(
        paths.map(async (path) => {
          const response = await cache.match(path);
          if (response === undefined) {
            throw new Error(`Missing verified group body at ${path}`);
          }
          const bytes = await response.arrayBuffer();
          const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
          return {
            byteSize: bytes.byteLength,
            path,
            sha256: Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(""),
            stamped: response.headers.get(hashHeader),
          };
        }),
      );
      return {
        bodies: storedBodies,
        keys: (await cache.keys()).map((key) => new URL(key.url).pathname).sort(),
        marker: (await (await caches.match(marker, { cacheName: recordsName }))?.json()) as unknown,
      };
    },
    {
      cacheName: buildCacheName(POLICY, version),
      hashHeader: BUILD_HASH_HEADER,
      marker: `/.game-kit/group-record-${encodeURIComponent(version)}.json`,
      paths: bodies.map(({ path }) => path),
      recordsName: recordsCacheName(POLICY),
    },
  );
  assert.deepEqual(stored.keys, bodies.map(({ path }) => path).sort());
  assert.deepEqual(stored.marker, storedPointer(pointer));
  assert.deepEqual(stored.bodies, bodies);
}

async function stage(
  context: {
    readonly page: Page;
    readonly server: FixtureServer;
    readonly requests: readonly string[];
    readonly offline: (offline: boolean) => Promise<void>;
  },
  active: Deployment,
  candidate: Deployment,
  fromInstalledLaunch = false,
): Promise<E2eState> {
  const { offline, page, requests, server } = context;
  const before = await playing(page, active);
  const { groups, version } = devicePointer(candidate);
  assert(groups);
  const activeGroups = new Set(devicePointer(active).groups?.map(({ sha256 }) => sha256));
  const reused = groups.filter(({ sha256 }) => activeGroups.has(sha256));
  const downloaded = groups.filter(({ sha256 }) => !activeGroups.has(sha256));
  const parts = downloaded.map(buildGroupUrl);
  assert(reused.length > 0 && parts.length > 0, "Fixture must reuse and change groups");
  assert(
    candidate.manifest.files.some((file) =>
      active.manifest.files.some(({ sha256, url }) => url === file.url && sha256 === file.sha256),
    ),
    "Fixture must contain unchanged entries that a delta update could copy",
  );
  assert.equal(await page.evaluate(() => navigator.onLine), fromInstalledLaunch);
  await page.waitForFunction(
    (router) => navigator.serviceWorker.controller?.scriptURL === router,
    server.origin + ROUTER_PATH,
    { timeout: WAIT },
  );
  const logStart = server.log.length;
  const requestsStart = requests.length;
  const writesStart = await page.evaluate(() => window.groupedCacheWrites.length);
  server.deploy(candidate.directory);
  if (fromInstalledLaunch) {
    await page.reload();
  } else {
    await offline(false);
  }
  await updateSettled(page);
  const offered = await playing(page, active);
  if (fromInstalledLaunch) {
    assert(offered.timeOrigin > before.timeOrigin);
    const phases = offered.updateProgress.map(({ phase }) => phase);
    assert.equal(phases[0], "preparing");
    assert.equal(phases[1], "transferring");
    assert.deepEqual(phases.slice(-2), ["verifying", "ready"]);
    assert(offered.pointerAt && offered.offerAt);
    const relative = (at: number | undefined) =>
      at === undefined
        ? "no rendered frame observed"
        : `${(at - offered.timeOrigin).toFixed(1)} ms`;
    console.log(
      `Installed launch to pointer request ${relative(offered.pointerAt)}, ` +
        `prep frame ${relative(offered.updateFrames.preparing)}, ` +
        `transfer frame ${relative(offered.updateFrames.transferring)}, offer ${relative(offered.offerAt)}`,
    );
  } else {
    assert.equal(offered.timeOrigin, before.timeOrigin);
  }
  assert.deepEqual(offered.updateReady, [version]);
  assert.equal(
    offered.updateProgress.filter(
      (report) => report.phase === "ready" && report.version === version,
    ).length,
    1,
  );
  assert.equal(offered.paused, true);
  assert.equal(await page.locator("#prompt").isVisible(), true);
  assert.deepEqual(await records(page), { active: active.pointer.version, staged: version });
  await verifyStoredTransport(page, candidate);

  const network = server.log.slice(logStart);
  assert(network.some(({ path, status }) => path === BUILD_POINTER_URL && status === 200));
  const partRequests = network.filter(({ path }) => isTransport(path));
  assert.deepEqual(
    partRequests.map(({ path }) => path),
    parts,
  );
  assert(partRequests.every(({ status }) => status === 200));
  const filePaths = new Set(
    [active, candidate].flatMap(({ manifest }) => manifest.files.map(({ url }) => url)),
  );
  const paths = [...requests.slice(requestsStart), ...network.map(({ path }) => path)];
  // Grouped staging reads the manifest to verify the stored groups.
  assert(paths.includes(candidate.pointer.manifest), "Grouped staging skipped the manifest");
  const skipped = candidate.pointer.groups!.filter(
    ({ sha256 }) => !groups.some((group) => group.sha256 === sha256),
  );
  // The transport of a skipped or reused group is never requested.
  for (const group of skipped) {
    assert(!paths.includes(buildGroupUrl(group)), "Other format group requested");
  }
  for (const group of reused) {
    assert(!paths.includes(buildGroupUrl(group)), "Unchanged group requested");
  }
  assert.deepEqual(
    (fromInstalledLaunch ? network.map(({ path }) => path) : paths).filter((path) =>
      filePaths.has(path),
    ),
    [],
    "Per-file request while staging",
  );
  const writes = await page.evaluate(
    (start) => window.groupedCacheWrites.slice(start),
    writesStart,
  );
  assert.deepEqual(
    writes.filter((path) => filePaths.has(path)),
    [],
    "Per-file copy while staging",
  );
  assert.equal(await pinnedVariant(page), active.variant);
  console.log(
    `PASS ${active.variant} → ${candidate.variant} staged once via ${parts.length} group(s), ` +
      `${reused.length} reused, ${compressedTransfer(partRequests, downloaded)}`,
  );
  return offered;
}

async function offlineFiles(
  page: Page,
  navigation: Response,
  deployment: Deployment,
): Promise<void> {
  assert.equal(navigation.status(), 200);
  assert(navigation.fromServiceWorker());
  assert.match((await navigation.headerValue("content-type")) ?? "", /^text\/html\b/i);
  assert.equal(await navigation.headerValue("x-content-type-options"), "nosniff");
  const digest = createHash("sha256")
    .update(await navigation.body())
    .digest("hex");
  const files = new Map(deployment.manifest.files.map((file) => [file.url, file]));
  assert.equal(digest, files.get("/play/")?.sha256);

  const script = await page.locator('script[type="module"][src]').getAttribute("src");
  assert(script);
  const scriptPath = new URL(script, page.url()).pathname;
  const sound = Object.values(deployment.manifest.sounds)
    .flat()
    .find((path) => path.endsWith(".ogg"));
  assert(sound);
  const samples = await page.evaluate(
    async (urls) =>
      Promise.all(
        urls.map(async (url) => {
          // The router handles reload mode, which bypasses the browser HTTP cache.
          const response = await fetch(url, { cache: "reload" });
          const body = await response.arrayBuffer();
          const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
          return {
            contentType: response.headers.get("content-type") ?? "",
            nosniff: response.headers.get("x-content-type-options"),
            sha256: Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(""),
            status: response.status,
            url,
          };
        }),
      ),
    [scriptPath, "/data/index.json", "/data/shared-a.json", sound],
  );
  for (const [index, sample] of samples.entries()) {
    const media = [
      /^text\/javascript\b/i,
      /^application\/json\b/i,
      /^application\/json\b/i,
      /^audio\/ogg\b/i,
    ];
    assert.equal(sample.status, 200, sample.url);
    assert.equal(sample.sha256, files.get(sample.url)?.sha256, sample.url);
    assert.equal(sample.nosniff, "nosniff", sample.url);
    assert.match(sample.contentType, media[index]!, sample.url);
  }
  console.log(`PASS ${deployment.variant} serves exact HTML, JS, JSON and Ogg bytes offline`);
}

async function unsupportedLaunch(
  browser: Browser,
  server: FixtureServer,
  missing: "caches" | "serviceWorker",
): Promise<void> {
  const context = await browser.newContext();
  try {
    await context.addInitScript((api) => {
      Object.defineProperty(api === "caches" ? window : navigator, api, { value: undefined });
    }, missing);
    const logStart = server.log.length;
    const page = await context.newPage();
    await page.goto(`${server.origin}/play/`);
    const error = page.getByRole("alert");
    await error.waitFor({ state: "visible" });
    assert.match(await error.innerText(), /Loading failed.*needed to load the game/s);
    assert.equal(await error.getByRole("button").count(), 0);
    const state = await page.evaluate(() => window.e2e);
    assert.equal(state.phase, "unsupported");
    assert.equal(state.progressStopped, true);
    assert.equal(state.bootFiles, 0);
    const launchRequests = new Set([BUILD_POINTER_URL, ROUTER_PATH, "/data/index.json"]);
    assert(!server.log.slice(logStart).some(({ path }) => launchRequests.has(path)));
  } finally {
    await context.close();
  }
}

const transportLog = (server: FixtureServer, start: number) =>
  server.log
    .slice(start)
    .filter(({ path }) => isTransport(path))
    .map(({ path, status }) => `${status} ${path}`);

// A first install whose second group fails reports a network failure, and a reload resumes it
// without requesting the stored group again.
async function resumedInstall(
  browser: Browser,
  server: FixtureServer,
  baseline: Deployment,
): Promise<void> {
  const [first, second, ...rest] = devicePointer(baseline).groups!.map(buildGroupUrl);
  assert(first && second && rest.length === 0, "Fixture must install exactly two groups");
  const context = await browser.newContext();
  try {
    server.deploy(baseline.directory);
    server.failing.add(second);
    const start = server.log.length;
    const page = await context.newPage();
    await page.goto(`${server.origin}/play/`);
    await page.waitForFunction(
      () => window.e2e?.failures.length > 0 || window.e2e?.phase === "playing",
      undefined,
      { timeout: WAIT },
    );
    const failed = await page.evaluate(() => window.e2e);
    assert.deepEqual(failed.failures, ["network"]);
    assert.equal(failed.phase, "launching");
    assert.deepEqual(await records(page), { active: undefined, staged: undefined });
    server.failing.delete(second);
    await page.reload();
    await playing(page, baseline);
    assert.deepEqual(transportLog(server, start), [
      `200 ${first}`,
      `500 ${second}`,
      `200 ${second}`,
    ]);
    assert.deepEqual(await records(page), {
      active: baseline.pointer.version,
      staged: undefined,
    });
    console.log("PASS a failed group reports a network failure and a reload resumes the install");
  } finally {
    server.failing.delete(second);
    await context.close();
  }
}

// A redeploy while a group of the first build is in flight ends in the new build, which reuses
// the group both builds share.
async function redeployedInstall(
  browser: Browser,
  server: FixtureServer,
  baseline: Deployment,
  next: Deployment,
): Promise<void> {
  const paths = (deployment: Deployment) => devicePointer(deployment).groups!.map(buildGroupUrl);
  const later = paths(next);
  const replaced = paths(baseline).filter((path) => !later.includes(path));
  const shared = paths(baseline).filter((path) => later.includes(path));
  const added = later.filter((path) => !paths(baseline).includes(path));
  assert(
    replaced.length === 1 && shared.length === 1 && added.length === 1,
    "Fixture must replace one group and share one",
  );
  const context = await browser.newContext();
  const held = server.hold(replaced[0]!);
  try {
    server.deploy(baseline.directory);
    const start = server.log.length;
    const page = await context.newPage();
    await page.goto(`${server.origin}/play/`);
    await held.arrived;
    // The new deployment no longer serves the group in flight.
    server.deploy(next.directory);
    held.release();
    await playing(page, next);
    assert.deepEqual(await records(page), { active: next.pointer.version, staged: undefined });
    assert.deepEqual(
      transportLog(server, start).sort(),
      [`200 ${shared[0]}`, `404 ${replaced[0]}`, `200 ${added[0]}`].sort(),
    );
    console.log("PASS a redeploy mid-install ends in the new build and reuses the shared group");
  } finally {
    held.release();
    await context.close();
  }
}

// A router stopped while the last group is in flight leaves an install that completes, at once
// or after the reload a failed launch needs, without requesting a stored group again.
async function installAcrossWorkerStop(
  browser: Browser,
  server: FixtureServer,
  baseline: Deployment,
): Promise<void> {
  const transports = devicePointer(baseline).groups!.map(buildGroupUrl);
  const last = transports.at(-1)!;
  assert(transports.length > 1, "Fixture must install more than one group");
  const context = await browser.newContext();
  const held = server.hold(last);
  try {
    server.deploy(baseline.directory);
    const start = server.log.length;
    const page = await context.newPage();
    await page.goto(`${server.origin}/play/`);
    await held.arrived;
    const network = await connectBrowserNetwork({ cpuSlowdown: 1, port: CDP_PORT }, UNTHROTTLED);
    try {
      await network.stopServiceWorkers();
    } finally {
      network.close();
    }
    held.release();
    await page.waitForFunction(
      () => window.e2e?.failures.length > 0 || window.e2e?.phase === "playing",
      undefined,
      { timeout: WAIT },
    );
    const interrupted = await page.evaluate(() => window.e2e);
    if (interrupted.failures.length > 0) {
      await page.reload();
    }
    await playing(page, baseline);
    const log = transportLog(server, start);
    for (const path of transports.slice(0, -1)) {
      assert.deepEqual(
        log.filter((entry) => entry.endsWith(path)),
        [`200 ${path}`],
      );
    }
    assert(log.includes(`200 ${last}`));
    assert.deepEqual(await records(page), {
      active: baseline.pointer.version,
      staged: undefined,
    });
    console.log(
      `PASS an install completes across a router stop, ${
        interrupted.failures.length > 0 ? "after a reload" : "with no reload"
      }`,
    );
  } finally {
    held.release();
    await context.close();
  }
}

const archiveOnly = (url: string) => /^\/(?:assets\/[fs]\/|data\/)/.test(url);

// A grouped first install that takes over five minutes on a slow mobile link, then plays offline.
// Returns how many checks failed.
export async function runLongInstall(): Promise<number> {
  const outRoot = join(process.env.TMPDIR ?? "/scratch", "e2e-long");
  mkdirSync(outRoot, { recursive: true });
  const files = 80;
  // Four asset groups of about 17 MB each, under the size one group may have.
  const perGroup = files / 4;
  const deployment = await buildDeployment(
    {
      groupedFirstInstall: {
        archiveOnly: (_classification: unknown, url: string) => archiveOnly(url),
      },
      outRoot,
      size: { fileBytes: 850_000, files },
      updateGroup(_classification: unknown, url: string) {
        if (url.startsWith("/assets/s/")) {
          return "audio";
        }
        const index = /^\/assets\/f\/(\d+)-/.exec(url)?.[1];
        return index === undefined ? "core" : `assets-${Math.floor(Number(index) / perGroup)}`;
      },
    },
    "a",
  );
  const browser = await chromium.launch({
    args: [`--remote-debugging-port=${CDP_PORT}`, "--disable-dev-shm-usage"],
    channel: "chromium",
    headless: true,
  });
  try {
    const server = await startServer();
    try {
      server.deploy(deployment.directory);
      const context = await browser.newContext();
      const page = await context.newPage();
      const network = await connectBrowserNetwork({ cpuSlowdown: 4, port: CDP_PORT }, SLOW_LINK);
      try {
        const started = Date.now();
        await page.goto(`${server.origin}/play/`);
        await playing(page, deployment, 30 * 60_000);
        const installMs = Date.now() - started;
        const transports = server.log.filter(({ path }) => isTransport(path));
        const wire = transports.reduce((bytes, { bytes: sent }) => bytes + sent, 0);
        assert.deepEqual(
          transports.map(({ path, status }) => `${status} ${path}`),
          devicePointer(deployment).groups!.map((group) => `200 ${buildGroupUrl(group)}`),
        );
        assert(
          installMs > 300_000,
          `The first install took ${(installMs / 1000).toFixed(1)} s, not over five minutes`,
        );
        console.log(
          `PASS first install of ${(wire / 1e6).toFixed(1)} MB in ${transports.length} groups ` +
            `runs past five minutes: ${(installMs / 1000).toFixed(1)} s`,
        );
        server.refuse(true);
        await network.setConditions({ ...SLOW_LINK, offline: true });
        const offlineStart = server.log.length;
        await page.reload();
        await playing(page, deployment);
        assert.equal(server.log.length, offlineStart);
        console.log("PASS the long install plays offline afterwards");
      } finally {
        network.close();
        await context.close();
      }
    } finally {
      await server.close();
    }
  } finally {
    await browser.close();
  }
  return 0;
}

export async function runGroupedAcceptance(): Promise<number> {
  const outRoot = join(process.env.TMPDIR ?? "/scratch", "e2e-grouped");
  mkdirSync(outRoot, { recursive: true });
  // Sound bodies and URLs stay fixed while the page, code and data change between deployments.
  const build = {
    // Compressible assets show the group transport's compression.
    compressible: true as const,
    groupedFirstInstall: {
      archiveOnly: (_classification: unknown, url: string) => archiveOnly(url),
    },
    outRoot,
    size: { fileBytes: 2000, files: 40 },
    updateGroup: (_classification: unknown, url: string) =>
      url.startsWith("/assets/s/") ? "audio" : "game",
  };
  const baseline = await buildDeployment(build, "a");
  const accepted = await buildDeployment(build, "b");
  const canceled = await buildDeployment(build, "c");
  const broken = await buildDeployment(build, "d");
  assert.equal(baseline.pointer.groupedFirstInstall, true);
  for (const { directory, manifest } of [baseline, accepted, canceled]) {
    const hidden = manifest.files.filter(({ url }) => archiveOnly(url));
    assert(hidden.length > 0);
    assert(hidden.every(({ url }) => !existsSync(join(directory, url))));
  }

  const browser = await chromium.launch({
    args: [`--remote-debugging-port=${CDP_PORT}`],
    channel: "chromium",
    headless: true,
  });
  try {
    const server = await startServer();
    try {
      const context = await browser.newContext();
      await context.addInitScript(() => {
        const put = Cache.prototype.put;
        window.groupedCacheWrites = [];
        Cache.prototype.put = function (request, response) {
          const url = request instanceof Request ? request.url : request;
          window.groupedCacheWrites.push(new URL(url, location.origin).pathname);
          return put.call(this, request, response);
        };
      });
      const requests: string[] = [];
      context.on("request", (request) => {
        const url = new URL(request.url());
        if (url.origin === server.origin) {
          requests.push(url.pathname);
        }
      });
      const page = await context.newPage();
      const offline = async (value: boolean) => {
        server.refuse(value);
        await context.setOffline(value);
      };
      const url = `${server.origin}/play/`;
      server.deploy(baseline.directory);
      await unsupportedLaunch(browser, server, "caches");
      await unsupportedLaunch(browser, server, "serviceWorker");
      console.log("PASS missing browser capabilities show an actionless error before install");
      const firstInstallStart = server.log.length;
      await page.goto(url);
      await playing(page, baseline);
      assert.deepEqual(await records(page), {
        active: baseline.pointer.version,
        staged: undefined,
      });
      const keys = await page.evaluate(
        async (name) =>
          (await (await caches.open(name)).keys()).map((entry) => new URL(entry.url).pathname),
        buildCacheName(POLICY, baseline.pointer.version),
      );
      await verifyStoredTransport(page, baseline);
      const partRequests = server.log
        .slice(firstInstallStart)
        .filter(({ path }) => isTransport(path));
      const deviceGroups = devicePointer(baseline).groups!;
      assert(
        deviceGroups.length < baseline.pointer.groups!.length,
        "Fixture must skip another sound format's group",
      );
      assert.deepEqual(
        partRequests.map(({ path }) => path),
        deviceGroups.map(buildGroupUrl),
      );
      assert(partRequests.every(({ status }) => status === 200));
      console.log(
        `PASS first install sends compressed groups: ${compressedTransfer(partRequests, deviceGroups)}`,
      );
      assert(!server.log.some(({ path }) => archiveOnly(path)));
      assert(!keys.some(archiveOnly));
      await offline(true);
      const firstOffline = await page.reload();
      await playing(page, baseline);
      assert(firstOffline);
      await offlineFiles(page, firstOffline, baseline);
      console.log("PASS cold install and offline reload use prebuilt archive-only members");

      const lane = { offline, page, requests, server };
      // Let the current offline document discover the unchanged deployment before measuring
      // an installed launch in a fresh document of this same profile.
      const samePointer = page.waitForResponse(
        (response) => new URL(response.url()).pathname === BUILD_POINTER_URL,
      );
      await offline(false);
      await samePointer;
      // Grouped timing uses the same slow mobile profile as the default fixture runner.
      const network = await connectBrowserNetwork({ cpuSlowdown: 4, port: CDP_PORT }, SLOW_LINK);
      const offered = await stage(lane, baseline, accepted, true).finally(() => {
        network.close();
      });
      assert.equal(offered.lastSave, undefined);
      await offline(true);
      const navigation = page.waitForResponse(
        (response) => response.url() === url && response.request().isNavigationRequest(),
      );
      const clickedAt = Date.now();
      const [updatedPage] = await Promise.all([navigation, page.locator("#update-now").click()]);
      const switched = await playing(page, accepted);
      assert(switched.lastSave);
      assert.equal(switched.lastSave.variant, baseline.variant);
      assert(switched.lastSave.at >= clickedAt + SAVE_MS - 100);
      assert(
        switched.lastSave.at <= switched.timeOrigin && switched.timeOrigin > offered.timeOrigin,
      );
      assert.deepEqual(await records(page), {
        active: accepted.pointer.version,
        staged: undefined,
      });
      const resumed = switched.updateProgress;
      assert.deepEqual(resumed[0], { phase: "booting", version: accepted.pointer.version });
      assert.deepEqual(resumed.at(-1), { phase: "applied", version: accepted.pointer.version });
      assert(
        resumed.every(
          (report) => "version" in report && report.version === accepted.pointer.version,
        ),
      );
      const appliedAt = switched.lastSave.appliedAt;
      assert(appliedAt && switched.appliedAt && switched.playingAt);
      const ms = (at: number) => `${(at - appliedAt).toFixed(1)} ms`;
      console.log(
        `Apply to navigation ${ms(switched.timeOrigin)}, boot ready ${ms(switched.appliedAt)}, ` +
          `playing ${ms(switched.playingAt)}`,
      );
      await offlineFiles(page, updatedPage, accepted);

      const again = await stage(lane, accepted, canceled);
      await page.locator("#later").click();
      const dismissed = await playing(page, accepted);
      assert.equal(dismissed.timeOrigin, again.timeOrigin);
      assert.equal(dismissed.paused, false);
      assert.deepEqual(dismissed.updateReady, [canceled.pointer.version]);
      assert.equal(await page.locator("#prompt").isVisible(), false);
      assert.deepEqual(await records(page), {
        active: accepted.pointer.version,
        staged: canceled.pointer.version,
      });
      await offline(true);
      // Keep the previous grouped document open while an unpinned navigation promotes the stage.
      const coldPage = await context.newPage();
      const cold = await coldPage.goto(url);
      assert(cold);
      const promoted = await playing(coldPage, canceled);
      assert(promoted.timeOrigin > dismissed.timeOrigin);
      assert.deepEqual(promoted.lastSave, switched.lastSave);
      assert.deepEqual(promoted.updateReady, []);
      assert.deepEqual(await records(coldPage), {
        active: canceled.pointer.version,
        staged: undefined,
      });
      await offlineFiles(coldPage, cold, canceled);
      assert.equal((await playing(page, accepted)).timeOrigin, dismissed.timeOrigin);
      assert.equal(await pinnedVariant(page), accepted.variant);
      console.log("PASS the older grouped document still serves its pinned data offline");
      console.log(
        "PASS dismiss retains the running build and the next offline launch promotes the stage",
      );

      // An update whose changed group the server fails.
      await page.close();
      const installed = new Set(devicePointer(canceled).groups!.map(({ sha256 }) => sha256));
      const failing = devicePointer(broken)
        .groups!.filter(({ sha256 }) => !installed.has(sha256))
        .map(buildGroupUrl);
      assert(failing.length > 0, "Fixture must change a group");
      for (const path of failing) {
        server.failing.add(path);
      }
      server.deploy(broken.directory);
      await offline(false);
      await updateSettled(coldPage);
      const afterFailure = await playing(coldPage, canceled);
      assert(
        afterFailure.updateProgress.some(
          (report) => report.phase === "failed" && report.version === broken.pointer.version,
        ),
      );
      assert.deepEqual(afterFailure.updateReady, []);
      assert.equal(afterFailure.paused, false);
      assert.equal(await coldPage.locator("#prompt").isVisible(), false);
      assert.deepEqual(await records(coldPage), {
        active: canceled.pointer.version,
        staged: undefined,
      });
      for (const path of failing) {
        server.failing.delete(path);
      }
      console.log(
        "PASS a failed background update never calls onFailure and keeps the game playing",
      );
      await context.close();

      await resumedInstall(browser, server, baseline);
      await redeployedInstall(browser, server, baseline, accepted);
      await installAcrossWorkerStop(browser, server, baseline);
    } finally {
      await server.close();
    }
  } finally {
    await browser.close();
  }
  return 0;
}
