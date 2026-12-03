// Run node tests/e2e/footer-pair.ts in the stock Playwright container. Lays out a kit modal card
// (Ada's 688 width, a 24 close face 6 in from the corner) whose footer holds two actions, and
// checks the drawn faces and the browser's hit testing: by default the pair is centred in the
// footer room as one group the standard row gap (16) apart with the primary on the right, and
// with align edges the secondary sits at the room's left edge and the primary at its right.
// Records each frame's placement, DOM and screenshot to /outputs when it is mounted.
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
  readonly html: string;
  readonly footer: Record<string, unknown>;
  // Drawn boxes from the viewport's corner.
  readonly rects: { readonly back: Box; readonly room: Box; readonly undock: Box };
  // The action each probe point lands on, by the browser's hit test.
  readonly hits: Record<string, string>;
}

const VIEWPORT = { height: 540, width: 960 } as const;
// Odd total width, so the odd unit of the room's remainder falls after the group.
const BACK = { height: 48, width: 121 } as const;
const UNDOCK = { height: 48, width: 140 } as const;
const GAP = 16;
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
  #cards p { margin: 0; }
  .fixture-skin { background: #17203a; border: 2px solid #c9a45c; }
  .fixture-title { font: 700 24px/28px "Liberation Sans", sans-serif; }
  .fixture-close { padding: 0; border: 0; background: #c9a45c; }
  .fixture-action { box-sizing: border-box; padding: 0; border: 0; background: #c9a45c;
    color: #05070f; font: 700 18px/22px "Liberation Sans", sans-serif; }
  .fixture-action[data-role=primary] { background: #ffd75e; }
`;

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const outputs = existsSync("/outputs") ? "/outputs" : undefined;
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

// Builds and lays out one frame with the footer context, then reports it.
async function build(page: Page, id: string, context: Record<string, unknown> | undefined) {
  return page.evaluate(
    async ({ back: backSize, context, id, margin, undock: undockSize }) => {
      const framePath = "/src/web/ui/dom/dialogs/modalFrame.ts";
      const { createModalFrame } = (await import(
        framePath
      )) as typeof import("../../src/web/ui/dom/dialogs/modalFrame.ts");
      const frame = createModalFrame(document, {
        id,
        skinClassName: "fixture-skin",
        title: "Station",
        titleClassName: "fixture-title",
      });
      const close = document.createElement("button");
      close.className = "fixture-close";
      close.setAttribute("aria-label", "Close");
      const text = document.createElement("p");
      text.textContent = "Leave the station?";
      frame.content.append(text);
      const make = (label: string, role: string) => {
        const button = document.createElement("button");
        button.className = "fixture-action";
        button.dataset.role = role;
        button.textContent = label;
        return button;
      };
      const back = make("Stay", "secondary");
      const undock = make("Undock", "primary");
      // The footer keeps them in screen order: Stay, then Undock.
      frame.footer.element.append(back, undock);
      document.getElementById("cards")!.append(frame.element);
      // The caller lists the primary first; the footer still places it on the right.
      const { footer } = frame.layout(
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
              { element: undock, role: "primary", size: undockSize },
              { element: back, role: "secondary", size: backSize },
            ],
            ...(context === undefined ? {} : { context }),
          },
        },
      );
      const rect = (element: Element) => {
        const { height, width, x, y } = element.getBoundingClientRect();
        return { height, width, x, y };
      };
      const rects = {
        back: rect(back),
        room: rect(frame.footerSlot),
        undock: rect(undock),
      };
      const name = (x: number, y: number) => {
        const hit = document.elementFromPoint(x, y);
        return hit === back ? "back" : hit === undock ? "undock" : "none";
      };
      const y = Math.round(rects.back.y + rects.back.height / 2);
      const backEnd = rects.back.x + rects.back.width;
      const undockEnd = rects.undock.x + rects.undock.width;
      const space = rects.undock.x - backEnd;
      const share = Math.floor(space / 2);
      // The whole px either side of each press area's edge: Chromium hit tests a point at whole
      // px, and a press area runs from its start up to, not including, its end.
      const hits = {
        backFace: name(rects.back.x + 1, y),
        backLeftIn: name(rects.back.x - margin, y),
        backLeftOut: name(rects.back.x - margin - 1, y),
        backRightIn: name(backEnd + Math.min(margin, share) - 1, y),
        betweenAfterShare: name(backEnd + share, y),
        betweenBeforeShare: name(backEnd + share - 1, y),
        undockFace: name(rects.undock.x + 1, y),
        undockLeftIn: name(rects.undock.x - Math.min(margin, space - share), y),
        undockRightIn: name(undockEnd + margin - 1, y),
        undockRightOut: name(undockEnd + margin, y),
      };
      return {
        footer: footer as unknown as Record<string, unknown>,
        hits,
        html: frame.element.outerHTML,
        rects,
      };
    },
    { back: BACK, context, id, margin: MARGIN, undock: UNDOCK },
  );
}

const right = (box: Box) => box.x + box.width;
const near = (actual: number, expected: number, label: string) =>
  assert(Math.abs(actual - expected) <= 0.01, `${label}: ${actual} is not ${expected}`);

async function record(page: Page, id: string, context?: Record<string, unknown>) {
  await page.setViewportSize(VIEWPORT);
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.evaluate(() => document.fonts.ready);
  const report: Report = await build(page, id, context);
  const png = await page.screenshot();
  if (outputs !== undefined) {
    writeFileSync(join(outputs, `${id}.json`), `${JSON.stringify(report, null, 1)}\n`);
    writeFileSync(join(outputs, `${id}.png`), png);
  }
  return report;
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
    const results: Record<string, unknown> = {};

    // 1. By default the pair is centred as one group, 16 apart, the primary on the right, the
    // odd unit after it; each press area takes its share of the gap and its full margin outside.
    const centred = await record(page, "centred");
    {
      const { back, room, undock } = centred.rects;
      near(room.width, 688 - 2 * 16, "room width");
      near(undock.x - right(back), GAP, "gap");
      assert(back.x < undock.x, "the primary is on the right");
      const spare = room.width - (BACK.width + GAP + UNDOCK.width);
      near(back.x - room.x, Math.floor(spare / 2), "space before");
      near(right(room) - right(undock), Math.ceil(spare / 2), "space after");
      near(back.width, BACK.width, "back width");
      near(undock.width, UNDOCK.width, "undock width");
      near(back.y, undock.y, "one row");
      assert.deepEqual(centred.hits, {
        backFace: "back",
        backLeftIn: "back",
        backLeftOut: "none",
        backRightIn: "back",
        betweenAfterShare: "undock",
        betweenBeforeShare: "back",
        undockFace: "undock",
        undockLeftIn: "undock",
        undockRightIn: "undock",
        undockRightOut: "none",
      });
      // DOM order, and so focus order, is the screen order.
      assert.match(centred.html, /data-role="secondary"[^]*data-role="primary"/);
      results.centred = { hits: centred.hits, rects: centred.rects };
    }

    // 2. align auto is the default, written out.
    const auto = await record(page, "auto", { align: "auto" });
    assert.deepEqual(auto.rects, centred.rects, "align auto is the default");

    // 3. align edges pins the secondary at the room's left edge and the primary at its right.
    const edges = await record(page, "edges", { align: "edges" });
    {
      const { back, room, undock } = edges.rects;
      near(back.x, room.x, "edges secondary at the left edge");
      near(right(undock), right(room), "edges primary at the right edge");
      near(back.y, centred.rects.back.y, "edges keeps the row");
      assert.deepEqual(edges.hits, {
        backFace: "back",
        backLeftIn: "back",
        backLeftOut: "none",
        backRightIn: "back",
        // The middle of the wide space between them takes no presses.
        betweenAfterShare: "none",
        betweenBeforeShare: "none",
        undockFace: "undock",
        undockLeftIn: "undock",
        undockRightIn: "undock",
        undockRightOut: "none",
      });
      // Far apart, each press area keeps its full margin toward the other.
      const footer = edges.footer as { actions: { outset: { left: number; right: number } }[] };
      assert.equal(footer.actions[0]!.outset.left, MARGIN);
      assert.equal(footer.actions[1]!.outset.right, MARGIN);
      results.edges = { hits: edges.hits, rects: edges.rects };
    }

    console.log(JSON.stringify({ browser: browser.version(), results }, null, 1));
    console.log("PASS footer pair: 3 cases");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
