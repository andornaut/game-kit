// Run node tests/e2e/scroller-focus-ring.ts in the stock Playwright container, with /outputs
// mounted for its screenshots. In Chromium, Firefox and WebKit, at --ui-unit 2 with a three-band
// focus ring (red 1, yellow 2 and blue 1 base px), it renders two text columns whose words run
// flush to their edges and are taller than them: a hosted dialogue panel's lead column given ring
// room (markScroller ringRoom), and a game's own scroller without it (bindScroller), and a game's
// panel whose face is a border-image fill inside its own border, with its own padding, in a grid.
// Tab focuses each. The ring room column draws every band in its room around its content box,
// band 1 next to the content, the bands staying put as a key scrolls it, and every pixel of its
// content box is as it was before the focus. The column without ring room draws the bands inside
// its edge, band 1 at the edge, under its words: every text pixel is as it was before the focus.
// The panel draws every band over its face on all four sides inside its border, staying put as a
// key scrolls it, which scrolls it one page and no further, with every text pixel as it was
// before the focus.
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, chromium, firefox, type Page, webkit } from "playwright-core";
import { createServer } from "vite";

const BACKGROUND = "32,40,56";
const FACE = "64,48,96";
// The panel's border, its face's slice, and its own padding.
const BORDER = 6;
const TEXT = "240,232,208";
const [RED, YELLOW, BLUE] = ["255,0,0", "255,255,0", "0,0,255"];
// Bands of 1, 2 and 1 base px at --ui-unit 2.
const BANDS = [2, 4, 2] as const;
const DEPTH = 8;
const WORDS = Array.from(
  { length: 14 },
  (_, line) => `Line ${line + 1} of the harbour master's long account of the tides.`,
).join(" ");

const markup = `<!doctype html>
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/actionGroup.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/dialogs/modalFrame.css?direct">
  <style>
    body { margin: 0; background: rgb(${BACKGROUND}); color: #f0e8d0;
      font: 400 16px/20px "Liberation Sans", sans-serif; }
    #root { position: absolute; inset: 0; --ui-unit: 2;
      --ui-focus-ring-1-colour: #ff0000; --ui-focus-ring-1-width: 1;
      --ui-focus-ring-2-colour: #ffff00; --ui-focus-ring-2-width: 2;
      --ui-focus-ring-3-colour: #0000ff; --ui-focus-ring-3-width: 1; }
    #card { position: absolute; left: 40px; top: 40px; width: 600px; height: 200px; }
    #card .ui-dialogue-panel { height: 100%; }
    #plain { position: absolute; left: 40px; top: 300px; width: 300px; height: 120px;
      overflow-y: auto; }
    .game-panel { position: absolute; left: 380px; top: 300px; box-sizing: border-box;
      width: 280px; height: 120px; padding: 12px; display: grid; overflow-y: auto;
      border: ${BORDER}px solid #000000;
      border-image: linear-gradient(rgb(${FACE}), rgb(${FACE})) ${BORDER} fill / ${BORDER}px; }
    .ui-dialogue-lead, #plain, .game-panel { scrollbar-width: none; }
    .ui-dialogue-lead::-webkit-scrollbar, #plain::-webkit-scrollbar,
    .game-panel::-webkit-scrollbar { display: none; }
    p { margin: 0; }
    button { box-sizing: border-box; padding: 6px 12px; border: 0;
      font: 700 16px/20px "Liberation Sans", sans-serif; }
    .before { position: absolute; left: 680px; }
    #before-lead { top: 40px; }
    #before-plain { top: 300px; }
  </style>
  <main id="root">
    <button class="before" id="before-lead" type="button">Before</button>
    <div id="card"></div>
    <button class="before" id="before-plain" type="button">Before</button>
    <div id="plain"><p>${WORDS}</p></div>
    <div class="game-panel" id="face"><p>${WORDS}</p></div>
  </main>`;

interface Box {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

interface Column {
  readonly border: Box;
  readonly content: Box;
  // Inside the border: the scrollport.
  readonly inner: Box;
  readonly focused: boolean;
  readonly scrolls: boolean;
  readonly scrollTop: number;
  readonly visible: boolean;
}

type Id = "face" | "lead" | "plain";
type Fixture = Window & { fixture: { column: (id: Id) => Column } };

// Decodes a PNG in a blank page and reads it as rows of "r,g,b" strings.
async function pixels(decoder: Page, png: Buffer): Promise<string[][]> {
  return decoder.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data: rgba } = context.getImageData(0, 0, image.width, image.height);
    return Array.from({ length: image.height }, (_, y) =>
      Array.from({ length: image.width }, (_, x) => {
        const at = (y * image.width + x) * 4;
        return `${rgba[at]},${rgba[at + 1]},${rgba[at + 2]}`;
      }),
    );
  }, png.toString("base64"));
}

