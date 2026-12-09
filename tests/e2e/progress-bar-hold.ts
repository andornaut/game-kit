// Run node tests/e2e/progress-bar-hold.ts in the stock Playwright container. Drives the top
// loading bar under progressBar.css in Chromium over a boot's layers: a determinate run over a
// still-pending module startup. The run finishes on a main thread that stays busy for 150 ms, so
// the stylesheet's hold and fade start late. The bar holds full through its fade, never shows
// the startup's travelling segment and is then hidden. A failed first install holds the run's
// last value under Loading failed, with no segment travelling.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { chromium } from "playwright-core";
import { createServer } from "vite";

const markup = `<!doctype html>
  <link rel="stylesheet" href="/src/web/progress/dom/progressBar.css?direct">
  <body style="margin: 0"></body>`;

interface Sample {
  readonly hidden: boolean;
  readonly opacity: number;
  readonly state: string;
  readonly time: number;
  readonly travelling: number;
  readonly visibility: string;
}

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ viewport: { height: 300, width: 400 } });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.goto(origin);
    const run = await page.evaluate(async () => {
      const barPath = "/src/web/progress/dom/topProgressBar.ts";
      const { mountTopProgressBar } = (await import(
        barPath
      )) as typeof import("../../src/web/progress/dom/topProgressBar.ts");
      const progressPath = "/src/progressState.ts";
      const { createLayeredProgress, createProgressState } = (await import(
        progressPath
      )) as typeof import("../../src/progressState.ts");
      const sinkPath = "/src/web/pwa/dom/launch/launchProgressSink.ts";
      const { launchProgressSink } = (await import(
        sinkPath
      )) as typeof import("../../src/web/pwa/dom/launch/launchProgressSink.ts");

      const timing = { cycleMs: 1000, fadeMs: 150, fullMs: 250, segment: 0.25 };
      const mount = () => {
        const launch = createProgressState();
        const startup = createProgressState();
        const startupLoad = startup.begin();
        const layers = createLayeredProgress(window, timing, {
          background: startup,
          foreground: launch,
        });
        const view = mountTopProgressBar(
          {
            frame: { height: 3, width: 200, x: 0, y: 0 },
            scale: "width",
            style: { border: 0, fills: [0x00ff00], frame: 0x000000, track: 0x333333 },
            timing,
          },
          layers,
          document.body,
        );
        const dispose = () => {
          view.dispose();
          layers.dispose();
        };
        return { dispose, launch, startupLoad, view };
      };
      const travel = (animation: Animation) =>
        (animation as CSSAnimation).animationName === "progress-bar-travel";
      const sample = (bar: HTMLElement, start: number) => {
        const style = getComputedStyle(bar);
        return {
          hidden: bar.hidden,
          opacity: Number(style.opacity),
          state: bar.dataset.state ?? "",
          time: Math.round(performance.now() - start),
          travelling: bar.getAnimations({ subtree: true }).filter(travel).length,
          visibility: style.visibility,
        };
      };
      const frames = (bar: HTMLElement, start: number, ms: number) =>
        new Promise<ReturnType<typeof sample>[]>((resolve) => {
          const samples: ReturnType<typeof sample>[] = [];
          const step = () => {
            samples.push(sample(bar, start));
            if (performance.now() - start < ms) {
              requestAnimationFrame(step);
            } else {
              resolve(samples);
            }
          };
          requestAnimationFrame(step);
        });
      const busy = (ms: number) => {
        const until = performance.now() + ms;
        while (performance.now() < until) {
          // A boot registering its art after the reads.
        }
      };

      // Boot: the reads fill the run and finish while module startup is still pending.
      const boot = mount();
      const reads = boot.launch.begin();
      reads.progress(0.6);
      await new Promise((resolve) => {
        requestAnimationFrame(resolve);
      });
      const start = performance.now();
      reads.progress(1);
      reads.finish();
      // The first screen shows, and module startup finishes, after the layers' 400 ms hold and
      // before the late fade ends.
      setTimeout(() => boot.startupLoad.finish(), 450);
      busy(150);
      const booted = await frames(boot.view.bar, start, 900);
      boot.dispose();

      // A failed first install under Loading failed, after the run had shown a value.
      const failing = mount();
      const sink = launchProgressSink(failing.launch);
      const onFailure = sink.onFailure(() => undefined);
      sink.report({ phase: "installing", value: 0.4 });
      onFailure({ reason: "network", retry: () => undefined });
      const failedAt = performance.now();
      const failed = await frames(failing.view.bar, failedAt, 600);
      failing.dispose();
      return { booted, failed };
    });

    const { booted, failed } = run as { booted: Sample[]; failed: Sample[] };
    console.log(JSON.stringify({ booted, browser: browser.version(), failed }));
    const completeAt = booted.findIndex(({ state }) => state === "complete");
    assert(completeAt === 0, "the bar is complete from the first frame after the reads");
    const after = booted.slice(completeAt);
    const shown = after.filter(({ hidden, visibility }) => !hidden && visibility !== "hidden");
    for (const frame of shown) {
      assert.equal(frame.state, "complete", `full until hidden: ${JSON.stringify(frame)}`);
      assert.equal(frame.travelling, 0, `no travelling segment: ${JSON.stringify(frame)}`);
    }
    for (let index = 1; index < shown.length; index += 1) {
      assert(shown[index]!.opacity <= shown[index - 1]!.opacity, "the fade never brightens");
    }
    assert(
      shown.some(({ opacity }) => opacity > 0 && opacity < 1),
      "the bar fades",
    );
    const last = booted.at(-1)!;
    assert.equal(last.state, "idle");
    assert.equal(last.hidden, true);
    console.log("PASS a finished bar holds full through its fade and is then hidden");

    for (const frame of failed) {
      assert.equal(frame.state, "determinate", `held: ${JSON.stringify(frame)}`);
      assert.equal(frame.travelling, 0, `no travelling segment: ${JSON.stringify(frame)}`);
      assert.equal(frame.opacity, 1);
    }
    console.log("PASS a failed first install holds the bar's last value");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
