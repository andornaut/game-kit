// Run node tests/e2e/focus-order.ts in the stock Playwright container. Lays out a kit modal card
// (Ada's 688 width, a 24 close face 6 in from the corner) with a focusable start slot item and a
// footer whose game appended its primary (Undock) first, then Stay, then a pager as the middle
// slot, and checks that Tab visits the start item, then the footer in left-to-right screen order
// (Stay, Previous, Next, Undock) and the close control last. It then focuses Undock by keyboard
// and lays the footer out again with Stay as the primary, which moves Undock to the left edge,
// and checks that Undock keeps focus and its focus ring with no blur and that Tab then follows the
// new screen order. The re-layout runs with the browser's moveBefore and again without it.
// Records each case's report and screenshot to /outputs when it is mounted.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

interface Report {
  // Each Tab's focused control and its drawn left edge from the viewport's corner.
  readonly tabs: readonly { readonly name: string; readonly x: number }[];
  readonly footer: readonly string[];
  readonly relayout?: {
    readonly blurs: number;
    readonly focused: string;
    readonly footer: readonly string[];
    readonly moves: number;
    readonly ringAfter: boolean;
    readonly ringBefore: boolean;
    readonly tabs: readonly string[];
    readonly x: Record<string, number>;
  };
}

const VIEWPORT = { height: 540, width: 960 } as const;
const STAY = { height: 48, width: 121 } as const;
const UNDOCK = { height: 48, width: 140 } as const;
const PAGER = {
  count: { height: 48, width: 60 },
  next: { height: 48, width: 96 },
  previous: { height: 48, width: 96 },
} as const;

