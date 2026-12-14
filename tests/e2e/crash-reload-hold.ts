// Run node tests/e2e/crash-reload-hold.ts in the stock Playwright container. Crashes a page whose
// game action root refuses every press, as a crashed game's does, and checks that the Kit crash
// screen's Reload, bound by its default root-free binding outside that root, activates once on a
// 500 ms touch hold and once on a tap, and that the held release click does nothing.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { chromium } from "playwright-core";
import { createServer } from "vite";

const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/src/web/crash/dom/crash.css?direct">
  <main id="game"><button id="play">Play</button></main>`;

interface Trace {
  readonly downs: number[];
  readonly reloads: number[];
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
    const page = await browser.newPage({
      hasTouch: true,
      isMobile: true,
      viewport: { height: 640, width: 360 },
    });
    await page.route(origin, (route) => route.fulfill({ contentType: "text/html", body: markup }));
    await page.goto(origin);
    await page.evaluate(async () => {
      const rootModule = "/src/web/ui/dom/controls/actionRoot.ts";
      const crashModule = "/src/web/crash/dom/crashScreen.ts";
      const { createActionRoot } = (await import(
        rootModule
      )) as typeof import("../../src/web/ui/dom/controls/actionRoot.ts");
      const { installCrashScreen } = (await import(
        crashModule
      )) as typeof import("../../src/web/crash/dom/crashScreen.ts");
      const trace: Trace = { downs: [], reloads: [] };
      Object.assign(window, { crashTrace: trace });
      // The game's root, its admission down: it refuses every press under it.
      const game = document.querySelector<HTMLElement>("#game")!;
      const root = createActionRoot(
        {
          current: () => false,
          guard: { gate: { accepts: () => false, capture: () => () => false } },
          holdMs: 500,
          slopPx: () => 10,
        },
        game,
      );
      root.bind({ activate: () => undefined, available: () => true }, game.querySelector("#play")!);
      installCrashScreen(
        {
          buildLabel: "e2e",
          colours: {
            background: "#ffffff",
            buttonFace: "#dddddd",
            buttonLip: "#aaaaaa",
            ink: "#000000",
            text: "#222222",
          },
          dev: false,
        },
        {
          addEventListener: window.addEventListener.bind(window),
          document,
          getSelection: () => document.getSelection(),
          location: {
            reload: () => {
              trace.reloads.push(performance.now());
            },
          } as unknown as Location,
        },
      );
      document.addEventListener("pointerdown", (event) => trace.downs.push(event.timeStamp), true);
      window.dispatchEvent(
        new ErrorEvent("error", {
          error: new Error("crash"),
          filename: `${location.origin}/game.js`,
          message: "crash",
        }),
      );
    });
    const reload = page.locator(".crash-button");
    assert.equal(await reload.count(), 1);
    const box = (await reload.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const readTrace = () => page.evaluate(() => Reflect.get(window, "crashTrace") as Trace);
    const session = await page.context().newCDPSession(page);

    // A touch held past 500 ms reloads once as the hold fires, before the touch lifts.
    await session.send("Input.dispatchTouchEvent", { touchPoints: [{ x, y }], type: "touchStart" });
    await page.waitForFunction(
      () => (Reflect.get(window, "crashTrace") as Trace).reloads.length > 0,
      undefined,
      { timeout: 5000 },
    );
    const fired = await readTrace();
    await page.waitForTimeout(200);
    await session.send("Input.dispatchTouchEvent", { touchPoints: [], type: "touchEnd" });
    await page.waitForTimeout(200);
    const held = await readTrace();
    console.log(JSON.stringify({ browser: browser.version(), held }));
    assert.equal(held.reloads.length, 1, "The held release click reloaded again");
    assert.equal(held.downs.length, 1);
    assert(
      fired.reloads[0]! - fired.downs[0]! >= 500,
      `Reload fired ${fired.reloads[0]! - fired.downs[0]!} ms into the hold`,
    );

    // A tap reloads once through the native click.
    await session.send("Input.dispatchTouchEvent", { touchPoints: [{ x, y }], type: "touchStart" });
    await session.send("Input.dispatchTouchEvent", { touchPoints: [], type: "touchEnd" });
    await page.waitForTimeout(200);
    assert.equal((await readTrace()).reloads.length, 2, "A tap on Reload did not reload once");

    // A mouse can take over a keyboard-focused native button without moving focus.
    const appearance = () =>
      reload.evaluate((button) => {
        const after = getComputedStyle(button, "::after");
        const css = getComputedStyle(button);
        return {
          active: button.matches(":active"),
          fill: css.backgroundColor,
          outline: css.outlineStyle,
          ring:
            after.content === "none"
              ? "none"
              : after.outlineStyle === "none"
                ? after.boxShadow
                : after.outlineColor,
        };
      });
    await page.keyboard.press(
      (await reload.evaluate((button) => button.matches(":focus"))) ? "ArrowRight" : "Tab",
    );
    assert.notEqual((await appearance()).ring, "none");
    await page.emulateMedia({ forcedColors: "active" });
    const highlight = await page.evaluate(() => {
      const sample = document.createElement("span");
      sample.style.color = "Highlight";
      document.body.append(sample);
      const colour = getComputedStyle(sample).color;
      sample.remove();
      return colour;
    });
    assert.equal((await appearance()).ring, highlight);
    await page.mouse.move(x, y);
    await page.mouse.down();
    const pressed = await appearance();
    await page.mouse.up();
    assert(pressed.active);
    assert.equal(pressed.ring, "none", "Mouse down must hide the Reload focus ring");
    assert.equal(pressed.outline, "none");
    assert.notEqual(pressed.fill, highlight);
    assert.equal((await appearance()).ring, "none");
    assert.equal((await readTrace()).reloads.length, 3);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
