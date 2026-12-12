// Run node tests/e2e/dialogue-paging-wrap.ts in the stock Playwright container. Renders a hosted
// dialogue panel on the reference notched phone in landscape (874x402 at DPR 3, its safe-area
// insets emulated), in a card across the safe area at --ui-unit 1: a lead column 560 wide and 16
// from the choices leaves a 174 paging row. A long named exit as Next ("Let's find your
// holodisk.") is wider than that row: layout does not throw, Next takes the row's width and wraps
// its label inside it, and the row stacks with Previous over Next, each face across the row so
// both keep the row's start and end edges. Alone, the wrapped Next still spans the row, and a
// short Next keeps its own width at the row's end edge.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { chromium } from "playwright-core";
import { createServer } from "vite";

import { NOTCHED_PHONE } from "../../src/web/view/layoutViews.ts";

const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/actionGroup.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/dialogs/modalFrame.css?direct">
  <style>
    body { margin: 0; font: 400 16px/20px "Liberation Sans", sans-serif; }
    #card { position: absolute; top: 16px; bottom: env(safe-area-inset-bottom);
      left: env(safe-area-inset-left); right: env(safe-area-inset-right);
      pointer-events: auto; --ui-unit: 1; }
    #card .ui-dialogue-panel { height: 100%; }
    button { box-sizing: border-box; padding: 13px 16px; border: 0;
      font: 700 18px/22px "Liberation Sans", sans-serif; }
    .ui-dialogue-words { margin: 0; }
  </style>
  <div class="ui-layer"><div id="card"></div></div>`;

interface Box {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

interface Shown {
  readonly error?: string;
  readonly next: Box;
  readonly nextText: Box;
  readonly nextLines: number;
  readonly previous: Box;
  readonly row: Box;
  readonly width: number;
}

const LONG_EXIT = "Let's find your holodisk.";
const LEAD = 560;
const GAP = 16;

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
    const phone = NOTCHED_PHONE.landscape;
    const page = await browser.newPage({
      deviceScaleFactor: phone.devicePixelRatio,
      hasTouch: true,
      viewport: phone.css,
    });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { ...phone.insets } });
    await page.goto(origin);
    await page.evaluate(() => document.fonts.ready);
    const shown = await page.evaluate(
      async ({ gap, lead, longExit }) => {
        const panelPath = "/src/web/ui/dom/dialogs/dialoguePanel.ts";
        const { createHostedDialoguePanel } = (await import(
          panelPath
        )) as typeof import("../../src/web/ui/dom/dialogs/dialoguePanel.ts");
        const button = (name: string) => {
          const created = document.createElement("button");
          created.textContent = name;
          return created;
        };
        const [previous, next] = ["Previous", "Next"].map(button);
        const card = document.getElementById("card")!;
        const view = createHostedDialoguePanel({ next: next!, previous: previous! }, card);
        view.words.textContent = "The archivist turns the empty case over in her hands.";
        const width = Math.floor(card.clientWidth);
        const box = (target: Element | Range): Box => {
          const { bottom, left, right, top } = target.getBoundingClientRect();
          return { bottom, left, right, top };
        };
        const show = (label: string, previousShown: boolean): Shown => {
          next!.textContent = label;
          previous!.hidden = !previousShown;
          let error: string | undefined;
          try {
            view.layout({ gap, lead, width });
          } catch (thrown) {
            error = String(thrown);
          }
          const lineHeight = Number.parseFloat(getComputedStyle(next!).lineHeight);
          const padding = Number.parseFloat(getComputedStyle(next!).paddingTop) * 2;
          // The label's own box, which a press area's outset (::before) does not widen.
          const text = document.createRange();
          text.selectNodeContents(next!);
          return {
            ...(error === undefined ? {} : { error }),
            next: box(next!),
            nextText: box(text),
            nextLines: Math.round((next!.getBoundingClientRect().height - padding) / lineHeight),
            previous: box(previous!),
            row: box(view.paging.element),
            width,
          };
        };
        return {
          alone: show(longExit, false),
          long: show(longExit, true),
          short: show("Next", false),
        };
      },
      { gap: GAP, lead: LEAD, longExit: LONG_EXIT },
    );

    console.log(JSON.stringify({ browser: browser.version(), shown }, null, 1));
    const { alone, long, short } = shown;
    // The card spans the safe area: 874 - 62 - 62 = 750, leaving a 750 - 560 - 16 = 174 row.
    assert.equal(long.width, phone.css.width - phone.insets.left - phone.insets.right);
    const row = long.width - LEAD - GAP;
    const start = phone.insets.left + LEAD + GAP;
    for (const [name, result] of Object.entries(shown)) {
      assert.equal(result.error, undefined, `${name} lays out`);
      assert.equal(result.row.left, start, `${name} row start`);
      assert.equal(result.row.right, start + row, `${name} row end`);
    }
    // The long exit wraps inside the row, and the row stacks with each face across it.
    assert.equal(long.next.left, start);
    assert.equal(long.next.right, start + row);
    assert(long.nextLines > 1, "Next wraps its label");
    assert(long.nextText.left >= long.next.left, "Next's label starts inside its face");
    assert(long.nextText.right <= long.next.right, "Next's label ends inside its face");
    assert.equal(long.previous.left, start, "Previous keeps the row's start edge");
    assert.equal(long.previous.right, start + row, "Previous fills the stacked column");
    assert.equal(long.next.top, long.previous.bottom + 8, "Next 8 under Previous");
    // Alone, the wrapped Next still spans the row.
    assert.equal(alone.next.left, start);
    assert.equal(alone.next.right, start + row);
    assert(alone.nextLines > 1);
    // A Next that fits keeps its own width at the row's end edge, its label on one line.
    assert.equal(short.nextLines, 1);
    assert.equal(short.next.right, start + row);
    assert(short.next.right - short.next.left < row);
    console.log("PASS dialogue paging wrap: a long Next wraps at the row and the row stacks");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
