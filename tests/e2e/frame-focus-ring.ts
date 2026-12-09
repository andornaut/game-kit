// Run node tests/e2e/frame-focus-ring.ts in the stock Playwright container. A button frame that is
// its button's face, with a frame width that differs by side (4px 2px 6px 2px) and one even width
// (3px), draws the focus ring outside its edge on all four sides, square and rounded: the ring's
// bands sit just past each side's border, the border stays uncovered, and nothing is painted
// beyond the ring. The ring takes the face's border radius.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

const markup = `<!doctype html>
  <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/buttonFrame.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <main id="root">
    <button id="uneven" class="ui-standard-button" type="button">
      <span class="ui-button-face ui-button-frame fixture-uneven">Go</span>
    </button>
    <button id="even" class="ui-standard-button" type="button">
      <span class="ui-button-face ui-button-frame fixture-even">Go</span>
    </button>
    <button id="rounded" class="ui-standard-button" type="button">
      <span class="ui-button-face ui-button-frame fixture-uneven fixture-rounded">Go</span>
    </button>
  </main>`;
// A 2 px red ring band on black, around green borders with a blue inside.
const fixtureCss = `
  body { margin: 0; background: #000000; }
  #root { display: flex; gap: 24px; padding: 16px; --ui-unit: 1;
    --ui-focus-ring-1-colour: #ff0000; --ui-focus-ring-1-width: 2; }
  button { padding: 0; border: 0; background: none; color: transparent; font-size: 1px; }
  .ui-button-face { display: block; width: 60px; height: 30px; border-color: #00ff00;
    background-color: #0000ff; }
  .fixture-uneven { --ui-button-frame-width: 4px 2px 6px 2px; --ui-button-frame-width-top: 4px;
    --ui-button-frame-width-right: 2px; --ui-button-frame-width-bottom: 6px;
    --ui-button-frame-width-left: 2px; }
  .fixture-even { --ui-button-frame-width: 3px; }
  .fixture-rounded { border-radius: 8px; }
`;
const csp = "default-src 'self'; style-src 'self'; style-src-attr 'none'";
const RING = 2;
const [red, green, blue, black] = ["255,0,0", "0,255,0", "0,0,255", "0,0,0"];

interface Edges {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const save = (page: Page, name: string) =>
  existsSync("/outputs") ? page.screenshot({ path: join("/outputs", `${name}.png`) }) : undefined;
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
    const page = await browser.newPage({ viewport: { height: 120, width: 320 } });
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
    const decoder = await browser.newPage();
    // The page's pixels at points, as r,g,b.
    const pixels = async (points: readonly (readonly [number, number])[]) =>
      decoder.evaluate(
        async ({ data, points }) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d")!;
          context.drawImage(image, 0, 0);
          return points.map(([x, y]) => {
            const [r, g, b] = context.getImageData(x, y, 1, 1).data;
            return `${r},${g},${b}`;
          });
        },
        { data: (await page.screenshot({ animations: "disabled" })).toString("base64"), points },
      );
    // The focused face's box, border widths, ring offsets and radii.
    const face = (id: string) =>
      page.locator(`#${id} > .ui-button-face`).evaluate((element) => {
        const style = getComputedStyle(element);
        const after = getComputedStyle(element, "::after");
        const { height, width, x, y } = element.getBoundingClientRect();
        const px = (value: string) => Number.parseFloat(value);
        return {
          border: {
            bottom: px(style.borderBottomWidth),
            left: px(style.borderLeftWidth),
            right: px(style.borderRightWidth),
            top: px(style.borderTopWidth),
          },
          box: { height, width, x, y },
          radius: [style.borderTopLeftRadius, after.borderTopLeftRadius],
          ring: {
            bottom: -px(after.bottom),
            left: -px(after.left),
            right: -px(after.right),
            top: -px(after.top),
          },
        };
      });
    // Along each side's centre line, from inside out: the border's inner and outer pixels, the
    // ring's two bands and the background beyond.
    const sides = async (id: string) => {
      const { border, box } = await face(id);
      const [x, y] = [Math.round(box.x), Math.round(box.y)];
      const [right, bottom] = [x + Math.round(box.width) - 1, y + Math.round(box.height) - 1];
      const [cx, cy] = [Math.floor(x + box.width / 2), Math.floor(y + box.height / 2)];
      const steps = [1, RING, RING + 1];
      const columns = (ys: number[]) => ys.map((row) => [cx, row] as const);
      const rows = (xs: number[]) => xs.map((column) => [column, cy] as const);
      return {
        bottom: await pixels(
          columns([bottom - border.bottom + 1, bottom, ...steps.map((step) => bottom + step)]),
        ),
        left: await pixels(rows([x + border.left - 1, x, ...steps.map((step) => x - step)])),
        right: await pixels(
          rows([right - border.right + 1, right, ...steps.map((step) => right + step)]),
        ),
        top: await pixels(columns([y + border.top - 1, y, ...steps.map((step) => y - step)])),
      };
    };
    await page.goto(origin);
    const expectRing = async (id: string, edges: Edges, square: boolean) => {
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => document.activeElement?.id), id);
      const { border, radius, ring } = await face(id);
      assert.deepEqual(border, edges, `${id} border`);
      // Each side of the ring starts at that side's border edge.
      assert.deepEqual(ring, edges, `${id} ring offsets`);
      // The ring takes the face's radius.
      assert.equal(radius[1], radius[0], `${id} radius`);
      assert.equal(radius[0], square ? "0px" : "8px");
      const found = await sides(id);
      console.log(JSON.stringify({ id, ...found }));
      // A rounded face's centre lines are clear of its corners, so every face reads the same.
      for (const side of ["top", "right", "bottom", "left"] as const) {
        assert.deepEqual(found[side], [green, green, red, red, black], `${id} ${side}`);
      }
      await save(page, `frame-focus-ring-${id}`);
    };
    await expectRing("uneven", { bottom: 6, left: 2, right: 2, top: 4 }, true);
    await expectRing("even", { bottom: 3, left: 3, right: 3, top: 3 }, true);
    await expectRing("rounded", { bottom: 6, left: 2, right: 2, top: 4 }, false);
    // Inside the face, blue, so the ring covers none of it.
    const { box } = await face("rounded");
    assert.deepEqual(await pixels([[box.x + 30, box.y + 15]]), [blue]);
    await decoder.close();
    console.log("PASS a button frame's focus ring surrounds its edge on every side");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