// The text pixels inside box before, those inked(pixel) takes, with how many of them changed.
function textPixels(
  context: { readonly after: string[][]; readonly before: string[][]; readonly box: Box },
  inked: (pixel: string) => boolean,
) {
  const { after, before, box } = context;
  let text = 0;
  let changed = 0;
  for (let y = Math.ceil(box.top); y < Math.floor(box.bottom); y += 1) {
    for (let x = Math.ceil(box.left); x < Math.floor(box.right); x += 1) {
      if (inked(before[y]![x]!)) {
        text += 1;
        changed += before[y]![x] === after[y]![x] ? 0 : 1;
      }
    }
  }
  return { changed, text };
}

// Whether every pixel inside box is as it was.
function same(before: string[][], after: string[][], box: Box): boolean {
  for (let y = Math.ceil(box.top); y < Math.floor(box.bottom); y += 1) {
    for (let x = Math.ceil(box.left); x < Math.floor(box.right); x += 1) {
      if (before[y]![x] !== after[y]![x]) {
        return false;
      }
    }
  }
  return true;
}

// The colour at the middle of each band going out from edge along row y (step -1 leftward).
function bandsAt(shot: string[][], y: number, edge: number, step: 1 | -1): string[] {
  let depth = 0;
  return BANDS.map((width) => {
    const middle = depth + Math.floor(width / 2);
    depth += width;
    return shot[y]![edge + step * middle]!;
  });
}

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const outputs = existsSync("/outputs") ? join("/outputs", "scroller-focus-ring") : undefined;
if (outputs !== undefined) {
  mkdirSync(outputs, { recursive: true });
}
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

