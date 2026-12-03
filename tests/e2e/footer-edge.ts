// Run node tests/e2e/footer-edge.ts in the stock Playwright container. Lays out a kit modal card
// (Ada's 688 width, a 24 close face 6 in from the corner) whose footer holds Previous with edge
// start and Next with edge end, the game appending Next first, and checks the drawn faces, the
// browser's hit testing and Tab order: a sole Next sits at the footer room's right edge and a sole
// Previous at its left edge, neither centred, and together they sit at the edges with Tab visiting
// Previous, Next and then the close control. Records each case's report and screenshot to
// /outputs when it is mounted.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

interface Box {
  readonly height: number;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

interface Report {
  // The footer group's children in DOM order, by name.
  readonly footer: readonly string[];
  // The action each probe point lands on, by the browser's hit test.
  readonly hits: Record<string, string>;
  // Drawn boxes from the viewport's corner.
  readonly rects: { readonly next: Box; readonly previous: Box; readonly room: Box };
  // Each Tab's focused control from the content item, by name.
  readonly tabs: readonly string[];
}

type Shown = "both" | "next" | "previous";

const VIEWPORT = { height: 540, width: 960 } as const;
const PREVIOUS = { height: 48, width: 121 } as const;
const NEXT = { height: 48, width: 140 } as const;
// HIT_RULE's margin for a 48 tall face: a quarter of it.
const MARGIN = 12;

const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/actionGroup.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/dialogs/modalFrame.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <div class="ui-layer"><div id="cards"></div></div>`;
const fixtureCss = `
  body { margin: 0; background: #05070f; color: #f1dba7;
    font: 400 16px/20px "Liberation Sans", sans-serif; }
  #cards { position: absolute; inset: 0; }
  .fixture-skin { background: #17203a; border: 2px solid #c9a45c; }
  .fixture-title { font: 700 24px/28px "Liberation Sans", sans-serif; }
  .fixture-close, .fixture-more { padding: 0; border: 0; background: #c9a45c; }
  .fixture-action { box-sizing: border-box; padding: 0; border: 0; background: #c9a45c;
    color: #05070f; font: 700 18px/22px "Liberation Sans", sans-serif; }
  #cards :focus-visible { outline: 3px solid #ffffff; outline-offset: 2px; }
`;

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const outputs = existsSync("/outputs") ? "/outputs" : undefined;
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

// Builds and lays out one frame showing the given actions, opens it with focus on a content
// item, and reports it.
async function build(page: Page, shown: Shown) {
  return page.evaluate(
    async ({ margin, next: nextSize, previous: previousSize, shown }) => {
      const framePath = "/src/web/ui/dom/dialogs/modalFrame.ts";
      const layerPath = "/src/web/ui/dom/dialogs/modalLayer.ts";
      const { createModalFrame } = (await import(
        framePath
      )) as typeof import("../../src/web/ui/dom/dialogs/modalFrame.ts");
      const { createModalLayer } = (await import(
        layerPath
      )) as typeof import("../../src/web/ui/dom/dialogs/modalLayer.ts");
      const frame = createModalFrame(document, {
        id: `chart-${shown}`,
        skinClassName: "fixture-skin",
        title: "Chart",
        titleClassName: "fixture-title",
      });
      const close = document.createElement("button");
      close.className = "fixture-close";
      close.setAttribute("aria-label", "Close");
      const more = document.createElement("button");
      more.className = "fixture-more";
      more.textContent = "Details";
      frame.content.append(more);
      const make = (label: string) => {
        const button = document.createElement("button");
        button.className = "fixture-action";
        button.textContent = label;
        return button;
      };
      const previous = make("Previous");
      const next = make("Next");
      previous.hidden = shown === "next";
      next.hidden = shown === "previous";
      // The game appends Next first; the footer puts its children in screen order.
      frame.footer.element.append(next, previous);
      document.getElementById("cards")!.append(frame.element);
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
              { edge: "end", element: next, role: "secondary", size: nextSize },
              { edge: "start", element: previous, role: "secondary", size: previousSize },
            ],
          },
        },
      );
      const names = new Map<Element, string>([
        [close, "close"],
        [more, "more"],
        [next, "next"],
        [previous, "previous"],
      ]);
      Reflect.set(window, "footerEdge", names);
      frame.open({ close: () => {}, focus: more, layer: createModalLayer(document.body) });
      const rect = (element: Element) => {
        const { height, width, x, y } = element.getBoundingClientRect();
        return { height, width, x, y };
      };
      const rects = { next: rect(next), previous: rect(previous), room: rect(frame.footerSlot) };
      const name = (x: number, y: number) => names.get(document.elementFromPoint(x, y)!) ?? "none";
      const face = shown === "next" ? rects.next : rects.previous;
      const y = Math.round(face.y + face.height / 2);
      const hits: Record<string, string> = {};
      for (const [key, box] of [
        ["previous", rects.previous],
        ["next", rects.next],
      ] as const) {
        if (box.width === 0) {
          continue;
        }
        const end = box.x + box.width;
        // The whole px either side of each press area's edge: Chromium hit tests a point at
        // whole px, and a press area runs from its start up to, not including, its end.
        Object.assign(hits, {
          [`${key}Face`]: name(box.x + 1, y),
          [`${key}LeftIn`]: name(box.x - margin, y),
          [`${key}LeftOut`]: name(box.x - margin - 1, y),
          [`${key}RightIn`]: name(end + margin - 1, y),
          [`${key}RightOut`]: name(end + margin, y),
        });
      }
      const group = frame.footer.element;
      return {
        footer: [...group.children].map((child) => names.get(child) ?? child.outerHTML),
        hits,
        rects,
      };
    },
    { margin: MARGIN, next: NEXT, previous: PREVIOUS, shown },
  );
}

// Presses Tab count times and names each focused control.
async function tabs(page: Page, count: number) {
  const visited: string[] = [];
  for (let index = 0; index < count; index += 1) {
    // Each Tab follows the one before it.
    // eslint-disable-next-line no-await-in-loop
    await page.keyboard.press("Tab");
    // eslint-disable-next-line no-await-in-loop
    const focused = await page.evaluate(() => {
      const names = Reflect.get(window, "footerEdge") as Map<Element, string>;
      const active = document.activeElement!;
      return names.get(active) ?? active.outerHTML;
    });
    visited.push(focused);
  }
  return visited;
}

const right = (box: Box) => box.x + box.width;
const near = (actual: number, expected: number, label: string) =>
  assert(Math.abs(actual - expected) <= 0.01, `${label}: ${actual} is not ${expected}`);

async function record(page: Page, shown: Shown): Promise<Report> {
  await page.setViewportSize(VIEWPORT);
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.evaluate(() => document.fonts.ready);
  const built = await build(page, shown);
  const report: Report = { ...built, tabs: await tabs(page, shown === "both" ? 4 : 3) };
  const png = await page.screenshot();
  if (outputs !== undefined) {
    writeFileSync(join(outputs, `${shown}.json`), `${JSON.stringify(report, null, 1)}\n`);
    writeFileSync(join(outputs, `${shown}.png`), png);
  }
  return report;
}

// Each press area keeps its full margin on both sides: nothing is near enough to clamp it.
const fullHits = (key: string) => ({
  [`${key}Face`]: key,
  [`${key}LeftIn`]: key,
  [`${key}LeftOut`]: "none",
  [`${key}RightIn`]: key,
  [`${key}RightOut`]: "none",
});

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
    const results: Record<string, Report> = {};

    // 1. A sole Next sits at the room's right edge, not centred.
    const next = await record(page, "next");
    {
      const { next: face, room } = next.rects;
      near(room.width, 688 - 2 * 16, "room width");
      near(face.width, NEXT.width, "next width");
      near(right(face), right(room), "sole next at the right edge");
      assert.deepEqual(next.hits, fullHits("next"));
      assert.deepEqual(next.tabs, ["next", "close", "more"], "sole next: tab order");
      results.next = next;
    }

    // 2. A sole Previous sits at the room's left edge, not centred.
    const previous = await record(page, "previous");
    {
      const { previous: face, room } = previous.rects;
      near(face.width, PREVIOUS.width, "previous width");
      near(face.x, room.x, "sole previous at the left edge");
      assert.deepEqual(previous.hits, fullHits("previous"));
      assert.deepEqual(previous.tabs, ["previous", "close", "more"], "sole previous: tab order");
      results.previous = previous;
    }

    // 3. Together they sit at the edges, in screen order in the DOM and so in Tab order.
    const both = await record(page, "both");
    {
      const { next: nextFace, previous: previousFace, room } = both.rects;
      near(previousFace.x, room.x, "previous at the left edge");
      near(right(nextFace), right(room), "next at the right edge");
      near(previousFace.y, nextFace.y, "one row");
      near(nextFace.x, next.rects.next.x, "next where it sat alone");
      assert.deepEqual(both.hits, { ...fullHits("previous"), ...fullHits("next") });
      assert.deepEqual(both.footer, ["previous", "next"], "footer DOM in screen order");
      assert.deepEqual(both.tabs, ["previous", "next", "close", "more"], "tab order");
      results.both = both;
    }

    console.log(JSON.stringify({ browser: browser.version(), results }, null, 1));
    console.log("PASS footer edge: 3 cases");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
