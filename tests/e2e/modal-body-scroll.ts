// Run node tests/e2e/modal-body-scroll.ts in the stock Playwright container. Opens a modal frame
// card on the modal layer at --ui-unit 1 with a 12 scroll reserve (--ui-scroll-reserve), its body
// holding only text taller than its room and its footer one action: the body takes the reserve
// as its end padding and a tab stop, Tab reaches it from the card before the footer, Down and Up
// scroll it, a key's focus draws the focus ring inside its edge, and a body whose text fits is
// no tab stop.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { chromium } from "playwright-core";
import { createServer } from "vite";

const markup = `<!doctype html>
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/actionGroup.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/dialogs/modalFrame.css?direct">
  <style>
    body { margin: 0; font: 400 16px/20px "Liberation Sans", sans-serif; }
    #cards { position: absolute; inset: 0; --ui-scroll-reserve: 12; }
    .fixture-skin { background: #17203a; }
    .fixture-action { box-sizing: border-box; padding: 0; border: 0;
      font: 700 18px/22px "Liberation Sans", sans-serif; }
    .ui-modal-text { margin: 0; }
  </style>
  <div class="ui-layer"><div id="cards"></div></div>`;

interface Body {
  readonly marked: boolean;
  readonly paddingRight: string;
  readonly tabIndex: string | null;
}

interface Fixture {
  readonly body: () => Body;
  readonly frame: { readonly body: HTMLElement; readonly card: HTMLElement };
  readonly layout: (text: string) => Body;
  readonly ok: HTMLButtonElement;
}

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

const LONG = Array.from(
  { length: 40 },
  (_, line) => `Line ${line + 1} of the harbour master's long log.`,
).join(" ");

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ viewport: { height: 360, width: 720 } });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.goto(origin);
    await page.evaluate(() => document.fonts.ready);
    const long = await page.evaluate(async (text) => {
      const framePath = "/src/web/ui/dom/dialogs/modalFrame.ts";
      const layerPath = "/src/web/ui/dom/dialogs/modalLayer.ts";
      const { createModalFrame } = (await import(
        framePath
      )) as typeof import("../../src/web/ui/dom/dialogs/modalFrame.ts");
      const { createModalLayer } = (await import(
        layerPath
      )) as typeof import("../../src/web/ui/dom/dialogs/modalLayer.ts");
      const frame = createModalFrame(document, {
        description: text,
        id: "log",
        skinClassName: "fixture-skin",
        title: "Log",
      });
      const ok = document.createElement("button");
      ok.className = "fixture-action";
      ok.textContent = "OK";
      frame.footer.element.append(ok);
      const cards = document.getElementById("cards")!;
      cards.append(frame.element);
      const body = (): Body => ({
        marked: frame.body.hasAttribute("data-ui-scrolls"),
        paddingRight: getComputedStyle(frame.body).paddingRight,
        tabIndex: frame.body.getAttribute("tabindex"),
      });
      const layout = (words: string) => {
        frame.content.querySelector("p")!.textContent = words;
        frame.layout(
          {
            content: { height: 360, width: 720, x: 0, y: 0 },
            families: { medium: 400 },
            family: "medium",
          },
          {
            footer: {
              actions: [{ element: ok, role: "primary", size: { height: 48, width: 120 } }],
            },
          },
        );
        return body();
      };
      const laidOut = layout(text);
      frame.open({ layer: createModalLayer(cards) });
      Object.assign(window, { fixture: { body, frame, layout, ok } });
      return laidOut;
    }, LONG);
    assert.deepEqual(long, { marked: true, paddingRight: "12px", tabIndex: "0" });

    // Tab reaches the body from the card, before the footer, and rings it inside its edge.
    const active = () =>
      page.evaluate(() => {
        const { frame, ok } = (window as unknown as { fixture: Fixture }).fixture;
        const focused = document.activeElement;
        return focused === frame.card
          ? "card"
          : focused === frame.body
            ? "body"
            : focused === ok
              ? "ok"
              : String(focused?.outerHTML.slice(0, 60));
      });
    assert.equal(await active(), "card");
    await page.keyboard.press("Tab");
    assert.equal(await active(), "body");
    const ring = await page.evaluate(() => {
      const { body } = (window as unknown as { fixture: Fixture }).fixture.frame;
      const style = getComputedStyle(body);
      return {
        offset: style.outlineOffset,
        outline: [style.outlineStyle, style.outlineWidth],
        visible: body.matches(":focus-visible"),
      };
    });
    assert.deepEqual(ring, { offset: "-2px", outline: ["solid", "2px"], visible: true });

    // Down and Up scroll the body; the focus stays on it.
    const scrollTop = () =>
      page.evaluate(() => (window as unknown as { fixture: Fixture }).fixture.frame.body.scrollTop);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(
      () => (window as unknown as { fixture: Fixture }).fixture.frame.body.scrollTop > 0,
      undefined,
      { polling: 100, timeout: 3000 },
    );
    const down = await scrollTop();
    assert.equal(await active(), "body");
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(
      (from) => (window as unknown as { fixture: Fixture }).fixture.frame.body.scrollTop < from,
      down,
      { polling: 100, timeout: 3000 },
    );
    assert.equal(await active(), "body");
    await page.keyboard.press("Tab");
    assert.equal(await active(), "ok");

    // A body whose text fits drops the reserve and the tab stop: Tab goes from the card to OK.
    const short = await page.evaluate(() => {
      const { frame, layout } = (window as unknown as { fixture: Fixture }).fixture;
      const fitted = layout("Fair winds.");
      frame.card.focus();
      return fitted;
    });
    assert.deepEqual(short, { marked: false, paddingRight: "0px", tabIndex: null });
    await page.keyboard.press("Tab");
    assert.equal(await active(), "ok");
    console.log(JSON.stringify({ browser: browser.version(), long, ring, short }, null, 1));
    console.log("PASS modal body scroll: reserve, tab stop, keyboard scroll and inset focus ring");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
