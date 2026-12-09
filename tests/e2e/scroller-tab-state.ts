// Run node tests/e2e/scroller-tab-state.ts in the stock Playwright container. In Chromium,
// Firefox and WebKit it binds a ring room scroller (bindScroller) while it is empty and detached,
// as a game page's list is, then appends rows taller than it and attaches it under a dialog that
// is inert until its art paints. The rows are in the Tab order, so the scroller takes
// tabindex -1 and keeps it once the dialog is accepted. Rows then leave the Tab order (a negative
// tabindex, disabled, an inert wrapper) and come back, and the scroller takes 0 while none is in
// it and -1 again after. Tab from the control before it lands on its first row and Shift+Tab
// from its first row leaves it, never stopping on the scroller, while a text-only scroller after
// it keeps its own stop.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { chromium, firefox, webkit } from "playwright-core";
import { createServer } from "vite";

const ROWS = 6;

const markup = `<!doctype html>
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
  <style>
    body { margin: 0; font: 400 16px/20px "Liberation Sans", sans-serif; }
    #root { position: absolute; inset: 0; --ui-unit: 2;
      --ui-focus-ring-1-colour: #ff0000; --ui-focus-ring-1-width: 2; }
    #before { position: absolute; left: 320px; top: 20px; }
    #dialog { position: absolute; left: 40px; top: 40px; width: 240px; height: 200px; }
    #rows { position: absolute; inset: 0; overflow: auto; scrollbar-width: none; }
    #rows::-webkit-scrollbar { display: none; }
    .fixture-row { display: block; width: 100%; height: 60px; margin: 0 0 8px; }
    #words { position: absolute; left: 320px; top: 100px; width: 140px; height: 100px;
      overflow: auto; }
  </style>
  <main id="root">
    <button id="before" type="button">Before</button>
    <div id="words"></div>
  </main>`;

type Fixture = Window & {
  fixture: { tabIndex: () => { rows: string | null; words: string | null } };
};

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

