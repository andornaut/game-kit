// Run node tests/e2e/safe-edges.ts in the stock Playwright container. Emulates the reference
// notched phone's safe-area insets (Emulation.setSafeAreaInsetsOverride) on a touch page under
// ui.css and each turned-frame stylesheet, unturned and turned, and checks that the frame covers
// the whole screen while the edge offsets (--ui-edge-offset-*), readFrameInsets, followFrameInsets
// and the top
// loading bar follow the policy: the left and right edges both clear the larger side inset, the
// top and bottom their own, on the frame's own edges.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

import type { EdgeBox } from "../../src/rect.ts";
import { type LayoutView, NOTCHED_PHONE } from "../../src/web/view/layoutViews.ts";

const markup = (orientation: "Landscape" | "Portrait") => `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/view/frameTurn${orientation}Game.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <div id="probe"></div>`;
const fixtureCss = `
  body { margin: 0; }
  #probe {
    position: absolute;
    padding: var(--ui-edge-offset-top) var(--ui-edge-offset-right) var(--ui-edge-offset-bottom)
      var(--ui-edge-offset-left);
  }
`;
const csp = "default-src 'self'; style-src 'self'; style-src-attr 'none'";

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

const measure = (page: Page) =>
  page.evaluate(async () => {
    const axesPath = "/src/web/view/dom/frameAxes.ts";
    const { followFrameInsets, readDrawnFrameTurn, readFrameInsets } = (await import(
      axesPath
    )) as typeof import("../../src/web/view/dom/frameAxes.ts");
    const barPath = "/src/web/progress/dom/topProgressBar.ts";
    const { mountTopProgressBar } = (await import(
      barPath
    )) as typeof import("../../src/web/progress/dom/topProgressBar.ts");
    const progressPath = "/src/progressState.ts";
    const { createProgressState } = (await import(
      progressPath
    )) as typeof import("../../src/progressState.ts");
    const bar = mountTopProgressBar(
      {
        frame: { height: 3, width: 200, x: 0, y: 0 },
        scale: "width",
        style: { border: 0, fills: [0x00ff00], frame: 0x000000, track: 0x333333 },
        timing: { cycleMs: 1000, fullMs: 300, segment: 0.25 },
      },
      createProgressState(),
      document.body,
    );
    let followed: unknown;
    followFrameInsets(document, (insets) => {
      followed = insets;
    })();
    const probe = getComputedStyle(document.querySelector("#probe")!);
    const px = (value: string) => Number.parseFloat(value);
    const body = document.body.getBoundingClientRect();
    const result = {
      barTop: px(getComputedStyle(bar.element).top),
      body: { height: body.height, width: body.width, x: body.x, y: body.y },
      bodyPadding: getComputedStyle(document.body).paddingTop,
      followed,
      offsets: {
        bottom: px(probe.paddingBottom),
        left: px(probe.paddingLeft),
        right: px(probe.paddingRight),
        top: px(probe.paddingTop),
      },
      readInsets: readFrameInsets(document),
      turn: readDrawnFrameTurn(document),
    };
    bar.dispose();
    return result;
  });

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const at = async (
      orientation: "Landscape" | "Portrait",
      view: LayoutView,
      insets: EdgeBox = view.insets,
    ) => {
      const page = await browser.newPage({
        deviceScaleFactor: view.devicePixelRatio,
        hasTouch: true,
        viewport: view.css,
      });
      try {
        await page.route(origin, (route) =>
          route.fulfill({
            body: markup(orientation),
            contentType: "text/html",
            headers: { "Content-Security-Policy": csp },
          }),
        );
        await page.route(`${origin}fixture.css`, (route) =>
          route.fulfill({ body: fixtureCss, contentType: "text/css" }),
        );
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { ...insets } });
        await page.goto(origin);
        return await measure(page);
      } finally {
        await page.close();
      }
    };
    const screen = (view: LayoutView) => ({ ...view.css, x: 0, y: 0 });
    const { landscape, portrait } = NOTCHED_PHONE;
    const results = {
      // A landscape game on the phone in landscape, then with its cutout on one side only.
      landscape: await at("Landscape", landscape),
      landscapeOneSided: await at("Landscape", landscape, { ...landscape.insets, right: 0 }),
      // The same game on the phone held in portrait: the frame turns 90 degrees, so its left
      // edge is the screen's top and its right edge the screen's bottom.
      landscapeTurned: await at("Landscape", portrait),
      // A portrait game in portrait, then held in landscape, turned -90 degrees: the frame's top
      // is the screen's left and its left the screen's bottom.
      portrait: await at("Portrait", portrait),
      portraitTurned: await at("Portrait", landscape),
    };
    console.log(JSON.stringify({ browser: browser.version(), results }, null, 1));

    // The frame, and so the canvas, covers the whole screen in every case.
    for (const [name, view] of [
      ["landscape", landscape],
      ["landscapeOneSided", landscape],
      ["landscapeTurned", portrait],
      ["portrait", portrait],
      ["portraitTurned", landscape],
    ] as const) {
      assert.deepEqual(results[name].body, screen(view), `${name} frame`);
      assert.equal(results[name].bodyPadding, "0px", `${name} frame padding`);
    }
    assert.equal(results.landscape.turn, 0);
    assert.equal(results.landscapeTurned.turn, 90);
    assert.equal(results.portrait.turn, 0);
    assert.equal(results.portraitTurned.turn, -90);

    assert.deepEqual(results.landscape.readInsets, landscape.insets);
    assert.deepEqual(results.landscape.offsets, landscape.insets);
    assert.deepEqual(results.landscapeOneSided.readInsets, { ...landscape.insets, right: 0 });
    assert.deepEqual(results.landscapeOneSided.offsets, landscape.insets);
    assert.deepEqual(results.landscapeTurned.readInsets, {
      bottom: 0,
      left: 62,
      right: 34,
      top: 0,
    });
    assert.deepEqual(results.landscapeTurned.offsets, { bottom: 0, left: 62, right: 62, top: 0 });
    assert.deepEqual(results.portrait.readInsets, portrait.insets);
    assert.deepEqual(results.portrait.offsets, portrait.insets);
    assert.deepEqual(results.portraitTurned.readInsets, {
      bottom: 62,
      left: 21,
      right: 0,
      top: 62,
    });
    assert.deepEqual(results.portraitTurned.offsets, { bottom: 62, left: 21, right: 21, top: 62 });
    // The top loading bar sits below the frame's top inset, and followFrameInsets starts with the
    // insets readFrameInsets reads.
    for (const result of Object.values(results)) {
      assert.equal(result.barTop, result.offsets.top);
      assert.deepEqual(result.followed, result.readInsets);
    }
    console.log("PASS the frame covers the screen and edge offsets follow the safe-area policy");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
