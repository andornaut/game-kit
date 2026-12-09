// Run node tests/e2e/hud-disc-hit-cut.ts in the stock Playwright container. A diagonal pair of
// held HUD discs at the reference landscape phone (874x402 CSS at DPR 3), placed as Chibi places
// Jump and Use: each press area cut away from the other (setHudDiscHitArea's awayFrom), Jump's
// reaching the screen's bottom-right corner. The browser's hit test, sampled every 2 CSS px over
// both areas, takes exactly hudDiscHitAreaContains's shape, then again with Use's area round;
// trusted CDP touches either side of the cut hold the disc on that side; and the cut leaves every
// box unchanged.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { type CDPSession, chromium, type Page } from "playwright-core";
import { createServer } from "vite";

import type { HudDiscHitArea } from "../../src/ui/actions/hudDisc.ts";

interface Point {
  readonly x: number;
  readonly y: number;
}

// The reference phone, the game area's left edge and --ui-unit for a 720x360 game, and the
// discs' face in base px.
const VIEW = { height: 402, width: 874 };
const AREA_X = 35;
const UNIT = 402 / 360;
const FACE = 75;
// Each face's top-left in base px of the game area, Use's centre 80 left of and above Jump's.
const JUMP_AT = { x: 586, y: 246 };
const USE_AT = { x: JUMP_AT.x - 80, y: JUMP_AT.y - 80 };

