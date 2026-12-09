// Run node tests/e2e/scroller-ring-room.ts in the stock Playwright container, with /outputs
// mounted for its screenshots. In Chromium, Firefox and WebKit it binds a scroller with ring
// room (bindScroller ringRoom) at --ui-unit 2 and a focus ring 3 base px deep, placed at a view
// box and holding rows taller than it, flush with its content's edges. Its first row sits at the
// view, its box grows outward by the ring's depth, and each row that Tab, Shift+Tab or a script's
// focus after a key (focusTarget) brings into view shows its whole outside ring inside the
// scroller's clip. The scroller takes tabindex -1, so Tab from the control before it lands on its
// first row, never on the scroller itself, and a text-only scroller after it takes tabindex 0 and
// its own tab stop. A pointer's press on the scroller's room focuses it and draws no ring. A game
// scroller placed by its insets, with its own padding and box-sizing rule and the same padding as
// --ui-scroll-padding, keeps its content box when ring room is added: the Kit's padding (the
// room plus the game's) and content-box sizing win, and the box grows outward by the room.
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import { chromium, firefox, webkit } from "playwright-core";
import { createServer } from "vite";

const VIEW = { height: 200, left: 40, top: 40, width: 240 };
const ROWS = 8;
// Bands of 2 and 1 base px at --ui-unit 2.
const DEPTH = 6;
// The game panel's own padding.
const PADDING = 10;

const markup = `<!doctype html>
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
  <style>
    body { margin: 0; background: #000000; font: 400 16px/20px "Liberation Sans", sans-serif; }
    #root { position: absolute; inset: 0; --ui-unit: 2;
      --ui-focus-ring-1-colour: #ff0000; --ui-focus-ring-1-width: 2;
      --ui-focus-ring-2-colour: #ffff00; --ui-focus-ring-2-width: 1; }
    #view { position: absolute; left: ${VIEW.left}px; top: ${VIEW.top}px;
      width: ${VIEW.width}px; height: ${VIEW.height}px; outline: 1px dashed #808080; }
    #rows { position: absolute; left: ${VIEW.left}px; top: ${VIEW.top}px;
      width: ${VIEW.width}px; height: ${VIEW.height}px; overflow: auto; scrollbar-width: none;
      background: #17203a; }
    #rows::-webkit-scrollbar { display: none; }
    .fixture-row { display: block; box-sizing: border-box; width: 100%; height: 60px;
      margin: 0 0 8px; padding: 0; border: 0; border-radius: 0; background: #0000ff;
      color: #ffffff; }
    .fixture-row:last-child { margin-bottom: 0; }
    #before { position: absolute; left: 320px; top: 40px; }
    #words { position: absolute; left: 320px; top: 100px; width: 140px; height: 100px;
      overflow: auto; color: #ffffff; }
    .game-panel { position: absolute; left: 320px; top: 220px; right: 20px; bottom: 20px;
      box-sizing: border-box; padding: ${PADDING}px; --ui-scroll-padding: ${PADDING}px;
      overflow: auto; scrollbar-width: none; color: #ffffff; }
    .game-panel::-webkit-scrollbar { display: none; }
  </style>
  <main id="root">
    <button id="before" type="button">Before</button>
    <div id="view"></div>
    <div id="rows"></div>
    <div id="words"></div>
    <div class="game-panel" id="panel"></div>
  </main>`;

interface Shown {
  readonly label: string;
  readonly ring: { bottom: number; left: number; right: number; top: number };
  readonly clip: { bottom: number; left: number; right: number; top: number };
  readonly whole: boolean;
}

