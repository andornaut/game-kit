// Run node tests/e2e/fps-readout.ts in the stock Playwright container. Mounts the FPS readout on a
// touch page under ui.css and a turned-frame stylesheet, with the reference notched phone's
// safe-area insets (Emulation.setSafeAreaInsetsOverride), a letterboxed 16:9 game and a red layer
// over the whole page at the highest z-index inside <body>, standing in for modal cards and the
// crash screen. Unturned and turned both ways, the readout's box must end 8 CSS px in from the
// window's right and bottom safe-area edges, unrotated and over the letterbox bar, and draw its
// panel over the red layer while presses reach the layer. Screenshots go to /outputs when it is
// mounted.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

import { type LayoutView, NOTCHED_PHONE } from "../../src/web/view/layoutViews.ts";

const markup = (orientation: "Landscape" | "Portrait") => `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/view/frameTurn${orientation}Game.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <div id="game"></div>
  <div id="cover"></div>`;
// Black letterbox bars round a blue game area as wide as its 16:9 aspect allows in the frame (a
// portrait game's 9:16), under a red layer at the top of <body>'s stacking order.
const fixtureCss = (orientation: "Landscape" | "Portrait") => `
  body { margin: 0; background: #000000; }
  #game { position: absolute; inset: 0; margin: auto; aspect-ratio: ${
    orientation === "Landscape" ? "16 / 9" : "9 / 16"
  }; max-width: 100%; max-height: 100%; background: #0000ff; }
  #cover { position: fixed; inset: 0; z-index: 2147483647; background: #ff0000; opacity: 0.5; }
`;
const csp = "default-src 'self'; style-src 'self'; style-src-attr 'none'";
const PANEL = [0, 255, 0] as const;
const MARGIN = 8;

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

const measure = (page: Page) =>
  page.evaluate(async () => {
    const readoutPath = "/src/web/ui/dom/fpsReadout.ts";
    const { FPS_READOUT_CLASS, mountFpsReadout } = (await import(
      readoutPath
    )) as typeof import("../../src/web/ui/dom/fpsReadout.ts");
    const readout = mountFpsReadout(
      {
        format: (fps) => `${fps} FPS`,
        intervalMs: 250,
        sample: () => 59.6,
        theme: {
          fontFamily: '"Liberation Mono", monospace',
          label: { lineHeight: 16, size: 12, weight: 400 },
          panel: "#00ff00",
          text: "#ffffff",
        },
      },
      document,
    );
    const element = document.querySelector<HTMLElement>(`.${FPS_READOUT_CLASS}`)!;
    const hiddenWidth = element.getBoundingClientRect().width;
    readout.setVisible(true);
    const rect = element.getBoundingClientRect();
    const box = (r: DOMRect) => ({
      bottom: r.bottom,
      height: r.height,
      left: r.left,
      right: r.right,
      top: r.top,
      width: r.width,
    });
    const centre = document.elementFromPoint(
      (rect.left + rect.right) / 2,
      (rect.top + rect.bottom) / 2,
    );
    return {
      bodyTransform: getComputedStyle(document.body).transform,
      game: box(document.querySelector("#game")!.getBoundingClientRect()),
      hiddenWidth,
      hit: centre?.id ?? centre?.className ?? null,
      readout: box(rect),
      text: element.textContent,
      transform: getComputedStyle(element).transform,
      window: { height: window.innerHeight, width: window.innerWidth },
    };
  });

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const decoder = await browser.newPage();
    const pixel = async (page: Page, x: number, y: number) => {
      const data = (await page.screenshot({ animations: "disabled", scale: "css" })).toString(
        "base64",
      );
      return decoder.evaluate(
        async ({ data, x, y }) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d")!;
          context.drawImage(image, 0, 0);
          return [...context.getImageData(x, y, 1, 1).data.slice(0, 3)];
        },
        { data, x, y },
      );
    };
    const at = async (name: string, orientation: "Landscape" | "Portrait", view: LayoutView) => {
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
          route.fulfill({ body: fixtureCss(orientation), contentType: "text/css" }),
        );
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { ...view.insets } });
        await page.goto(origin);
        await page.evaluate(() => document.fonts.ready);
        const result = await measure(page);
        // Inside the panel's top-left padding, clear of the text.
        const panel = await pixel(
          page,
          Math.floor(result.readout.left) + 2,
          Math.floor(result.readout.top) + 1,
        );
        if (existsSync("/outputs")) {
          await page.screenshot({ path: join("/outputs", `fps-readout-${name}.png`) });
        }
        return { ...result, panel };
      } finally {
        await page.close();
      }
    };
    const { landscape, portrait } = NOTCHED_PHONE;
    const results = {
      // A landscape game on the phone in landscape: its game area is narrower than the screen.
      landscape: await at("landscape", "Landscape", landscape),
      // The same game on the phone held in portrait: <body> turns 90 degrees.
      landscapeTurned: await at("landscape-turned", "Landscape", portrait),
      // A portrait game held in landscape: <body> turns -90 degrees.
      portraitTurned: await at("portrait-turned", "Portrait", landscape),
    };
    console.log(JSON.stringify({ browser: browser.version(), results }, null, 1));

    const expected = (view: LayoutView) => ({
      bottom: view.css.height - view.insets.bottom - MARGIN,
      right: view.css.width - view.insets.right - MARGIN,
    });
    const views = { landscape, landscapeTurned: portrait, portraitTurned: landscape } as const;
    for (const name of Object.keys(views) as (keyof typeof views)[]) {
      const found = results[name];
      const view = views[name];
      assert.deepEqual(found.window, view.css, `${name} window`);
      assert.equal(found.hiddenWidth, 0, `${name} starts hidden`);
      assert.equal(found.text, "60 FPS", `${name} text`);
      assert.deepEqual(
        { bottom: found.readout.bottom, right: found.readout.right },
        expected(view),
        `${name} corner`,
      );
      assert.equal(found.transform, "none", `${name} readout is not turned`);
      // Unrotated, the one-line readout is wider than tall and the same size in every frame.
      assert(found.readout.width > found.readout.height, `${name} readout is upright`);
      assert.deepEqual(
        { height: found.readout.height, width: found.readout.width },
        { height: results.landscape.readout.height, width: results.landscape.readout.width },
        `${name} size`,
      );
      // It reaches past the game area onto the letterbox bar.
      assert(
        found.readout.right > found.game.right || found.readout.bottom > found.game.bottom,
        `${name} over the letterbox`,
      );
      // Its panel draws over <body>'s top layer, and presses pass through to that layer.
      assert.deepEqual(found.panel, [...PANEL], `${name} draws over every <body> layer`);
      assert.equal(found.hit, "cover", `${name} takes no presses`);
    }
    assert.equal(results.landscape.bodyTransform, "none");
    assert.match(results.landscapeTurned.bodyTransform, /^matrix\(0, 1, -1, 0,/);
    assert.match(results.portraitTurned.bodyTransform, /^matrix\(0, -1, 1, 0,/);
    console.log("PASS the FPS readout sits 8 px in from the window's bottom-right safe edges");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