const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/hudDisc.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <main id="hud"></main>`;
const place = ({ x, y }: Point) => `left: ${AREA_X + x * UNIT}px; top: ${y * UNIT}px;`;
const fixtureCss = `
  body { margin: 0; background: #000000; }
  #hud { position: fixed; inset: 0; pointer-events: none; --ui-unit: ${UNIT};
    --ui-hud-disc-fill: #808080; }
  .fixture-jump { position: absolute; ${place(JUMP_AT)} }
  .fixture-use { position: absolute; ${place(USE_AT)} }
`;

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

// Every disc's button and face box.
const boxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".ui-hud-disc")].map((disc) =>
      [disc, disc.querySelector(".ui-hud-disc-face")!].map((element) => {
        const { height, width, x, y } = element.getBoundingClientRect();
        return { height, width, x, y };
      }),
    ),
  );

// Samples every 2 CSS px over both press areas' boxes: the disc the browser's hit test takes and
// the one hudDiscHitAreaContains expects, skipping points within 1 CSS px of an edge, where the
// two may round apart. Returns the points sampled and those that disagree.
const sweep = (page: Page) =>
  page.evaluate(async () => {
    const actionsPath = "/src/ui/actions/hudDisc.ts";
    const { hudDiscHitAreaContains } = (await import(
      actionsPath
    )) as typeof import("../../src/ui/actions/hudDisc.ts");
    const fixture = Reflect.get(window, "fixture") as {
      areas: Record<string, Parameters<typeof hudDiscHitAreaContains>[1]>;
      face: number;
      unit: number;
    };
    const ids = ["jump", "use"] as const;
    const centres = Object.fromEntries(
      ids.map((id) => {
        const { height, width, x, y } = document
          .getElementById(id)!
          .querySelector(".ui-hud-disc-face")!
          .getBoundingClientRect();
        return [id, { x: x + width / 2, y: y + height / 2 }];
      }),
    );
    const size = { face: fixture.face, icon: fixture.face };
    const expected = (x: number, y: number) => {
      const inside = ids.filter((id) =>
        hudDiscHitAreaContains(size, fixture.areas[id]!, {
          x: (x - centres[id]!.x) / fixture.unit,
          y: (y - centres[id]!.y) / fixture.unit,
        }),
      );
      if (inside.length > 1) {
        throw new Error(`Both areas take ${x}, ${y}`);
      }
      return inside[0] ?? null;
    };
    const bounds = ids
      .map((id) => document.getElementById(id)!)
      .map((element) => {
        const { x, y } = element.getBoundingClientRect();
        const before = getComputedStyle(element, "::before");
        return {
          bottom: y + Number.parseFloat(before.top) + Number.parseFloat(before.height),
          left: x + Number.parseFloat(before.left),
          right: x + Number.parseFloat(before.left) + Number.parseFloat(before.width),
          top: y + Number.parseFloat(before.top),
        };
      });
    const left = Math.min(...bounds.map((box) => box.left)) - 6;
    const right = Math.min(window.innerWidth, Math.max(...bounds.map((box) => box.right)) + 6);
    const top = Math.min(...bounds.map((box) => box.top)) - 6;
    const bottom = Math.min(window.innerHeight, Math.max(...bounds.map((box) => box.bottom)) + 6);
    let sampled = 0;
    const counts = { jump: 0, none: 0, use: 0 };
    const wrong: string[] = [];
    for (let y = top + 1; y < bottom - 0.5; y += 2) {
      for (let x = left + 1; x < right - 0.5; x += 2) {
        const want = expected(x, y);
        const near = [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ].some(([nx, ny]) => expected(nx!, ny!) !== want);
        if (near) {
          continue;
        }
        sampled += 1;
        const got = document.elementFromPoint(x, y)?.closest(".ui-hud-disc")?.id ?? null;
        counts[(got ?? "none") as keyof typeof counts] += 1;
        if (got !== want) {
          wrong.push(`${x.toFixed(1)},${y.toFixed(1)}: ${got} not ${want}`);
        }
      }
    }
    return { counts, sampled, wrong: wrong.slice(0, 20) };
  });

const touch = (session: CDPSession, type: "touchEnd" | "touchStart", points: readonly Point[]) =>
  session.send("Input.dispatchTouchEvent", {
    touchPoints: points.map((point, id) => ({ id, ...point })),
    type,
  });

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 3, hasTouch: true, viewport: VIEW });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.route(`${origin}fixture.css`, (route) =>
      route.fulfill({ body: fixtureCss, contentType: "text/css" }),
    );
    await page.goto(origin);
    await page.evaluate(
      async ({ FACE }) => {
        const discPath = "/src/web/ui/dom/controls/hudDisc.ts";
        const { bindHudDiscHeld } = (await import(
          discPath
        )) as typeof import("../../src/web/ui/dom/controls/hudDisc.ts");
        const rootPath = "/src/web/ui/dom/controls/actionRoot.ts";
        const { createActionRoot } = (await import(
          rootPath
        )) as typeof import("../../src/web/ui/dom/controls/actionRoot.ts");
        const hud = document.getElementById("hud")!;
        const root = createActionRoot(
          {
            current: () => true,
            guard: { gate: { accepts: () => true, capture: () => () => true } },
            holdMs: 500,
            slopPx: () => 8,
          },
          hud,
        );
        const sizes = { touch: { face: FACE, icon: FACE } };
        const held: string[] = [];
        const discs = Object.fromEntries(
          ["jump", "use"].map((id) => {
            const disc = root.hudDisc({
              className: `fixture-${id}`,
              getAction: () => ({ activate: () => undefined }),
              name: id,
              pointer: "caller",
              size: "touch",
              sizes,
            });
            disc.element.id = id;
            hud.append(disc.element);
            bindHudDiscHeld({ onHeld: (value) => held.push(`${id} ${value}`) }, disc);
            return [id, disc];
          }),
        );
        Object.assign(window, { fixtureDiscs: discs, fixtureHeld: () => [...held] });
      },
      { FACE },
    );
    const before = await boxes(page);

    // Chibi's areas: 63 base px out on each side, Use's 62 right and below, Jump's to the
    // screen's right and bottom edges.
    const jumpRight = (VIEW.width - AREA_X) / UNIT - (JUMP_AT.x + FACE);
    const jumpBottom = VIEW.height / UNIT - (JUMP_AT.y + FACE);
    const areas: Readonly<Record<"jump" | "use", HudDiscHitArea>> = {
      jump: {
        awayFrom: { x: -80, y: -80 },
        bottom: jumpBottom,
        left: 63,
        right: jumpRight,
        top: 63,
      },
      use: { awayFrom: { x: 80, y: 80 }, bottom: 62, left: 63, right: 62, top: 63 },
    };
    const apply = (next: typeof areas) =>
      page.evaluate(
        async ({ face, next, unit }) => {
          const discPath = "/src/web/ui/dom/controls/hudDisc.ts";
          const { setHudDiscHitArea } = (await import(
            discPath
          )) as typeof import("../../src/web/ui/dom/controls/hudDisc.ts");
          const discs = Reflect.get(window, "fixtureDiscs") as Record<
            string,
            Parameters<typeof setHudDiscHitArea>[1]
          >;
          setHudDiscHitArea(next.jump, discs.jump!);
          setHudDiscHitArea(next.use, discs.use!);
          Object.assign(window, { fixture: { areas: next, face, unit } });
        },
        { face: FACE, next, unit: UNIT },
      );
    await apply(areas);
    assert.deepEqual(await boxes(page), before, "layout");

    // Every sampled point lands on the disc whose shape holds it, and on no disc outside both.
    const cut = await sweep(page);
    assert.deepEqual(cut.wrong, [], "rectangles cut apart");
    assert.ok(cut.sampled > 10_000 && cut.counts.jump > 3000 && cut.counts.use > 3000, "sampled");
    const hitAt = (point: Point) =>
      page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.closest(".ui-hud-disc")?.id ?? null,
        point,
      );

    // Either side of the cut, on the line between the centres and beside both faces, a touch
    // holds the disc on its side only.
    const centre = (at: Point) => ({
      x: AREA_X + (at.x + FACE / 2) * UNIT,
      y: (at.y + FACE / 2) * UNIT,
    });
    const jumpCentre = centre(JUMP_AT);
    const useCentre = centre(USE_AT);
    // Out past Use's face toward its top-left corner: inside its rectangle, outside a circle.
    const corner = { x: useCentre.x - 95 * UNIT, y: useCentre.y - 95 * UNIT };
    assert.equal(await hitAt(corner), "use");
    const mid = { x: (jumpCentre.x + useCentre.x) / 2, y: (jumpCentre.y + useCentre.y) / 2 };
    const session = await page.context().newCDPSession(page);
    const pressAt = async (point: Point) => {
      await touch(session, "touchStart", [point]);
      await page.waitForTimeout(50);
      const held = await page.evaluate(() =>
        (Reflect.get(window, "fixtureHeld") as () => string[])(),
      );
      await touch(session, "touchEnd", []);
      await page.waitForTimeout(50);
      return held.at(-1);
    };
    // Off the line between the centres, along the cut: 50 CSS px toward the bottom-left.
    const along = { x: -50 / Math.SQRT2, y: 50 / Math.SQRT2 };
    const beside = (offset: number, out: number) => {
      const step = offset / Math.SQRT2;
      return { x: mid.x + step + out * along.x, y: mid.y + step + out * along.y };
    };
    assert.equal(await pressAt(beside(3, 0)), "jump true", "Jump's side");
    assert.equal(await pressAt(beside(-3, 0)), "use true", "Use's side");
    assert.equal(await pressAt(beside(3, 1)), "jump true", "Jump's side along the cut");
    assert.equal(await pressAt(beside(-3, 1)), "use true", "Use's side along the cut");

    // Use's area round: the circle of radius 100 base px about its centre, still cut.
    await apply({
      ...areas,
      use: { ...areas.use, bottom: 62.5, left: 62.5, right: 62.5, round: true, top: 62.5 },
    });
    assert.deepEqual(await boxes(page), before, "layout round");
    const round = await sweep(page);
    assert.deepEqual(round.wrong, [], "round area cut");
    assert.ok(round.counts.use < cut.counts.use, "round takes the rectangle's corners off");
    assert.equal(await hitAt(corner), null);
    console.log(
      `PASS HUD disc hit cut (${browser.version()}): ${cut.sampled} and ${round.sampled} points match`,
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
