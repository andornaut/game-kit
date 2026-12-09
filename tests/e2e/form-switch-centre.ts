// Run node tests/e2e/form-switch-centre.ts in the stock Playwright container.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { chromium } from "playwright-core";
import { createServer } from "vite";

// A centred state word shares its switch's centre in a flowing and a placed list, with an odd
// spare width in the value column, a word wider than the column, and a right bearing.
const markup = `<!doctype html>
  <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/formRow.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <main id="root"></main>`;
const fixtureCss = `
  body { margin: 0; font: 16px/20px sans-serif; }
  #root { width: 360px; --ui-unit: 2; }
  .ui-switch { background: #808080; }
`;
const csp = "default-src 'self'; style-src 'self'; style-src-attr 'none'";
const WORDS = ["Off", "Shown", "Visible at all times"];

interface Centres {
  column: number;
  switches: number[];
  words: number[];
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
    const page = await browser.newPage({ viewport: { height: 480, width: 400 } });
    await page.route(origin, (route) =>
      route.fulfill({
        body: markup,
        contentType: "text/html",
        headers: { "Content-Security-Policy": csp },
      }),
    );
    await page.route(`${origin}fixture.css`, (route) =>
      route.fulfill({ body: fixtureCss, contentType: "text/css" }),
    );
    // Lays the rows out with the given right bearing, placed through a 1.5x projection or
    // flowing, and returns the value column's, switches' and state words' horizontal centres.
    const centres = (bearing: number, placed: boolean) =>
      page.evaluate(
        async ({ bearing, placed, words }) => {
          const path = "/src/web/ui/dom/controls/formRow.ts";
          const { createFormRow, createFormRows } = (await import(
            path
          )) as typeof import("../../src/web/ui/dom/controls/formRow.ts");
          const root = document.querySelector("#root")!;
          root.replaceChildren();
          // A 32-unit switch in a 51-unit column: 19 spare units, the odd one right.
          const rows = createFormRows(document, {
            columnGap: 4,
            height: 40,
            switch: { height: 16, width: 32 },
            value: { bearing, gap: 4, state: "center", track: 51 },
          });
          const views = words.map((value) =>
            createFormRow(document, {
              getAction: () => null,
              getState: () => ({ checked: false, value }),
              label: "Setting",
              rule: { holdMs: 500, slopPx: 5 },
              switch: true,
            }),
          );
          rows.element.append(...views.map((view) => view.element));
          root.append(rows.element);
          if (placed) {
            const scale = (edge: number) => Math.round(edge * 1.5);
            rows.place({ project: { x: scale, y: scale }, width: 180 }, views);
          }
          const centre = (element: Element) => {
            const { width, x } = element.getBoundingClientRect();
            return x + width / 2;
          };
          return {
            column: centre(views[0]!.value),
            switches: views.map((view) => centre(view.switch!)),
            words: views.map((view) => centre(view.state)),
          };
        },
        { bearing, placed, words: WORDS },
      );
    const check = (name: string, result: Centres, offset: number) => {
      console.log(JSON.stringify({ name, ...result }));
      // Each word's box centres on its switch, moved by half its right bearing.
      assert(
        result.switches.every((centre) => centre < result.column),
        name,
      );
      for (const [index, word] of result.words.entries()) {
        assert(Math.abs(word - result.switches[index]! - offset) < 0.01, `${name} ${index}`);
      }
    };
    await page.goto(origin);
    // Flowing at 2 px a unit: the switch keeps whole units with the odd unit right, half a unit
    // (1 px) left of the column's centre; a 2-unit bearing moves the box 2 px.
    const flowing = await centres(0, false);
    assert(flowing.switches.every((centre) => Math.abs(flowing.column - centre - 1) < 0.01));
    check("flowing", flowing, 0);
    check("flowing bearing", await centres(2, false), 2);
    // Placed at 1.5 px a unit: the switch's placed margins, the bearing projected to 3 px.
    check("placed", await centres(0, true), 0);
    check("placed bearing", await centres(2, true), 1.5);
    console.log("PASS centred state words share their switch's centre");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