const results: Record<string, unknown> = {};
const run = async (name: string, browser: Browser, origin: string) => {
  const page = await browser.newPage({ viewport: { height: 460, width: 800 } });
  const decoder = await browser.newPage();
  await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
  await page.goto(origin);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(async (words) => {
    const panelPath = "/src/web/ui/dom/dialogs/dialoguePanel.ts";
    const { createHostedDialoguePanel } = (await import(
      panelPath
    )) as typeof import("../../src/web/ui/dom/dialogs/dialoguePanel.ts");
    const scrollerPath = "/src/web/ui/dom/controls/scroller.ts";
    const { bindScroller, markScroller } = (await import(
      scrollerPath
    )) as typeof import("../../src/web/ui/dom/controls/scroller.ts");
    const focusPath = "/src/web/ui/dom/focusModality.ts";
    const { trackInputModality } = (await import(
      focusPath
    )) as typeof import("../../src/web/ui/dom/focusModality.ts");
    trackInputModality(document);
    const button = (label: string) => {
      const created = document.createElement("button");
      created.type = "button";
      created.textContent = label;
      return created;
    };
    const view = createHostedDialoguePanel(
      { next: button("Next"), previous: button("Previous") },
      document.getElementById("card")!,
    );
    view.words.textContent = words;
    view.setChoices([{ element: button("Ask about the tides"), role: "secondary" }]);
    // The words run flush to the lead column's edges: ring room keeps its ring off them.
    markScroller({ ringRoom: true }, view.lead);
    view.layout({ gap: 12, lead: 150, width: 300 });
    const plain = document.getElementById("plain")!;
    bindScroller({}, plain);
    const face = document.getElementById("face")!;
    bindScroller({}, face);
    const box = (rect: DOMRect): Box => ({
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      top: rect.top,
    });
    const columns = { face, lead: view.lead, plain };
    (window as unknown as Fixture).fixture = {
      column: (id) => {
        const element = columns[id];
        const border = box(element.getBoundingClientRect());
        const style = getComputedStyle(element);
        const px = (value: string) => Number.parseFloat(value) || 0;
        const inner = {
          bottom: border.bottom - px(style.borderBottomWidth),
          left: border.left + px(style.borderLeftWidth),
          right: border.right - px(style.borderRightWidth),
          top: border.top + px(style.borderTopWidth),
        };
        return {
          border,
          content: {
            bottom: inner.bottom - px(style.paddingBottom),
            left: inner.left + px(style.paddingLeft),
            right: inner.right - px(style.paddingRight),
            top: inner.top + px(style.paddingTop),
          },
          inner,
          focused: document.activeElement === element,
          scrolls: element.hasAttribute("data-ui-scrolls"),
          scrollTop: element.scrollTop,
          visible: element.matches(":focus-visible"),
        };
      },
    };
  }, WORDS);
  const column = (id: Id) =>
    page.evaluate((which) => (window as unknown as Fixture).fixture.column(which), id);
  // The ring layer stays put through scroll-driven animations, which a screenshot that disables
  // animations would finish.
  const shoot = async (shot: string) => {
    const png = await page.screenshot();
    if (outputs !== undefined) {
      await page.screenshot({ path: join(outputs, `${name}-${shot}.png`) });
    }
    return pixels(decoder, png);
  };

  const before = await shoot("unfocused");
  const placed = await column("lead");
  assert(placed.scrolls, `${name}: the lead column's words are taller than it`);
  // The content box stays where the panel places it (x 40, y 40); the box grows by the room.
  assert.deepEqual(
    placed.content,
    { bottom: 240, left: 40, right: 340, top: 40 },
    `${name}: the lead column's content box is its grid area`,
  );
  assert.deepEqual(
    placed.border,
    { bottom: 240 + DEPTH, left: 40 - DEPTH, right: 340 + DEPTH, top: 40 - DEPTH },
    `${name}: the lead column grows outward by the ring's depth`,
  );

  // Ring room: Tab focuses the column, which draws every band in its room around the content,
  // band 1 next to it, and no pixel of its content box changes.
  await page.focus("#before-lead");
  await page.keyboard.press("Tab");
  const lead = await column("lead");
  assert(lead.focused && lead.visible, `${name}: Tab focuses the lead column, focus-visible`);
  const focused = await shoot("room-focused");
  const middle = Math.floor((lead.content.top + lead.content.bottom) / 2);
  const left = Math.round(lead.content.left) - 1;
  const right = Math.round(lead.content.right);
  const top = Math.round(lead.content.top) - 1;
  const across = Math.floor((lead.content.left + lead.content.right) / 2);
  const roomBands = {
    left: bandsAt(focused, middle, left, -1),
    right: bandsAt(focused, middle, right, 1),
    top: BANDS.map((_, index) => {
      const depth = [1, 4, 7][index]!;
      return focused[top + 1 - depth]![across]!;
    }),
  };
  for (const [side, bands] of Object.entries(roomBands)) {
    assert.deepEqual(bands, [RED, YELLOW, BLUE], `${name}: the room's ${side} bands`);
  }
  assert(
    same(before, focused, lead.content),
    `${name}: no pixel of the ring room column's content box changes`,
  );
  const leadText = textPixels(
    { after: focused, before, box: lead.content },
    (pixel) => pixel !== BACKGROUND,
  );
  assert(leadText.text > 500 && leadText.changed === 0, `${name}: ${JSON.stringify(leadText)}`);

  // A key scrolls the column; the bands stay in the room.
  await page.keyboard.press("PageDown");
  await page.waitForFunction(
    () => (window as unknown as Fixture).fixture.column("lead").scrollTop > 0,
    undefined,
    { timeout: 2000 },
  );
  await page.waitForTimeout(300);
  const scrolled = await shoot("room-scrolled");
  assert.deepEqual(
    bandsAt(scrolled, middle, left, -1),
    [RED, YELLOW, BLUE],
    `${name}: the bands stay put as the column scrolls`,
  );

  // No ring room: the bands lie inside the edge, band 1 at it, under the words, so every pixel
  // a glyph fills keeps the text colour; only its anti-aliased edges blend with a band.
  await page.focus("#before-plain");
  await page.keyboard.press("Tab");
  const plain = await column("plain");
  assert(plain.focused && plain.visible && plain.scrolls, `${name}: Tab focuses the plain column`);
  const inset = await shoot("inset-focused");
  const plainText = textPixels(
    { after: inset, before, box: plain.border },
    (pixel) => pixel === TEXT,
  );
  assert(plainText.text > 100, `${name}: the plain column shows its words`);
  assert.equal(plainText.changed, 0, `${name}: no text pixel of the plain column changes`);
  const edge = { left: Math.ceil(plain.border.left), top: Math.ceil(plain.border.top) };
  const rows = inset.slice(edge.top, Math.floor(plain.border.bottom));
  const insetBands = {
    // Each band's colour shows along its depth, away from the words that reach the edge.
    band1: rows[0]!.slice(edge.left, Math.floor(plain.border.right)).includes(RED),
    band2: rows.some((row) => row[edge.left + 3] === YELLOW),
    band3: rows.some((row) => row[edge.left + 6] === BLUE),
  };
  assert.deepEqual(insetBands, { band1: true, band2: true, band3: true }, name);

  // A face drawn as a border-image fill: the bands lie over it inside its border, from the inner
  // edge in, on every side, under the words, and stay put as a key scrolls it.
  await page.keyboard.press("Tab");
  const face = await column("face");
  assert(face.focused && face.visible && face.scrolls, `${name}: Tab focuses the face panel`);
  const faced = await shoot("face-focused");
  const faceBands = (shot: string[][]) => {
    const { inner } = face;
    const [left, right] = [Math.round(inner.left), Math.round(inner.right) - 1];
    const [top, bottom] = [Math.round(inner.top), Math.round(inner.bottom) - 1];
    const y = Math.floor((inner.top + inner.bottom) / 2);
    // Past the side bands and before the words, which run on through the end padding.
    const x = left + 10;
    // Each band's middle from the inner edge in, band 1 at the edge.
    const depths = [1, 4, 7];
    return {
      bottom: depths.map((depth) => shot[bottom - depth]![x]!),
      left: depths.map((depth) => shot[y]![left + depth]!),
      right: depths.map((depth) => shot[y]![right - depth]!),
      top: depths.map((depth) => shot[top + depth]![x]!),
    };
  };
  const shownBands = faceBands(faced);
  for (const [side, bands] of Object.entries(shownBands)) {
    assert.deepEqual(bands, [RED, YELLOW, BLUE], `${name}: the face panel's ${side} bands`);
  }
  assert.equal(before[Math.round(face.inner.top) + 4]![Math.round(face.inner.left) + 40], FACE);
  const faceText = textPixels({ after: faced, before, box: face.inner }, (pixel) => pixel === TEXT);
  assert(faceText.text > 100, `${name}: the face panel shows its words`);
  assert.equal(faceText.changed, 0, `${name}: no text pixel of the face panel changes`);
  await page.keyboard.press("PageDown");
  await page.waitForFunction(
    () => (window as unknown as Fixture).fixture.column("face").scrollTop > 0,
    undefined,
    { timeout: 2000 },
  );
  await page.waitForTimeout(300);
  // The layer's offset never moves the scroll on: one page down stays one page down.
  const paged = (await column("face")).scrollTop;
  await page.waitForTimeout(500);
  assert.equal((await column("face")).scrollTop, paged, `${name}: the face panel stays scrolled`);
  // The words scroll through the top and bottom padding over the bands; the side bands stay clear.
  const faceScrolled = faceBands(await shoot("face-scrolled"));
  assert.deepEqual(
    { left: faceScrolled.left, right: faceScrolled.right },
    { left: shownBands.left, right: shownBands.right },
    `${name}: the face panel's bands stay put as it scrolls`,
  );
  results[name] = {
    browser: browser.version(),
    faceBands: shownBands,
    faceText,
    insetBands,
    leadText,
    plainText,
    roomBands,
  };
  await page.close();
  await decoder.close();
};

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  // Each browser runs after the last, so their pages never share the server's first transforms.
  for (const [name, type] of [
    ["chromium", chromium],
    ["firefox", firefox],
    ["webkit", webkit],
  ] as const) {
    // Chromium draws a scroller's text over the ring layer, a composited layer, with greyscale
    // antialiasing rather than subpixel while the ring shows: comparing text pixels before and
    // after the focus needs one mode in both.
    // eslint-disable-next-line no-await-in-loop
    const browser = await type.launch(
      name === "chromium"
        ? { args: ["--disable-dev-shm-usage", "--disable-lcd-text"], channel: "chromium" }
        : {},
    );
    try {
      // eslint-disable-next-line no-await-in-loop
      await run(name, browser, origin);
    } finally {
      // eslint-disable-next-line no-await-in-loop
      await browser.close();
    }
  }
  console.log(JSON.stringify(results, null, 1));
  console.log(
    "PASS scroller focus ring: every band in the ring room around a flush text column, inside " +
      "the edge under the words without it, over a border-image face, no text pixel covered, " +
      "in Chromium, Firefox and WebKit",
  );
} finally {
  await server.close();
}