const results: Record<string, unknown> = {};
try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  // Each browser runs after the last, so their pages never share the server's first transforms.
  for (const [name, type] of [
    ["chromium", chromium],
    ["firefox", firefox],
    ["webkit", webkit],
  ] as const) {
    // eslint-disable-next-line no-await-in-loop
    const browser = await type.launch(
      name === "chromium" ? { args: ["--disable-dev-shm-usage"], channel: "chromium" } : {},
    );
    try {
      // eslint-disable-next-line no-await-in-loop
      const page = await browser.newPage({ viewport: { height: 320, width: 480 } });
      // eslint-disable-next-line no-await-in-loop
      await page.route(origin, (route) =>
        route.fulfill({ body: markup, contentType: "text/html" }),
      );
      // eslint-disable-next-line no-await-in-loop
      await page.goto(origin);
      const tabIndex = () => page.evaluate(() => (window as unknown as Fixture).fixture.tabIndex());
      // The scroller's tabindex once the observers have delivered the last change.
      const settled = async (rows: string, how: string) => {
        await page
          .waitForFunction(
            (expected) => (window as unknown as Fixture).fixture.tabIndex().rows === expected,
            rows,
            { timeout: 2000 },
          )
          .catch(() => undefined);
        assert.deepEqual(await tabIndex(), { rows, words: "0" }, `${name}: ${how}`);
      };
      // eslint-disable-next-line no-await-in-loop
      await page.evaluate(async (count) => {
        const scrollerPath = "/src/web/ui/dom/controls/scroller.ts";
        const { bindScroller } = (await import(
          scrollerPath
        )) as typeof import("../../src/web/ui/dom/controls/scroller.ts");
        const dialog = document.createElement("div");
        dialog.id = "dialog";
        const rows = document.createElement("div");
        rows.id = "rows";
        rows.setAttribute("role", "region");
        // Bound empty and detached, before its rows exist.
        bindScroller({ ringRoom: true }, rows);
        const content = document.createElement("div");
        rows.append(content);
        content.append(
          ...Array.from({ length: count }, (_, index) => {
            const row = document.createElement("button");
            row.type = "button";
            row.className = "ui-control-button fixture-row";
            row.textContent = `Row ${index + 1}`;
            return row;
          }),
        );
        dialog.append(rows);
        const root = document.getElementById("root")!;
        root.insertBefore(dialog, document.getElementById("words"));
        // Inert until its art paints, in the same task as the attach.
        dialog.inert = true;
        const words = document.getElementById("words")!;
        words.textContent = "A column of words taller than its box. ".repeat(12);
        bindScroller({}, words);
        (window as unknown as Fixture).fixture = {
          tabIndex: () => ({
            rows: rows.getAttribute("tabindex"),
            words: words.getAttribute("tabindex"),
          }),
        };
      }, ROWS);
      // eslint-disable-next-line no-await-in-loop
      await settled("-1", "rows in the Tab order under an inert dialog keep the scroller at -1");
      // eslint-disable-next-line no-await-in-loop
      await page.evaluate(() => {
        document.getElementById("dialog")!.inert = false;
      });
      // eslint-disable-next-line no-await-in-loop
      await settled("-1", "the dialog accepted keeps the scroller at -1");
      const rowsSelector = "#rows button";
      // eslint-disable-next-line no-await-in-loop
      await page.$$eval(rowsSelector, (buttons) => {
        for (const button of buttons) {
          button.tabIndex = -1;
        }
      });
      // eslint-disable-next-line no-await-in-loop
      await settled("0", "rows at tabindex -1 give the scroller its own stop");
      // eslint-disable-next-line no-await-in-loop
      await page.$$eval(rowsSelector, (buttons) => {
        for (const button of buttons as HTMLButtonElement[]) {
          button.disabled = true;
          button.removeAttribute("tabindex");
        }
      });
      // eslint-disable-next-line no-await-in-loop
      await settled("0", "disabled rows give the scroller its own stop");
      // eslint-disable-next-line no-await-in-loop
      await page.evaluate(() => {
        (document.querySelector("#rows > div") as HTMLElement).inert = true;
      });
      // eslint-disable-next-line no-await-in-loop
      await page.$$eval(rowsSelector, (buttons) => {
        for (const button of buttons as HTMLButtonElement[]) {
          button.disabled = false;
        }
      });
      // eslint-disable-next-line no-await-in-loop
      await settled("0", "rows in an inert wrapper give the scroller its own stop");
      // eslint-disable-next-line no-await-in-loop
      await page.evaluate(() => {
        (document.querySelector("#rows > div") as HTMLElement).inert = false;
      });
      // eslint-disable-next-line no-await-in-loop
      await settled("-1", "rows back in the Tab order take the scroller out of it again");

      const activeText = () =>
        page.evaluate(() => {
          const active = document.activeElement as HTMLElement | null;
          return active?.id === "" ? (active.textContent ?? "") : (active?.id ?? "");
        });
      // eslint-disable-next-line no-await-in-loop
      await page.focus("#before");
      const order: string[] = [];
      for (let step = 0; step <= ROWS; step += 1) {
        // eslint-disable-next-line no-await-in-loop
        await page.keyboard.press("Tab");
        // eslint-disable-next-line no-await-in-loop
        order.push(await activeText());
      }
      assert.deepEqual(
        order,
        [...Array.from({ length: ROWS }, (_, index) => `Row ${index + 1}`), "words"],
        `${name}: Tab runs the rows past no stop of the scroller's, then the text-only scroller`,
      );
      // eslint-disable-next-line no-await-in-loop
      await page.focus("#rows button");
      // eslint-disable-next-line no-await-in-loop
      await page.keyboard.press("Shift+Tab");
      // eslint-disable-next-line no-await-in-loop
      assert.equal(await activeText(), "before", `${name}: Shift+Tab skips the scroller`);
      results[name] = { browser: browser.version(), order };
    } finally {
      // eslint-disable-next-line no-await-in-loop
      await browser.close();
    }
  }
  console.log(JSON.stringify(results, null, 1));
  console.log(
    "PASS scroller tab state: rows that enter the Tab order after the bind keep the scroller " +
      "at -1 and Tab skips it, a text-only scroller keeps its stop, in Chromium, Firefox and " +
      "WebKit",
  );
} finally {
  await server.close();
}
