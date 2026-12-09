// Run node tests/e2e/dialogue-scroll-column.ts in the stock Playwright container. Renders a hosted
// dialogue panel 600x160 in a card at --ui-unit 1, its lead column 300 wide, with words taller
// than the column and a 12 scroll reserve (--ui-scroll-reserve): the lead column takes
// the reserve as its end padding and a tab stop, Tab reaches it before the choices, a key scrolls
// it and draws the focus ring's bands inside its edge on its ring layer, a pointer's focus draws
// none, and a page whose words fit drops the reserve and the tab stop. Choices that fit stay
// unmarked.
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
    #card { position: absolute; left: 20px; top: 20px; width: 600px; height: 160px;
      pointer-events: auto; --ui-unit: 1; --ui-scroll-reserve: 12; }
    #card .ui-dialogue-panel { height: 100%; }
    button { box-sizing: border-box; padding: 13px 16px; border: 0;
      font: 700 18px/22px "Liberation Sans", sans-serif; }
    .ui-dialogue-words { margin: 0; }
  </style>
  <div class="ui-layer"><div id="card"></div></div>`;

interface Column {
  readonly marked: boolean;
  readonly paddingRight: string;
  readonly tabIndex: string | null;
}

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
    const page = await browser.newPage({ viewport: { height: 360, width: 720 } });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.goto(origin);
    await page.evaluate(() => document.fonts.ready);
    const long = await page.evaluate(async () => {
      const panelPath = "/src/web/ui/dom/dialogs/dialoguePanel.ts";
      const { createHostedDialoguePanel } = (await import(
        panelPath
      )) as typeof import("../../src/web/ui/dom/dialogs/dialoguePanel.ts");
      const button = (name: string) => {
        const created = document.createElement("button");
        created.textContent = name;
        return created;
      };
      const [previous, next, choice] = ["Previous", "Next", "Ask about the map"].map(button);
      const view = createHostedDialoguePanel(
        { next: next!, previous: previous! },
        document.getElementById("card")!,
      );
      view.choices.append(choice!);
      view.words.textContent = Array.from(
        { length: 12 },
        (_, line) => `Line ${line + 1} of the harbour master's long account.`,
      ).join(" ");
      const column = (element: HTMLElement): Column => ({
        marked: element.hasAttribute("data-ui-scrolls"),
        paddingRight: getComputedStyle(element).paddingRight,
        tabIndex: element.getAttribute("tabindex"),
      });
      const layout = () => {
        view.layout({ gap: 16, lead: 300, width: 600 });
        return { choices: column(view.choices), lead: column(view.lead) };
      };
      Object.assign(window, { layout, view });
      return layout();
    });
    assert.deepEqual(long.lead, { marked: true, paddingRight: "12px", tabIndex: "0" });
    assert.deepEqual(long.choices, { marked: false, paddingRight: "0px", tabIndex: null });

    // Tab reaches the words before the choices; a key scrolls them and shows the inset ring.
    await page.keyboard.press("Tab");
    const keyed = await page.evaluate(() => {
      const { lead } = (window as unknown as { view: { lead: HTMLElement } }).view;
      const style = getComputedStyle(lead);
      return {
        focused: document.activeElement === lead,
        outline: style.outlineStyle,
        shadow: getComputedStyle(lead, "::before").boxShadow,
        visible: lead.matches(":focus-visible"),
      };
    });
    // The ring's bands inside the column's edge on its ring layer, band 1 2 px deep, the others
    // empty.
    const { shadow, ...state } = keyed;
    assert.deepEqual(state, { focused: true, outline: "none", visible: true });
    assert.match(shadow, /^rgba?\([^)]*\) 0px 0px 0px 2px inset, /);
    await page.keyboard.press("PageDown");
    await page.waitForFunction(
      () => (window as unknown as { view: { lead: HTMLElement } }).view.lead.scrollTop > 0,
      undefined,
      { timeout: 2000 },
    );
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent),
      "Ask about the map",
      "Tab moves from the words to the choices",
    );

    // A pointer's focus on the words draws no ring.
    await page.mouse.click(60, 40);
    const pointed = await page.evaluate(() => {
      const { lead } = (window as unknown as { view: { lead: HTMLElement } }).view;
      const style = getComputedStyle(lead);
      return {
        focused: document.activeElement === lead,
        outline: style.outlineStyle,
        shadow: getComputedStyle(lead, "::before").boxShadow,
      };
    });
    assert.deepEqual(pointed, { focused: true, outline: "none", shadow: "none" });

    // A page whose words fit drops the reserve and the tab stop.
    const short = await page.evaluate(() => {
      const { layout, view } = window as unknown as {
        layout: () => { lead: Column };
        view: { words: HTMLElement };
      };
      view.words.textContent = "Fair winds.";
      return layout().lead;
    });
    assert.deepEqual(short, { marked: false, paddingRight: "0px", tabIndex: null });
    console.log(JSON.stringify({ browser: browser.version(), keyed, long, short }, null, 1));
    console.log("PASS dialogue scroll column: reserve, tab stop, keyboard scroll and focus ring");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
