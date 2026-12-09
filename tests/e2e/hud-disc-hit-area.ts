// Run node tests/e2e/hud-disc-hit-area.ts in the stock Playwright container. Two HUD discs the
// game places itself on an action root, under a HUD layer that takes no presses: a held Jump
// (bindHudDiscHeld) whose hit area reaches the screen's bottom-right corner and a discrete Use.
// Trusted CDP touches inside each hit area and outside its face hold Jump, through a large move
// off it with no pointercancel and its pointer capture kept, and tap and hold Use through the
// root's hold rule and slop; a touch past the hit area takes neither. Setting the hit
// areas leaves every box, the scroll size and the keyboard focus ring, by screenshot, unchanged,
// and a disc in an action group keeps the group's press area.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { type CDPSession, chromium, type Page } from "playwright-core";
import { createServer } from "vite";

interface Point {
  readonly x: number;
  readonly y: number;
}

interface State {
  readonly held: boolean[];
  readonly jumps: number;
  readonly uses: number;
}

// The viewport, the discs' face in base px and --ui-unit.
const VIEW = { height: 360, width: 640 };
const FACE = 35;
const UNIT = 2;
const HOLD_MS = 500;
const SLOP_PX = 8;

const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/actionGroup.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/hudDisc.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <main id="hud"></main>`;
// Jump sits 20 px in from the bottom-right corner and Use well clear of it, both on a HUD layer
// that takes no presses itself.
const fixtureCss = `
  body { margin: 0; background: #000000; color: #f1dba7; }
  #hud { position: fixed; inset: 0; pointer-events: none; --ui-unit: ${UNIT};
    --ui-hud-disc-fill: #808080; --ui-focus-ring-1-colour: #ffff00; }
  .fixture-jump { position: absolute; right: 20px; bottom: 20px; }
  .fixture-use { position: absolute; left: 300px; top: 100px; }
  .fixture-group { position: absolute; left: 120px; top: 220px; }
`;

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

const state = (page: Page) =>
  page.evaluate(() => (Reflect.get(window, "fixtureState") as () => State)());

// Every disc's button and face box, and the page's scroll size.
const boxes = (page: Page) =>
  page.evaluate(() => {
    const rect = (element: Element) => {
      const { height, width, x, y } = element.getBoundingClientRect();
      return { height, width, x, y };
    };
    return {
      discs: [...document.querySelectorAll(".ui-hud-disc")].map((disc) => ({
        button: rect(disc),
        face: rect(disc.querySelector(".ui-hud-disc-face")!),
      })),
      scroll: {
        height: document.scrollingElement!.scrollHeight,
        width: document.scrollingElement!.scrollWidth,
      },
    };
  });

const faceOf = (page: Page, id: string) =>
  page.evaluate((id) => {
    const { height, width, x, y } = document.getElementById(id)!.getBoundingClientRect();
    return { height, width, x, y };
  }, id);

// The id of the element a press at point lands on, after the browser's hit test.
const hitAt = (page: Page, point: Point) =>
  page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest(".ui-hud-disc")?.id ?? null,
    point,
  );

const touch = (
  session: CDPSession,
  type: "touchEnd" | "touchMove" | "touchStart",
  points: readonly Point[],
) =>
  session.send("Input.dispatchTouchEvent", {
    touchPoints: points.map((point, id) => ({ id, ...point })),
    type,
  });

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ hasTouch: true, viewport: VIEW });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.route(`${origin}fixture.css`, (route) =>
      route.fulfill({ body: fixtureCss, contentType: "text/css" }),
    );
    await page.goto(origin);
    await page.evaluate(
      async ({ FACE, HOLD_MS, SLOP_PX }) => {
        const discPath = "/src/web/ui/dom/controls/hudDisc.ts";
        const { bindHudDiscHeld } = (await import(
          discPath
        )) as typeof import("../../src/web/ui/dom/controls/hudDisc.ts");
        const rootPath = "/src/web/ui/dom/controls/actionRoot.ts";
        const { createActionRoot } = (await import(
          rootPath
        )) as typeof import("../../src/web/ui/dom/controls/actionRoot.ts");
        const groupPath = "/src/web/ui/dom/controls/actionGroup.ts";
        const { createActionGroup } = (await import(
          groupPath
        )) as typeof import("../../src/web/ui/dom/controls/actionGroup.ts");
        const hud = document.getElementById("hud")!;
        const root = createActionRoot(
          {
            current: () => true,
            guard: { gate: { accepts: () => true, capture: () => () => true } },
            holdMs: HOLD_MS,
            slopPx: () => SLOP_PX,
          },
          hud,
        );
        const counts = { jumps: 0, uses: 0 };
        const held: boolean[] = [];
        const sizes = { touch: { face: FACE, icon: 21 } };
        const jump = root.hudDisc({
          className: "fixture-jump",
          getAction: () => ({ activate: () => (counts.jumps += 1) }),
          name: "Jump",
          pointer: "caller",
          size: "touch",
          sizes,
        });
        const use = root.hudDisc({
          className: "fixture-use",
          getAction: () => ({ activate: () => (counts.uses += 1) }),
          name: "Use",
          size: "touch",
          sizes,
        });
        const group = createActionGroup(document, { className: "fixture-group" });
        const grouped = root.hudDisc({
          getAction: () => ({ activate: () => undefined }),
          name: "Map",
          size: "touch",
          sizes,
        });
        jump.element.id = "jump";
        use.element.id = "use";
        grouped.element.id = "grouped";
        group.element.append(grouped.element);
        hud.append(jump.element, use.element, group.element);
        group.arrange({ gap: "small", width: 100 }, [
          { element: grouped.element, role: "secondary", size: { height: FACE, width: FACE } },
        ]);
        bindHudDiscHeld({ onHeld: (value) => held.push(value) }, jump);
        // Each touch move's target and whether Jump still captures it, and every cancel.
        const pointers = { cancels: 0, moves: [] as { captured: boolean; target: string }[] };
        document.addEventListener(
          "pointermove",
          (event) => {
            if (event.pointerType === "touch") {
              pointers.moves.push({
                captured: jump.element.hasPointerCapture(event.pointerId),
                target: event.target instanceof Element ? event.target.id : "",
              });
            }
          },
          true,
        );
        document.addEventListener("pointercancel", () => (pointers.cancels += 1), true);
        Object.assign(window, {
          fixturePointers: () => ({ cancels: pointers.cancels, moves: [...pointers.moves] }),
          fixtureDiscs: { grouped, jump, use },
          fixtureState: () => ({ ...counts, held: [...held] }),
        });
      },
      { FACE, HOLD_MS, SLOP_PX },
    );
    const session = await page.context().newCDPSession(page);

    // Keyboard focus on Use, then every box and the ring before any hit area.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "use");
    const useFace = await faceOf(page, "use");
    const ringClip = {
      height: useFace.height + 24,
      width: useFace.width + 24,
      x: useFace.x - 12,
      y: useFace.y - 12,
    };
    const before = { boxes: await boxes(page), ring: await page.screenshot({ clip: ringClip }) };

    const jumpFace = await faceOf(page, "jump");
    // In base px: Jump's reaches the corner on the right and below, Use's 15 on every side, and
    // the grouped disc's 30, more than its group's outset.
    const toRight = (VIEW.width - (jumpFace.x + jumpFace.width)) / UNIT;
    const toBottom = (VIEW.height - (jumpFace.y + jumpFace.height)) / UNIT;
    assert.equal(toRight, 10);
    assert.equal(toBottom, 10);
    await page.evaluate(
      async ({ toBottom, toRight }) => {
        const discPath = "/src/web/ui/dom/controls/hudDisc.ts";
        const { setHudDiscHitArea } = (await import(
          discPath
        )) as typeof import("../../src/web/ui/dom/controls/hudDisc.ts");
        const discs = Reflect.get(window, "fixtureDiscs") as Record<
          string,
          Parameters<typeof setHudDiscHitArea>[1]
        >;
        setHudDiscHitArea({ bottom: toBottom, left: 15, right: toRight, top: 15 }, discs.jump!);
        setHudDiscHitArea({ bottom: 15, left: 15, right: 15, top: 15 }, discs.use!);
        setHudDiscHitArea({ bottom: 30, left: 30, right: 30, top: 30 }, discs.grouped!);
      },
      { toBottom, toRight },
    );
    const after = { boxes: await boxes(page), ring: await page.screenshot({ clip: ringClip }) };
    assert.deepEqual(after.boxes, before.boxes, "layout");
    assert.ok(after.ring.equals(before.ring), "focus ring");
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());

    // The browser's hit test: inside the extension and outside the face, then just past it.
    const corner = { x: VIEW.width - 4, y: VIEW.height - 4 };
    const aboveJump = { x: jumpFace.x + 10, y: jumpFace.y - 20 };
    const pastJump = { x: jumpFace.x - 40, y: jumpFace.y + 10 };
    const leftOfUse = { x: useFace.x - 20, y: useFace.y + useFace.height / 2 };
    const pastUse = { x: useFace.x - 40, y: useFace.y + useFace.height / 2 };
    assert.equal(await hitAt(page, corner), "jump");
    assert.equal(await hitAt(page, aboveJump), "jump");
    assert.equal(await hitAt(page, pastJump), null);
    assert.equal(await hitAt(page, leftOfUse), "use");
    assert.equal(await hitAt(page, pastUse), null);
    const groupedFace = await faceOf(page, "grouped");
    // The group's outset (its HIT_RULE margin) takes 10 px out; 50 px out, inside the disc's
    // own 30 base px hit area, is past the group's.
    assert.equal(
      await hitAt(page, { x: groupedFace.x - 10, y: groupedFace.y + groupedFace.height / 2 }),
      "grouped",
    );
    assert.equal(
      await hitAt(page, { x: groupedFace.x - 50, y: groupedFace.y + groupedFace.height / 2 }),
      null,
    );

    // A touch in Jump's corner holds it past the hold time, through a small move and then a
    // jump of about 120 px off the disc and on across the screen, which the browser never
    // cancels for a pan, and lets go when it lifts; the hold never activates Jump's action.
    await touch(session, "touchStart", [corner]);
    await page.waitForTimeout(HOLD_MS + 200);
    const pressed = () =>
      page.evaluate(() => document.getElementById("jump")!.hasAttribute("data-ui-pressed"));
    assert.equal(await pressed(), true);
    const path = [
      { x: corner.x - 3, y: corner.y - 3 },
      pastJump,
      { x: 300, y: 200 },
      { x: 40, y: 40 },
    ];
    await touch(session, "touchMove", [path[0]!]);
    await touch(session, "touchMove", [path[1]!]);
    await touch(session, "touchMove", [path[2]!]);
    await touch(session, "touchMove", [path[3]!]);
    await page.waitForTimeout(HOLD_MS);
    assert.deepEqual((await state(page)).held, [true]);
    assert.equal(await pressed(), true);
    const pointers = await page.evaluate(() =>
      (
        Reflect.get(window, "fixturePointers") as () => {
          cancels: number;
          moves: { captured: boolean; target: string }[];
        }
      )(),
    );
    assert.equal(pointers.cancels, 0, "pointercancel");
    assert.ok(pointers.moves.length >= path.length, "moves");
    assert.deepEqual(
      new Set(pointers.moves.map((move) => JSON.stringify(move))),
      new Set([JSON.stringify({ captured: true, target: "jump" })]),
    );
    await touch(session, "touchEnd", []);
    await page.waitForTimeout(50);
    assert.equal(await pressed(), false);
    assert.deepEqual(await state(page), { held: [true, false], jumps: 0, uses: 0 });

    // A tap beside Use's face activates it once.
    await touch(session, "touchStart", [leftOfUse]);
    await touch(session, "touchEnd", []);
    await page.waitForTimeout(50);
    assert.equal((await state(page)).uses, 1);
    // A press there held past the hold time, moving within the slop, holds Use: its action
    // runs once at the hold and the release adds no click.
    await touch(session, "touchStart", [leftOfUse]);
    await touch(session, "touchMove", [{ x: leftOfUse.x - 3, y: leftOfUse.y + 3 }]);
    await page.waitForTimeout(HOLD_MS + 200);
    assert.equal((await state(page)).uses, 2);
    await touch(session, "touchEnd", []);
    await page.waitForTimeout(50);
    assert.equal((await state(page)).uses, 2);
    // Past both hit areas a tap takes neither disc.
    await touch(session, "touchStart", [pastUse]);
    await touch(session, "touchEnd", []);
    await touch(session, "touchStart", [pastJump]);
    await touch(session, "touchEnd", []);
    await page.waitForTimeout(50);
    assert.deepEqual(await state(page), { held: [true, false], jumps: 0, uses: 2 });
    console.log(
      `PASS HUD disc hit area (${browser.version()}): layout and ring unchanged, presses held`,
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
