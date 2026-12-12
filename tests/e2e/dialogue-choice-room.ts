// Run node tests/e2e/dialogue-choice-room.ts in the stock Playwright container. Renders a hosted
// dialogue panel on the reference notched phone in landscape (874x402 at DPR 3) at --ui-unit
// 402/360, with its paging row in a paging host and a 15 scroll reserve, as Ada sizes its
// conversation: the card is the lead column, the gap and the widest choice's measured units
// (measureChoices) across, and the stack's measured units tall. The widest face is held between
// 225 and 226 units, so the column is 226 units, a fractional CSS width whose whole-px clientWidth
// holds only 225. The choices fit the column: the widest face keeps 226 units on one line, the
// stack keeps its measured height and the column does not scroll.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { chromium } from "playwright-core";
import { createServer } from "vite";

import { NOTCHED_PHONE } from "../../src/web/view/layoutViews.ts";

const UNIT = 402 / 360;

const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/actionGroup.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/dialogs/modalFrame.css?direct">
  <style>
    body { margin: 0; font: 400 16px/20px "Liberation Sans", sans-serif; }
    #card { position: absolute; left: 62px; top: 16px; pointer-events: auto;
      --ui-unit: ${UNIT}; --ui-scroll-reserve: 15;
      width: calc(var(--card-width) * var(--ui-unit) * 1px);
      height: calc(var(--card-height) * var(--ui-unit) * 1px); }
    #card .ui-dialogue-panel { height: 100%; }
    #paging { position: absolute; left: 62px; bottom: 21px; width: 400px; --ui-unit: ${UNIT}; }
    button { box-sizing: border-box; padding: 8px var(--pad, 16px); border: 0;
      font: 700 18px/22px "Liberation Sans", sans-serif; }
    .ui-dialogue-words { margin: 0; }
  </style>
  <div class="ui-layer"><div id="card"></div><div id="paging"></div></div>`;

interface Shown {
  readonly clientWidth: number;
  readonly column: number;
  readonly face: { readonly height: number; readonly units: number; readonly width: number };
  readonly lines: number;
  readonly measured: { readonly height: number; readonly width: number } | undefined;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly scrolls: boolean;
  readonly stack: number;
}

// The choices column starts 236 units (263.53 CSS px) into the panel, where its whole-px
// clientWidth rounds its 252.36 CSS px down.
const LEAD = 220;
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
    await page.goto(origin);
    await page.evaluate(() => document.fonts.ready);
    const shown = await page.evaluate(
      async ({ gap, lead, unit }): Promise<Shown> => {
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
        const view = createHostedDialoguePanel(
          {
            choiceStack: { press: { margin: 0 } },
            next: next!,
            pagingHost: document.getElementById("paging")!,
            previous: previous!,
          },
          card,
        );
        view.words.textContent = "Mica waits by the Cartwheel's docking ring.";
        const ask = button("What does Mica need?");
        const leave = button("Leave");
        // Pad the widest face to 225 units and half a CSS px, so it measures 226 units.
        document.body.append(ask);
        const label = ask.getBoundingClientRect().width - 32;
        ask.remove();
        ask.style.setProperty("--pad", `${(225 * unit + 0.5 - label) / 2}px`);
        view.setChoices([
          { element: ask, role: "secondary" },
          { element: leave, role: "primary" },
        ]);
        const measured = view.measureChoices();
        const width = lead + gap + (measured?.width ?? 0);
        card.style.setProperty("--card-width", String(width));
        card.style.setProperty("--card-height", String(measured?.height ?? 0));
        view.layout({ gap, lead, paging: Math.floor(400 / unit), width });
        const face = ask.getBoundingClientRect();
        const lineHeight = Number.parseFloat(getComputedStyle(ask).lineHeight);
        const text = document.createRange();
        text.selectNodeContents(ask);
        const stack = view.choices.querySelector(".ui-dialogue-choice-stack")!;
        return {
          clientHeight: view.choices.clientHeight,
          clientWidth: view.choices.clientWidth,
          column: view.choices.getBoundingClientRect().width,
          face: {
            height: face.height,
            units: Number(ask.style.getPropertyValue("--ui-action-width")),
            width: face.width,
          },
          lines: Math.round(text.getBoundingClientRect().height / lineHeight),
          measured,
          scrollHeight: view.choices.scrollHeight,
          scrolls: view.choices.hasAttribute("data-ui-scrolls"),
          stack: stack.getBoundingClientRect().height,
        };
      },
      { gap: GAP, lead: LEAD, unit: UNIT },
    );

    console.log(JSON.stringify({ browser: browser.version(), shown }, null, 1));
    const { clientWidth, column, face, lines, measured, scrolls, stack } = shown;
    assert(measured !== undefined, "the choices measure");
    // The column is the widest face's units across, a fractional CSS width whose whole-px
    // clientWidth holds one unit less.
    assert(Math.abs(column - measured.width * UNIT) < 1 / 32, "the column is the face's units");
    assert.equal(Math.floor(clientWidth / UNIT), measured.width - 1, "clientWidth loses a unit");
    // The widest face keeps its units on one line, and the stack its measured height.
    assert.equal(face.units, measured.width);
    assert(Math.abs(face.width - measured.width * UNIT) < 1 / 32);
    assert.equal(lines, 1, "the widest choice does not wrap");
    assert(Math.abs(stack - measured.height * UNIT) < 1 / 32, "the stack keeps its height");
    // The column fits its choices: it does not scroll.
    assert.equal(scrolls, false, "the column does not scroll");
    assert(shown.scrollHeight <= shown.clientHeight + 1);
    console.log("PASS dialogue choice room: a column sized to the widest choice holds it");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
