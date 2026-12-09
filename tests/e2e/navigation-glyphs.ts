// Run node tests/e2e/navigation-glyphs.ts in the stock Playwright container. A navigation disc
// (Chibi's 35 base px face, 21 base px icon at --ui-unit 2) and a navigation button, each holding
// the Kit's exit, menu and pause control glyphs, show only the current mode's SVG glyph, filling
// the disc's icon box or the button's content slot, in every mode. Without navigationControl.css
// every glyph renders, stacked down past the icon box. Screenshots go to /outputs when it is
// mounted.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

const MODES = ["exit", "menu", "pause"] as const;
const UNIT = 2;
const ICON = 21;
const SLOT = 20;

const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/hudDisc.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/navigationControl.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <main id="hud"></main>`;
const fixtureCss = `
  body { margin: 0; background: #1d2b53; color: #fff1e8; }
  #hud { display: flex; gap: 24px; padding: 24px; --ui-unit: ${UNIT}; }
  .fixture-disc { --ui-hud-disc-fill: #1d2b53; --ui-hud-disc-ink: #fff1e8; }
  .fixture-button { display: block; padding: 8px; border: 0; background: #7e2553; color: #fff1e8; }
  .fixture-slot { display: block; width: ${SLOT * UNIT}px; height: ${SLOT * UNIT}px; }
`;

interface Glyph {
  readonly mode: string;
  readonly display: string;
  readonly height: number;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

interface Control {
  readonly box: { height: number; width: number; x: number; y: number };
  readonly glyphs: readonly Glyph[];
}

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

// Each control's icon box (the disc's icon box, the button's content slot) and its glyphs.
const measure = (page: Page) =>
  page.evaluate(() => {
    const rect = (element: Element) => {
      const { height, width, x, y } = element.getBoundingClientRect();
      return { height, width, x, y };
    };
    const control = (id: string, box: string): Control => {
      const element = document.getElementById(id)!;
      return {
        box: rect(element.querySelector(box)!),
        glyphs: [...element.querySelectorAll("svg")].map((svg) => ({
          display: getComputedStyle(svg).display,
          mode: svg.getAttribute("data-ui-navigation-glyph")!,
          ...rect(svg),
        })),
      };
    };
    return {
      button: control("button", ".fixture-slot"),
      disc: control("disc", ".ui-hud-disc-icon"),
    };
  });

const shown = (control: Control) => control.glyphs.filter(({ display }) => display !== "none");

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ viewport: { height: 160, width: 320 } });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.route(`${origin}fixture.css`, (route) =>
      route.fulfill({ body: fixtureCss, contentType: "text/css" }),
    );
    await page.goto(origin);
    await page.evaluate(
      async ({ ICON, MODES }) => {
        const navigationPath = "/src/web/ui/dom/controls/navigationControl.ts";
        const { createNavigationButton, createNavigationDisc } = (await import(
          navigationPath
        )) as typeof import("../../src/web/ui/dom/controls/navigationControl.ts");
        const glyphPath = "/src/web/ui/dom/controls/controlGlyph.ts";
        const { createControlGlyph } = (await import(
          glyphPath
        )) as typeof import("../../src/web/ui/dom/controls/controlGlyph.ts");
        const looks = () =>
          Object.fromEntries(
            MODES.map((mode) => [mode, { glyph: createControlGlyph(document, mode), name: mode }]),
          );
        const rule = { holdMs: 10_000, slopPx: 8 };
        const disc = createNavigationDisc(document, {
          className: "fixture-disc",
          getAction: () => ({ activate: () => {} }),
          looks: looks(),
          mode: "pause",
          reducedMotion: () => true,
          rule,
          size: "chibi",
          sizes: { chibi: { face: 35, icon: ICON } },
        });
        disc.element.id = "disc";
        const button = createNavigationButton(document, {
          appearance: {
            className: "fixture-button",
            contentClassName: "fixture-slot",
            layout: "caller",
            role: "navigation",
          },
          getAction: () => ({ activate: () => {} }),
          looks: looks(),
          mode: "pause",
          rule,
        });
        button.element.id = "button";
        document.getElementById("hud")!.append(disc.element, button.element);
        Object.assign(window, {
          setMode(mode: (typeof MODES)[number]) {
            disc.setMode(mode);
            button.setMode(mode);
          },
        });
      },
      { ICON, MODES },
    );
    const results: Record<string, unknown> = {};
    const screenshot = async (name: string) => {
      const png = await page.locator("#hud").screenshot();
      if (existsSync("/outputs")) {
        writeFileSync(join("/outputs", `navigation-glyphs-${name}.png`), png);
      }
    };

    // 1. Each mode shows its one glyph, filling the icon box, on the disc and the button.
    for (const mode of MODES) {
      // eslint-disable-next-line no-await-in-loop
      await page.evaluate((mode) => {
        (Reflect.get(window, "setMode") as (mode: string) => void)(mode);
      }, mode);
      // eslint-disable-next-line no-await-in-loop
      const { button, disc } = await measure(page);
      assert.equal(disc.box.width, ICON * UNIT, "the disc's icon box");
      assert.equal(button.box.width, SLOT * UNIT, "the button's content slot");
      for (const [name, control] of Object.entries({ button, disc })) {
        assert.equal(control.glyphs.length, MODES.length, `${name} keeps every glyph element`);
        const [glyph, ...others] = shown(control);
        assert.deepEqual(others, [], `${name} ${mode}: one glyph shows`);
        assert(glyph !== undefined, `${name} ${mode}: a glyph shows`);
        assert.equal(glyph.mode, mode, `${name} ${mode}: the current mode's glyph shows`);
        assert.equal(glyph.display, "block", `${name} ${mode}`);
        const { height, width, x, y } = glyph;
        assert.deepEqual(
          { height, width, x, y },
          control.box,
          `${name} ${mode}: the glyph fills the icon box`,
        );
      }
      // eslint-disable-next-line no-await-in-loop
      await screenshot(mode);
      results[mode] = { button: shown(button), disc: shown(disc) };
    }

    // 2. Without the stylesheet every SVG glyph renders, the [hidden] attribute notwithstanding.
    await page.evaluate(() => {
      for (const sheet of document.styleSheets) {
        if (sheet.href?.includes("navigationControl.css") === true) {
          sheet.disabled = true;
        }
      }
    });
    const bare = await measure(page);
    await screenshot("without-stylesheet");
    for (const [name, control] of Object.entries(bare)) {
      assert.equal(shown(control).length, MODES.length, `${name} without the stylesheet`);
      const { box } = control;
      assert(
        control.glyphs.some(({ y }) => y >= box.y + box.height),
        `${name} without the stylesheet: a glyph renders past the icon box`,
      );
    }
    results.withoutStylesheet = bare;
    console.log(JSON.stringify({ browser: browser.version(), results }, null, 1));
    console.log(
      `PASS navigation glyphs: ${MODES.length} modes on a disc and a button, and the unstyled failure`,
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
