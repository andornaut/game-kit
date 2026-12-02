// Run node tests/e2e/list-drag-guard.ts in the stock Playwright container. Trusted CDP input
// drives a scrolling list with and without bindListDragGuard.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { type CDPSession, chromium, type Page } from "playwright-core";
import { createServer } from "vite";

interface Trace {
  readonly phase: "capture" | "bubble" | "action";
  readonly type: string;
  readonly target: string;
  readonly trusted: boolean;
  readonly detail: number | null;
  readonly pointerId: number | null;
  readonly prevented: boolean;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

const rows = ["a", "b", "d", "e", "f", "g", "h", "i", "j"]
  .map((id) => `<button id="${id}"${id === "d" ? " disabled" : ""}><span>${id}</span></button>`)
  .join("");
const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    body { margin: 0; }
    #list { position: absolute; left: 40px; top: 40px; width: 240px; height: 200px;
      overflow: auto; --ui-unit: 1; }
    #list button { display: block; width: 100%; height: 48px; margin: 0; }
    #outside { position: absolute; left: 40px; top: 300px; width: 240px; height: 48px; }
  </style>
  <div id="list">${rows}</div>
  <button id="outside">outside</button>`;
const LEGACY_MS = 500;
const HOLD_MS = 200;

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

const pause = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

async function center(page: Page, id: string): Promise<Point> {
  return page.evaluate((id) => {
    const rect = document.getElementById(id)!.getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  }, id);
}

function mouse(session: CDPSession, type: string, { x, y }: Point, buttons = 0) {
  return session.send("Input.dispatchMouseEvent", {
    button: type === "mouseMoved" && buttons === 0 ? "none" : "left",
    buttons,
    clickCount: type === "mouseMoved" ? 0 : 1,
    type: type as "mouseMoved",
    x,
    y,
  });
}

async function mouseDrag(session: CDPSession, path: readonly Point[]) {
  await mouse(session, "mouseMoved", path[0]!);
  await mouse(session, "mousePressed", path[0]!, 1);
  for (const point of path.slice(1)) {
    // Each move follows the one before it.
    // eslint-disable-next-line no-await-in-loop
    await mouse(session, "mouseMoved", point, 1);
  }
  await mouse(session, "mouseReleased", path.at(-1)!);
}

async function touch(session: CDPSession, path: readonly Point[]) {
  const [start, ...moves] = path;
  await session.send("Input.dispatchTouchEvent", {
    touchPoints: [{ id: 0, ...start! }],
    type: "touchStart",
  });
  for (const point of moves) {
    // eslint-disable-next-line no-await-in-loop
    await session.send("Input.dispatchTouchEvent", {
      touchPoints: [{ id: 0, ...point }],
      type: "touchMove",
    });
    // eslint-disable-next-line no-await-in-loop
    await pause(16);
  }
  // Rest before lifting, so a scroll ends without a fling.
  await pause(moves.length === 0 ? 0 : 150);
  await session.send("Input.dispatchTouchEvent", { touchPoints: [], type: "touchEnd" });
}

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ hasTouch: true, viewport: { height: 480, width: 360 } });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.goto(origin);
    await page.evaluate(
      async ({ HOLD_MS, LEGACY_MS }) => {
        const guardModule = "/src/web/ui/dom/listDragGuard.ts";
        const holdModule = "/src/web/input/dom/holdActions.ts";
        const gateModule = "/src/input/modalInput.ts";
        const { bindListDragGuard } = (await import(
          guardModule
        )) as typeof import("../../src/web/ui/dom/listDragGuard.ts");
        const { bindHoldActions } = (await import(
          holdModule
        )) as typeof import("../../src/web/input/dom/holdActions.ts");
        const { createModalInputGate } = (await import(
          gateModule
        )) as typeof import("../../src/input/modalInput.ts");
        const list = document.getElementById("list")!;
        const trace: Trace[] = [];
        const name = (target: EventTarget | null) =>
          target instanceof Element ? target.id || target.parentElement!.id : "";
        const record = (phase: Trace["phase"], event: Event) => {
          const { detail, pointerId } = event as Partial<PointerEvent>;
          trace.push({
            detail: detail ?? null,
            phase,
            pointerId: typeof pointerId === "number" ? pointerId : null,
            prevented: event.defaultPrevented,
            target: name(event.target),
            trusted: event.isTrusted,
            type: event.type,
          });
        };
        let intercept = false;
        for (const type of ["click", "pointercancel"]) {
          document.addEventListener(
            type,
            (event) => {
              record("capture", event);
              // Stands in for a browser whose own pointer click never reaches the list.
              if (type === "click" && intercept && event.isTrusted) {
                intercept = false;
                event.preventDefault();
                event.stopImmediatePropagation();
              }
            },
            true,
          );
          document.addEventListener(type, (event) => record("bubble", event));
        }
        for (const row of [...list.children, document.getElementById("outside")!]) {
          row.addEventListener("click", (event) => record("action", event));
        }
        const a = document.getElementById("a")!;
        const action = {
          activate: () => undefined,
          available: () => true,
          element: a,
          hold: () =>
            trace.push({
              detail: null,
              phase: "action",
              pointerId: null,
              prevented: false,
              target: "a",
              trusted: false,
              type: "hold",
            }),
          rule: { holdMs: HOLD_MS, slopPx: 8 },
        };
        bindHoldActions(
          {
            guard: { gate: createModalInputGate() },
            resolve: (target) => (target instanceof Node && a.contains(target) ? action : null),
          },
          list,
        );
        let unbind: (() => void) | undefined;
        Object.assign(window, {
          guard: (on: boolean) => {
            unbind?.();
            unbind = on
              ? bindListDragGuard({ legacyMs: LEGACY_MS, tapMaxDistance: 8 }, list)
              : undefined;
          },
          intercept: () => {
            intercept = true;
          },
          trace,
        });
      },
      { HOLD_MS, LEGACY_MS },
    );
    const session = await page.context().newCDPSession(page);
    const run = async (label: string, guarded: boolean, gesture: () => Promise<unknown>) => {
      await page.evaluate((on) => {
        (Reflect.get(window, "guard") as (on: boolean) => void)(on);
        (Reflect.get(window, "trace") as Trace[]).length = 0;
      }, guarded);
      await gesture();
      await pause(120);
      const events = await page.evaluate(() => [...(Reflect.get(window, "trace") as Trace[])]);
      return { events, guarded, label };
    };
    const a = await center(page, "a");
    const b = await center(page, "b");
    const d = await center(page, "d");
    const outside = await center(page, "outside");
    const crossed = { x: a.x + 30, y: a.y };
    const fromDisabled = { x: d.x + 30, y: d.y };
    const results = [
      await run("cross-row drag", false, () => mouseDrag(session, [a, crossed, b])),
      await run("cross-row drag", true, () => mouseDrag(session, [a, crossed, b])),
      await run("disabled-row drag", false, () => mouseDrag(session, [d, fromDisabled, a])),
      await run("disabled-row drag", true, () => mouseDrag(session, [d, fromDisabled, a])),
    ];
    const legacy = await run("legacy click after disabled-row drag", true, async () => {
      await page.evaluate(() => (Reflect.get(window, "intercept") as () => void)());
      await mouseDrag(session, [d, fromDisabled, a]);
      await page.evaluate(() => {
        document
          .getElementById("a")!
          .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
      });
    });
    const tap = await run("ordinary tap", true, () => mouseDrag(session, [a]));
    const hold = await run("hold", true, async () => {
      await mouse(session, "mouseMoved", a);
      await mouse(session, "mousePressed", a, 1);
      await pause(HOLD_MS + 100);
      await mouse(session, "mouseReleased", a);
    });
    const detailZero = await run("detail-zero after a drag", true, async () => {
      await mouseDrag(session, [a, crossed, b]);
      await page.focus("#a");
      await session.send("Input.dispatchKeyEvent", {
        code: "Enter",
        key: "Enter",
        text: "\r",
        type: "keyDown",
        windowsVirtualKeyCode: 13,
      });
      await session.send("Input.dispatchKeyEvent", {
        code: "Enter",
        key: "Enter",
        type: "keyUp",
        windowsVirtualKeyCode: 13,
      });
    });
    const unrelated = await run("unrelated click after a drag", true, async () => {
      await mouseDrag(session, [a, crossed, b]);
      await mouseDrag(session, [outside]);
      await mouseDrag(session, [b]);
    });
    const scrollBefore = await page.evaluate(() => document.getElementById("list")!.scrollTop);
    const scroll = await run("touch scroll, then a tap", true, async () => {
      await touch(session, [
        b,
        { x: b.x, y: b.y - 20 },
        { x: b.x, y: b.y - 60 },
        { x: b.x, y: b.y - 100 },
      ]);
      await pause(300);
      const tapAt = await center(page, "e");
      await touch(session, [tapAt]);
    });
    const scrollAfter = await page.evaluate(() => document.getElementById("list")!.scrollTop);
    console.log(
      JSON.stringify(
        {
          browser: browser.version(),
          results: [...results, legacy, tap, hold, detailZero, unrelated, scroll],
          scroll: [scrollBefore, scrollAfter],
        },
        null,
        1,
      ),
    );

    type Result = Awaited<ReturnType<typeof run>>;
    const clicks = (result: Result, phase: Trace["phase"]) =>
      result.events.filter((event) => event.type === "click" && event.phase === phase);
    const actions = (result: Result) =>
      result.events.filter((event) => event.phase === "action").map((event) => event.target);
    // Unguarded, a trusted drag clicks the list itself, and the click reaches the document.
    // Guarded, the same click is prevented and stops at the list.
    for (const [unguarded, guarded] of [results.slice(0, 2), results.slice(2, 4)] as const) {
      const [click] = clicks(unguarded!, "capture");
      assert(
        click?.trusted && click.target === "list" && (click.detail ?? 0) > 0,
        unguarded!.label,
      );
      assert.equal(typeof click.pointerId, "number", unguarded!.label);
      assert.equal(clicks(unguarded!, "bubble").length, 1, unguarded!.label);
      const [rejected] = clicks(guarded!, "capture");
      assert(rejected?.trusted && rejected.target === "list", guarded!.label);
      assert.equal(clicks(guarded!, "bubble").length, 0, guarded!.label);
      assert.deepEqual(actions(guarded!), [], guarded!.label);
    }
    const synthetic = clicks(legacy, "capture").find((event) => !event.trusted);
    assert(synthetic?.pointerId === null && synthetic.detail === 1 && synthetic.target === "a");
    assert.equal(clicks(legacy, "bubble").length, 0);
    assert.deepEqual(actions(legacy), []);
    assert.deepEqual(actions(tap), ["a"]);
    assert(clicks(tap, "bubble")[0]?.trusted);
    assert.deepEqual(
      hold.events.filter((event) => event.phase === "action").map((event) => event.type),
      ["hold"],
    );
    assert.deepEqual(actions(detailZero), ["a"]);
    assert.equal(clicks(detailZero, "action")[0]?.detail, 0);
    assert.deepEqual(actions(unrelated), ["outside", "b"]);
    assert(scrollAfter > scrollBefore, "The touch drag scrolls the list");
    assert(scroll.events.some((event) => event.type === "pointercancel" && event.trusted));
    assert.deepEqual(actions(scroll), ["e"]);
    console.log("PASS list drag guard: 10 cases");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
