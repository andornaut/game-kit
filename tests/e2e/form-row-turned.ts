// Run node tests/e2e/form-row-turned.ts in the stock Playwright container. Measures a form row's
// paint and a press context's clamps on a touch page under frameTurnLandscapeGame.css, unturned
// at 844x390 and turned at 390x844, where <body> is drawn on its side and the rows' drawn boxes
// swap their width and height. The frame-axes measurements must match.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/actionGroup.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/formRow.css?direct">
  <link rel="stylesheet" href="/src/web/view/frameTurnLandscapeGame.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <main id="root"></main>`;
const fixtureCss = `
  body { margin: 0; font: 16px/20px "Liberation Sans", sans-serif; }
  #root { width: 360px; --ui-unit: 2; }
  .ui-form-row-label, .ui-form-row-note, .ui-form-row-state { font-size: 10px; line-height: 16px; }
  .ui-switch { background: #808080; }
  .ui-action { box-sizing: border-box; width: 120px; height: 96px; padding: 0; border: 0; }
`;
const csp = "default-src 'self'; style-src 'self'; style-src-attr 'none'";

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

const measure = (page: Page) =>
  page.evaluate(async () => {
    const rowPath = "/src/web/ui/dom/controls/formRow.ts";
    const inkPath = "/src/web/ui/dom/controls/formRowInk.ts";
    const groupPath = "/src/web/ui/dom/controls/actionGroup.ts";
    const axesPath = "/src/web/view/dom/frameAxes.ts";
    const { createFormRow, createFormRows } = (await import(
      rowPath
    )) as typeof import("../../src/web/ui/dom/controls/formRow.ts");
    const { measureFormRowPaint } = (await import(
      inkPath
    )) as typeof import("../../src/web/ui/dom/controls/formRowInk.ts");
    const { createActionGroup, createPressContext } = (await import(
      groupPath
    )) as typeof import("../../src/web/ui/dom/controls/actionGroup.ts");
    const { frameBox, readFrameAxes } = (await import(
      axesPath
    )) as typeof import("../../src/web/view/dom/frameAxes.ts");
    const root = document.querySelector<HTMLElement>("#root")!;
    root.replaceChildren();
    const button = (text: string) => {
      const element = document.createElement("button");
      element.textContent = text;
      return element;
    };
    const stack = createActionGroup(document);
    const unlock = button("Unlock");
    stack.element.append(unlock);
    const rows = createFormRows(document, { columnGap: 8, height: 48 });
    const row = createFormRow(document, {
      getAction: () => null,
      getState: () => ({ checked: true, value: "On" }),
      label: "Laser",
      note: ["Level 2", "Needs a mount"],
      rule: { holdMs: 500, slopPx: 5 },
      switch: true,
    });
    rows.element.append(row.element);
    const footer = createActionGroup(document);
    const back = button("Back");
    footer.element.append(back);
    root.append(stack.element, rows.element, footer.element);
    const size = { height: 48, width: 60 };
    stack.arrange({ width: 180 }, [{ element: unlock, role: "secondary", size }]);
    footer.arrange({ width: 180 }, [{ element: back, role: "secondary", size }]);
    const presses = createPressContext(root);
    presses.add(stack);
    presses.add(row.element);
    presses.add(footer);
    presses.apply();
    const outsets = [unlock, back].map((element) =>
      ["top", "bottom"].map((side) => element.style.getPropertyValue(`--ui-action-outset-${side}`)),
    );
    const paint = measureFormRowPaint(
      {
        fontFace: { ascent: 0.905, descent: 0.212 },
        measure: document.createElement("canvas").getContext("2d")!,
        unit: 2,
      },
      row,
    );
    const drawn = row.element.getBoundingClientRect();
    const box = frameBox(readFrameAxes(document), row.element);
    return {
      box: { height: box.height, width: box.width },
      drawn: { height: drawn.height, width: drawn.width },
      outsets,
      paint,
      transform: getComputedStyle(document.body).transform,
    };
  });

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ hasTouch: true });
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
    const at = async (viewport: { height: number; width: number }) => {
      await page.setViewportSize(viewport);
      await page.goto(origin);
      await page.evaluate(() => document.fonts.ready);
      return measure(page);
    };
    const unturned = await at({ height: 390, width: 844 });
    const turned = await at({ height: 844, width: 390 });
    console.log(JSON.stringify({ browser: browser.version(), turned, unturned }, null, 1));
    assert.equal(unturned.transform, "none");
    assert.match(turned.transform, /^matrix\(0, 1, -1, 0,/);
    // Drawn on its side, the row's page box is taller than wide.
    assert.equal(turned.drawn.width, unturned.drawn.height);
    assert.equal(turned.drawn.height, unturned.drawn.width);
    assert.deepEqual(turned.box, unturned.drawn);
    assert(unturned.paint.painted.bottom > unturned.paint.painted.top);
    assert.deepEqual(turned.paint, unturned.paint);
    assert(unturned.outsets.flat().every((outset) => outset !== ""));
    assert.deepEqual(turned.outsets, unturned.outsets);
    console.log("PASS form row paint and press clamps measure in the turned frame's axes");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
