// Run node tests/e2e/hud-disc-touch-fine.ts in the stock Playwright container. A held HUD disc
// (bindHudDiscHeld, taking pens and touches) on a page whose primary pointer is fine, as on a
// laptop with a touch screen and a trackpad: a trusted CDP touch on it holds it until it lifts,
// while a mouse press on it holds nothing and reaches the page as the game's own. touchScreen is
// false there, with no touch points, and true under Chromium's touch emulation, which also makes
// the primary pointer coarse; a touch still holds.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

const VIEW = { height: 402, width: 874 };
const FACE = 75;

const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/hudDisc.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <main id="hud"></main>`;
const fixtureCss = `
  body { margin: 0; background: #000000; }
  #hud { position: fixed; inset: 0; pointer-events: none; --ui-unit: 1;
    --ui-hud-disc-fill: #808080; }
  .fixture-jump { position: absolute; left: 700px; top: 250px; }
`;

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

interface State {
  // Each hold change and each pointerdown the page's own listener saw, by pointer type.
  readonly held: boolean[];
  readonly pointers: string[];
}

const state = (page: Page) =>
  page.evaluate(() => (Reflect.get(window, "fixtureState") as () => State)());

const media = (page: Page) =>
  page.evaluate(async () => {
    const pointerPath = "/src/web/input/dom/coarsePointer.ts";
    const { coarsePointer, touchScreen } = (await import(
      pointerPath
    )) as typeof import("../../src/web/input/dom/coarsePointer.ts");
    return {
      coarse: coarsePointer(window),
      fine: matchMedia("(pointer: fine)").matches,
      touchScreen: touchScreen(window),
    };
  });

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    // No touch emulation: the primary pointer is the fine mouse.
    const page = await browser.newPage({ viewport: VIEW });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.route(`${origin}fixture.css`, (route) =>
      route.fulfill({ body: fixtureCss, contentType: "text/css" }),
    );
    await page.goto(origin);
    await page.evaluate(
      async ({ FACE }) => {
        const discPath = "/src/web/ui/dom/controls/hudDisc.ts";
        const { bindHudDiscHeld, createHudDisc } = (await import(
          discPath
        )) as typeof import("../../src/web/ui/dom/controls/hudDisc.ts");
        const hud = document.getElementById("hud")!;
        const jump = createHudDisc(document, {
          className: "fixture-jump",
          getAction: () => null,
          name: "Jump",
          rule: { holdMs: 500, slopPx: 8 },
          size: "touch",
          sizes: { touch: { face: FACE, icon: FACE } },
        });
        jump.element.id = "jump";
        hud.append(jump.element);
        const held: boolean[] = [];
        const pointers: string[] = [];
        bindHudDiscHeld(
          { onHeld: (value) => held.push(value), pointerTypes: ["pen", "touch"] },
          jump,
        );
        window.addEventListener("pointerdown", (event) => pointers.push(event.pointerType));
        Object.assign(window, {
          fixtureState: () => ({ held: [...held], pointers: [...pointers] }),
        });
      },
      { FACE },
    );
    assert.deepEqual(await media(page), { coarse: false, fine: true, touchScreen: false });
    const centre = { x: 700 + FACE / 2, y: 250 + FACE / 2 };
    const session = await page.context().newCDPSession(page);

    // A touch holds the disc while it stays down, and lets go when it lifts.
    await session.send("Input.dispatchTouchEvent", {
      touchPoints: [{ id: 0, ...centre }],
      type: "touchStart",
    });
    await page.waitForTimeout(100);
    assert.deepEqual(await state(page), { held: [true], pointers: ["touch"] });
    assert.equal(
      await page.evaluate(() => document.getElementById("jump")!.hasAttribute("data-ui-pressed")),
      true,
    );
    await session.send("Input.dispatchTouchEvent", { touchPoints: [], type: "touchEnd" });
    await page.waitForTimeout(50);
    assert.deepEqual((await state(page)).held, [true, false]);

    // A mouse press on it holds nothing; the page's own listener still sees it.
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.up();
    assert.deepEqual(await state(page), {
      held: [true, false],
      pointers: ["touch", "mouse"],
    });

    // Touch emulation: touchScreen finds the touch screen, and a touch still holds.
    await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    const emulated = await media(page);
    assert.equal(emulated.touchScreen, true);
    await session.send("Input.dispatchTouchEvent", {
      touchPoints: [{ id: 0, ...centre }],
      type: "touchStart",
    });
    await page.waitForTimeout(100);
    await session.send("Input.dispatchTouchEvent", { touchPoints: [], type: "touchEnd" });
    await page.waitForTimeout(50);
    assert.deepEqual((await state(page)).held, [true, false, true, false]);
    console.log(
      `PASS HUD disc touch on a fine pointer (${browser.version()}): touch holds, mouse does not; ` +
        `with touch points ${JSON.stringify(emulated)}`,
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