const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/actionGroup.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/pager.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/dialogs/modalFrame.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <div class="ui-layer"><div id="cards"></div></div>`;
const fixtureCss = `
  body { margin: 0; background: #05070f; color: #f1dba7;
    font: 400 16px/20px "Liberation Sans", sans-serif; }
  #cards { position: absolute; inset: 0; }
  #cards p { margin: 0; }
  .fixture-skin { background: #17203a; border: 2px solid #c9a45c; }
  .fixture-title { font: 700 24px/28px "Liberation Sans", sans-serif; }
  .fixture-close, .fixture-start { padding: 0; border: 0; background: #c9a45c; }
  .fixture-action, .fixture-step { box-sizing: border-box; padding: 0; border: 0;
    background: #c9a45c; color: #05070f; font: 700 18px/22px "Liberation Sans", sans-serif; }
  .fixture-action[data-role=primary] { background: #ffd75e; }
  #cards :focus-visible { outline: 3px solid #ffffff; outline-offset: 2px; }
`;

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const outputs = existsSync("/outputs") ? "/outputs" : undefined;
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

// Builds and lays out the card and opens it with focus on the start item. native false removes
// the browser's moveBefore first, so the group moves with insertBefore; true counts its calls.
async function build(page: Page, native: boolean) {
  await page.evaluate(
    async ({ native, pagerSizes, stay: staySize, undock: undockSize }) => {
      const moves = { count: 0 };
      Reflect.set(window, "moves", moves);
      const original = Element.prototype.moveBefore as Element["moveBefore"] | undefined;
      if (!native) {
        Reflect.deleteProperty(Element.prototype, "moveBefore");
      } else if (original !== undefined) {
        Element.prototype.moveBefore = function (node, child) {
          moves.count += 1;
          original.call(this, node, child);
        };
      }
      const framePath = "/src/web/ui/dom/dialogs/modalFrame.ts";
      const layerPath = "/src/web/ui/dom/dialogs/modalLayer.ts";
      const pagerPath = "/src/web/ui/dom/controls/pager.ts";
      const pagerSizePath = "/src/ui/actions/pager.ts";
      const { createModalFrame } = (await import(
        framePath
      )) as typeof import("../../src/web/ui/dom/dialogs/modalFrame.ts");
      const { createModalLayer } = (await import(
        layerPath
      )) as typeof import("../../src/web/ui/dom/dialogs/modalLayer.ts");
      const { createPager } = (await import(
        pagerPath
      )) as typeof import("../../src/web/ui/dom/controls/pager.ts");
      const { pagerSize, pagerState } = (await import(
        pagerSizePath
      )) as typeof import("../../src/ui/actions/pager.ts");
      const frame = createModalFrame(document, {
        id: "station",
        skinClassName: "fixture-skin",
        title: "Station",
        titleClassName: "fixture-title",
      });
      const close = document.createElement("button");
      close.className = "fixture-close";
      close.setAttribute("aria-label", "Close");
      const start = document.createElement("button");
      start.className = "fixture-start";
      start.textContent = "12450";
      const text = document.createElement("p");
      text.textContent = "Leave the station?";
      frame.content.append(text);
      const make = (label: string) => {
        const button = document.createElement("button");
        button.className = "fixture-action";
        button.textContent = label;
        return button;
      };
      const stay = make("Stay");
      const undock = make("Undock");
      const pager = createPager(document, {
        appearance: { className: "fixture-step" },
        countText: (state) => `${state.page + 1} / ${state.pages}`,
        labels: { next: "Next", previous: "Previous" },
        rule: { holdMs: 500, slopPx: 5 },
        state: () => pagerState(1, 3),
        step: () => {},
      });
      pager.arrange({ sizes: pagerSizes, width: pagerSize(pagerSizes).width });
      // The game appends its primary first and the pager last.
      frame.footer.element.append(undock, stay, pager.element);
      document.getElementById("cards")!.append(frame.element);
      const layout = (primary: HTMLElement) =>
        frame.layout(
          {
            close: { face: { height: 24, width: 24, x: 6, y: 6 } },
            content: { height: 540, width: 960, x: 0, y: 0 },
            families: { large: 688 },
            family: "large",
          },
          {
            close,
            footer: {
              actions: [
                {
                  element: undock,
                  role: undock === primary ? "primary" : "secondary",
                  size: undockSize,
                },
                { element: stay, role: stay === primary ? "primary" : "secondary", size: staySize },
              ],
              context: { middle: { element: pager.element, size: pagerSize(pagerSizes) } },
            },
            start: { content: start, height: 20, width: 60 },
          },
        );
      layout(undock);
      const names = new Map<Element, string>([
        [close, "close"],
        [start, "start"],
        [stay, "stay"],
        [undock, "undock"],
        [pager.previous.element, "previous"],
        [pager.next.element, "next"],
        [pager.element, "pager"],
      ]);
      Reflect.set(window, "focusOrder", { layout, names, stay, undock });
      frame.open({ close: () => {}, focus: start, layer: createModalLayer(document.body) });
    },
    { native, pagerSizes: PAGER, stay: STAY, undock: UNDOCK },
  );
}

interface Fixture {
  layout(primary: HTMLElement): unknown;
  names: Map<Element, string>;
  stay: HTMLElement;
  undock: HTMLElement;
}

// Presses Tab count times and names each focused control with its drawn left edge.
async function tabs(page: Page, count: number) {
  const visited: { name: string; x: number }[] = [];
  for (let index = 0; index < count; index += 1) {
    // Each Tab follows the one before it.
    // eslint-disable-next-line no-await-in-loop
    await page.keyboard.press("Tab");
    // eslint-disable-next-line no-await-in-loop
    const focused = await page.evaluate(() => {
      const { names } = Reflect.get(window, "focusOrder") as Fixture;
      const active = document.activeElement!;
      return { name: names.get(active) ?? active.outerHTML, x: active.getBoundingClientRect().x };
    });
    visited.push(focused);
  }
  return visited;
}

const footerOrder = (page: Page) =>
  page.evaluate(() => {
    const { names } = Reflect.get(window, "focusOrder") as Fixture;
    const group = document.querySelector(".ui-modal-footer > .ui-action-group")!;
    return [...group.children].map((child) => names.get(child) ?? child.outerHTML);
  });

async function run(page: Page, native: boolean): Promise<Report> {
  await page.setViewportSize(VIEWPORT);
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.evaluate(() => document.fonts.ready);
  await build(page, native);
  // From the start item through the footer to close, then around to the start item.
  const visited = await tabs(page, 6);
  const footer = await footerOrder(page);
  // Focus Undock by keyboard: back from the start item past close.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  const relayout = await page.evaluate(() => {
    const { layout, names, stay, undock } = Reflect.get(window, "focusOrder") as Fixture;
    const moves = Reflect.get(window, "moves") as { count: number };
    moves.count = 0;
    let blurs = 0;
    undock.addEventListener("blur", () => {
      blurs += 1;
    });
    const ringBefore = undock.matches(":focus-visible");
    layout(stay);
    const x = Object.fromEntries(
      [stay, undock].map((element) => [names.get(element)!, element.getBoundingClientRect().x]),
    );
    return {
      blurs,
      focused: names.get(document.activeElement!) ?? "other",
      moves: moves.count,
      ringAfter: undock.matches(":focus-visible"),
      ringBefore,
      x,
    };
  });
  const relaidFooter = await footerOrder(page);
  const after = await tabs(page, 4);
  const png = await page.screenshot();
  const report: Report = {
    footer,
    relayout: { ...relayout, footer: relaidFooter, tabs: after.map(({ name }) => name) },
    tabs: visited,
  };
  const id = native ? "move-before" : "insert-before";
  if (outputs !== undefined) {
    writeFileSync(join(outputs, `${id}.json`), `${JSON.stringify(report, null, 1)}\n`);
    writeFileSync(join(outputs, `${id}.png`), png);
  }
  return report;
}

function check(report: Report, native: boolean, nativeMove: boolean): void {
  const label = native ? "moveBefore" : "insertBefore";
  // 1. Tab follows the screen: the start item, the footer left to right, close last.
  assert.deepEqual(
    report.tabs.map(({ name }) => name),
    ["stay", "previous", "next", "undock", "close", "start"],
    `${label}: tab order`,
  );
  const footerXs = report.tabs.slice(0, 4).map(({ x }) => x);
  assert.deepEqual(
    footerXs,
    [...footerXs].sort((a, b) => a - b),
    `${label}: footer tabs left to right`,
  );
  assert.deepEqual(report.footer, ["stay", "pager", "undock"], `${label}: footer DOM`);
  // 2. Undock, focused by keyboard, keeps focus and its ring as it moves to the left edge.
  const relayout = report.relayout!;
  assert(relayout.x.undock! < relayout.x.stay!, `${label}: Undock moved to the left`);
  assert.equal(relayout.focused, "undock", `${label}: Undock keeps focus`);
  assert.equal(relayout.blurs, 0, `${label}: no blur`);
  assert.equal(relayout.ringBefore, true, `${label}: ring before`);
  assert.equal(relayout.ringAfter, true, `${label}: ring after`);
  assert.deepEqual(relayout.footer, ["undock", "pager", "stay"], `${label}: footer DOM after`);
  assert.deepEqual(
    relayout.tabs,
    ["previous", "next", "stay", "close"],
    `${label}: tab order after`,
  );
  // The focused Undock stays put and the others move around it.
  assert.equal(relayout.moves > 0, native && nativeMove, `${label}: moveBefore calls`);
}

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ viewport: VIEWPORT });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.route(`${origin}fixture.css`, (route) =>
      route.fulfill({ body: fixtureCss, contentType: "text/css" }),
    );
    await page.goto(origin);
    const nativeMove = await page.evaluate(
      () => typeof Element.prototype.moveBefore === "function",
    );
    const results: Record<string, Report> = {};
    for (const native of [true, false]) {
      // Each case builds on a fresh page, in turn.
      // eslint-disable-next-line no-await-in-loop
      const report = await run(page, native);
      check(report, native, nativeMove);
      results[native ? "moveBefore" : "insertBefore"] = report;
    }
    console.log(JSON.stringify({ browser: browser.version(), nativeMove, results }, null, 1));
    console.log("PASS focus order: 2 cases");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