type Fixture = Window & {
  fixture: { focus: (index: number) => void; shown: (depth: number) => Shown };
};

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const outputs = existsSync("/outputs") ? join("/outputs", "scroller-ring-room") : undefined;
if (outputs !== undefined) {
  mkdirSync(outputs, { recursive: true });
}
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
      // eslint-disable-next-line no-await-in-loop
      const placed = await page.evaluate(async (count) => {
        const scrollerPath = "/src/web/ui/dom/controls/scroller.ts";
        const { bindScroller } = (await import(
          scrollerPath
        )) as typeof import("../../src/web/ui/dom/controls/scroller.ts");
        const focusPath = "/src/web/ui/dom/focusModality.ts";
        const { focusTarget, trackInputModality } = (await import(
          focusPath
        )) as typeof import("../../src/web/ui/dom/focusModality.ts");
        trackInputModality(document);
        const rows = document.getElementById("rows")!;
        rows.append(
          ...Array.from({ length: count }, (_, index) => {
            const row = document.createElement("button");
            row.type = "button";
            row.className = "ui-control-button fixture-row";
            row.textContent = `Row ${index + 1}`;
            return row;
          }),
        );
        const scrolls = bindScroller({ ringRoom: true }, rows).fit();
        const words = document.getElementById("words")!;
        words.textContent = "A column of words taller than its box. ".repeat(12);
        const wordsScroll = bindScroller({}, words).fit();
        const buttons = [...rows.querySelectorAll<HTMLElement>("button")];
        (window as unknown as Fixture).fixture = {
          focus: (index) => focusTarget(buttons[index]!),
          shown: (depth) => {
            const focused = document.activeElement as HTMLElement;
            const box = focused.getBoundingClientRect();
            const ring = {
              bottom: box.bottom + depth,
              left: box.left - depth,
              right: box.right + depth,
              top: box.top - depth,
            };
            // The scroller has no border, so its clip is its border box.
            const edge = rows.getBoundingClientRect();
            const clip = {
              bottom: edge.bottom,
              left: edge.left,
              right: edge.right,
              top: edge.top,
            };
            const whole =
              ring.top >= clip.top - 0.5 &&
              ring.bottom <= clip.bottom + 0.5 &&
              ring.left >= clip.left - 0.5 &&
              ring.right <= clip.right + 0.5;
            return { clip, label: focused.textContent ?? "", ring, whole };
          },
        };
        const edge = rows.getBoundingClientRect();
        const first = buttons[0]!.getBoundingClientRect();
        return {
          box: { height: edge.height, left: edge.left, top: edge.top, width: edge.width },
          first: { left: first.left, top: first.top, width: first.width },
          scrolls,
          tabIndex: { rows: rows.getAttribute("tabindex"), words: words.getAttribute("tabindex") },
          wordsScroll,
        };
      }, ROWS);
      assert.deepEqual(
        placed,
        {
          box: {
            height: VIEW.height + 2 * DEPTH,
            left: VIEW.left - DEPTH,
            top: VIEW.top - DEPTH,
            width: VIEW.width + 2 * DEPTH,
          },
          first: { left: VIEW.left, top: VIEW.top, width: VIEW.width },
          scrolls: true,
          tabIndex: { rows: "-1", words: "0" },
          wordsScroll: true,
        },
        `${name}: the content box stays at the view and the box grows by the ring`,
      );

      // A game panel with its own padding and box-sizing adopts ring room without moving its
      // content box; its box grows outward by the room.
      // eslint-disable-next-line no-await-in-loop
      const panel = await page.evaluate(async () => {
        const scrollerPath = "/src/web/ui/dom/controls/scroller.ts";
        const { markScroller } = (await import(
          scrollerPath
        )) as typeof import("../../src/web/ui/dom/controls/scroller.ts");
        const element = document.getElementById("panel")!;
        element.textContent = "A panel of words taller than its box. ".repeat(12);
        const measure = () => {
          const style = getComputedStyle(element);
          const edge = element.getBoundingClientRect();
          const px = (value: string) => Number.parseFloat(value);
          const padding = [
            style.paddingTop,
            style.paddingRight,
            style.paddingBottom,
            style.paddingLeft,
          ].map(px);
          return {
            border: { bottom: edge.bottom, left: edge.left, right: edge.right, top: edge.top },
            boxSizing: style.boxSizing,
            content: {
              bottom: edge.bottom - padding[2]!,
              left: edge.left + padding[3]!,
              right: edge.right - padding[1]!,
              top: edge.top + padding[0]!,
            },
            padding,
          };
        };
        const ownScrolls = markScroller({}, element);
        const own = { ...measure(), scrolls: ownScrolls };
        const roomScrolls = markScroller({ ringRoom: true }, element);
        return { own, room: { ...measure(), scrolls: roomScrolls } };
      });
      const grown = (box: Shown["clip"], by: number) => ({
        bottom: box.bottom + by,
        left: box.left - by,
        right: box.right + by,
        top: box.top - by,
      });
      assert.deepEqual(
        panel.own,
        {
          border: { bottom: 300, left: 320, right: 460, top: 220 },
          boxSizing: "border-box",
          content: grown({ bottom: 300, left: 320, right: 460, top: 220 }, -PADDING),
          padding: [PADDING, PADDING, PADDING, PADDING],
          scrolls: true,
        },
        `${name}: the game panel without ring room`,
      );
      assert.deepEqual(
        panel.room,
        {
          border: grown(panel.own.border, DEPTH),
          boxSizing: "content-box",
          content: panel.own.content,
          padding: Array.from({ length: 4 }, () => PADDING + DEPTH),
          scrolls: true,
        },
        `${name}: ring room keeps the panel's content box and grows its box by the room`,
      );

      const steps: { how: string; shown: Shown }[] = [];
      const record = async (how: string, label: string, shot?: string) => {
        await page.waitForTimeout(80);
        const shown = await page.evaluate(
          (depth) => (window as unknown as Fixture).fixture.shown(depth),
          DEPTH,
        );
        assert.equal(shown.label, label, `${name} ${how}`);
        assert(
          shown.whole,
          `${name} ${how}: ${label}'s ring is whole inside the clip ${JSON.stringify(shown)}`,
        );
        steps.push({ how, shown });
        if (shot !== undefined && outputs !== undefined) {
          await page.screenshot({
            clip: { height: 260, width: 320, x: 0, y: 10 },
            path: join(outputs, `${name}-${shot}.png`),
          });
        }
      };
      const activeId = () => page.evaluate(() => document.activeElement?.id ?? "");
      // eslint-disable-next-line no-await-in-loop
      await page.focus("#before");
      // Tab from Before runs the rows in order, the first Tab landing on Row 1, not the scroller.
      for (let row = 1; row <= ROWS; row += 1) {
        // eslint-disable-next-line no-await-in-loop
        await page.keyboard.press("Tab");
        const shot = row === 1 ? "tab-first" : row === ROWS / 2 ? "tab-middle" : undefined;
        // eslint-disable-next-line no-await-in-loop
        await record("Tab", `Row ${row}`, row === ROWS ? "tab-last" : shot);
      }
      // Past the last row, the text-only scroller takes its own stop.
      // eslint-disable-next-line no-await-in-loop
      await page.keyboard.press("Tab");
      // eslint-disable-next-line no-await-in-loop
      assert.equal(await activeId(), "words", `${name}: Tab reaches the text-only scroller`);
      // Shift+Tab runs the rows back up.
      for (let row = ROWS; row >= 1; row -= 1) {
        // eslint-disable-next-line no-await-in-loop
        await page.keyboard.press("Shift+Tab");
        // eslint-disable-next-line no-await-in-loop
        await record("Shift+Tab", `Row ${row}`, row === 1 ? "back-first" : undefined);
      }
      // A game's focus after a key: last, middle, then first.
      for (const [row, shot] of [
        [ROWS, "script-last"],
        [ROWS / 2, "script-middle"],
        [1, "script-first"],
      ] as const) {
        // eslint-disable-next-line no-await-in-loop
        await page.evaluate(
          (index) => (window as unknown as Fixture).fixture.focus(index),
          row - 1,
        );
        // eslint-disable-next-line no-await-in-loop
        await record("focusTarget", `Row ${row}`, shot);
      }
      // eslint-disable-next-line no-await-in-loop
      const visible = await page.evaluate(() => document.activeElement!.matches(":focus-visible"));
      assert(visible, `${name}: the script's focus after a key shows the ring`);
      // Shift+Tab from Row 1 leaves the rows for Before, past no stop of the scroller's.
      // eslint-disable-next-line no-await-in-loop
      await page.keyboard.press("Shift+Tab");
      // eslint-disable-next-line no-await-in-loop
      assert.equal(await activeId(), "before", `${name}: Shift+Tab skips the scroller`);
      // A pointer's press on the ring room beside a row focuses the scroller and draws no ring.
      // eslint-disable-next-line no-await-in-loop
      await page.mouse.click(VIEW.left - DEPTH / 2, VIEW.top + VIEW.height / 2);
      // eslint-disable-next-line no-await-in-loop
      const pressed = await page.evaluate(() => {
        const rows = document.getElementById("rows")!;
        const style = getComputedStyle(rows);
        return {
          active: document.activeElement?.id ?? "",
          boxShadow: getComputedStyle(rows, "::before").boxShadow,
          outlineStyle: style.outlineStyle,
          visible: rows.matches(":focus-visible"),
        };
      });
      assert.deepEqual(
        pressed,
        { active: "rows", boxShadow: "none", outlineStyle: "none", visible: false },
        `${name}: a pointer's focus on the scroller draws no ring`,
      );
      results[name] = {
        browser: browser.version(),
        panel,
        placed,
        pressed,
        steps: steps.length,
        tight: steps
          .map(({ how, shown }) => ({
            how,
            label: shown.label,
            slack: Math.min(shown.ring.top - shown.clip.top, shown.clip.bottom - shown.ring.bottom),
          }))
          .filter(({ slack }) => slack < 1),
      };
    } finally {
      // eslint-disable-next-line no-await-in-loop
      await browser.close();
    }
  }
  console.log(JSON.stringify(results, null, 1));
  console.log(
    "PASS scroller ring room: content at the view, whole outside ring on Tab, Shift+Tab and " +
      "focusTarget, a game panel's padding kept, in Chromium, Firefox and WebKit",
  );
} finally {
  await server.close();
}
