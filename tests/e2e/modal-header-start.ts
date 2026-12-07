// Run node tests/e2e/modal-header-start.ts in the stock Playwright container. Lays out Ada-like
// modal frames (688 and page widths, a 24 close face 6 in from the corner, a 24/28 title) with
// and without a header start slot holding Ada's Station balances, and records each frame's
// placement, DOM and screenshots, normal and in forced colours, to /outputs when it is mounted.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

interface Box {
  readonly height: number;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

interface Spec {
  readonly id: string;
  readonly viewport: { readonly height: number; readonly width: number };
  readonly context: Record<string, unknown>;
  readonly title?: string;
  readonly label?: string;
  readonly footer?: boolean;
  // Ada's balances in the header's start slot, and the slot's given sizes.
  readonly start?: {
    readonly ore: number;
    readonly stardust: number;
    readonly focusable?: boolean;
    readonly height?: number;
    readonly width?: number;
  };
}

interface ModalFrameLike {
  readonly card: HTMLElement;
  readonly element: HTMLElement;
  readonly footer: { readonly element: HTMLElement };
  layout(context: unknown, parts: unknown): unknown;
  open(options: unknown): unknown;
}

interface Report {
  readonly html: string;
  readonly frame: Record<string, unknown>;
  readonly units: Record<string, unknown>;
  // Drawn boxes from the viewport's corner, and the title text's ink box.
  readonly rects: Record<string, Box>;
}

const ADA_WIDTHS = { large: 688, medium: 500, small: 400 } as const;
const ADA_CLOSE = { face: { height: 24, width: 24, x: 6, y: 6 } } as const;
const LANDSCAPE = { height: 540, width: 960 } as const;
const PORTRAIT = { height: 640, width: 360 } as const;

const icon = (shape: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 20 20'>${shape}</svg>`,
  )}")`;
const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/actionGroup.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/dialogs/modalFrame.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <div class="ui-layer"><div id="cards"></div></div>`;
const fixtureCss = `
  body { margin: 0; background: #05070f; color: #f1dba7;
    font: 400 16px/20px "Liberation Sans", sans-serif; }
  #cards { position: absolute; inset: 0; }
  .ui-modal-backdrop { --ui-modal-backdrop: rgb(0 0 0 / 50%); }
  .fixture-skin { background: #17203a; border: 2px solid #c9a45c; }
  .fixture-title { font: 700 24px/28px "Liberation Sans", sans-serif; }
  .fixture-close { padding: 0; border: 0; background: #c9a45c; }
  .fixture-action { box-sizing: border-box; padding: 0; border: 0; background: #c9a45c;
    color: #05070f; font: 700 18px/22px "Liberation Sans", sans-serif; }
  .fixture-balances { display: flex; gap: 8px; font: 700 16px/20px "Liberation Sans", sans-serif; }
  .fixture-balances > * { display: flex; align-items: center; gap: 6px; padding: 0; border: 0;
    background: none; color: inherit; font: inherit; }
  .fixture-balances > *::before { content: ""; width: 20px; height: 20px;
    background: ${icon("<circle cx='10' cy='10' r='8' fill='#ffd75e'/>")} center / 100% 100% no-repeat; }
  .fixture-balances [data-balance=ore]::before {
    background-image: ${icon("<path d='M10 2 18 10 10 18 2 10Z' fill='#9aa7b8'/>")}; }
  .fixture-balances :focus-visible { outline: 2px solid #ffffff; outline-offset: -2px; }
`;

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const outputs = existsSync("/outputs") ? "/outputs" : undefined;
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

// Builds and lays out one frame, then reports it.
async function build(page: Page, spec: Spec): Promise<Report> {
  return page.evaluate(async (spec) => {
    const framePath = "/src/web/ui/dom/dialogs/modalFrame.ts";
    const { createModalFrame } = (await import(
      framePath
    )) as typeof import("../../src/web/ui/dom/dialogs/modalFrame.ts");
    const frame = createModalFrame(document, {
      description: "Docked. Trade, take a job or undock.",
      id: spec.id,
      skinClassName: "fixture-skin",
      titleClassName: "fixture-title",
      ...(spec.title === undefined ? { label: spec.label! } : { title: spec.title }),
    });
    const close = document.createElement("button");
    close.className = "fixture-close";
    close.setAttribute("aria-label", "Close");
    const text = document.createElement("p");
    text.textContent = "Ore 12 Stardust each. Jobs refresh when you dock.";
    frame.content.append(text);
    const undock = document.createElement("button");
    undock.className = "fixture-action";
    undock.textContent = "Undock";
    frame.footer.element.append(undock);
    document.getElementById("cards")!.append(frame.element);
    let start: { content: HTMLElement; height?: number; width?: number } | undefined;
    if (spec.start !== undefined) {
      const balances = document.createElement("div");
      balances.className = "fixture-balances";
      for (const key of ["stardust", "ore"] as const) {
        const part = document.createElement(spec.start.focusable === true ? "button" : "span");
        part.dataset.balance = key;
        part.id = `${spec.id}-${key}`;
        part.textContent = String(spec.start[key]);
        part.setAttribute("aria-label", `${spec.start[key]} ${key}`);
        balances.append(part);
      }
      start = {
        content: balances,
        ...(spec.start.height === undefined ? {} : { height: spec.start.height }),
        ...(spec.start.width === undefined ? {} : { width: spec.start.width }),
      };
    }
    const { frame: placed, units } = frame.layout(
      spec.context as never,
      {
        close,
        ...(spec.footer === true
          ? {
              footer: {
                actions: [{ element: undock, role: "primary", size: { height: 48, width: 120 } }],
              },
            }
          : {}),
        ...(start === undefined ? {} : { start }),
      } as never,
    );
    const rect = (element: Element | Range) => {
      const { height, width, x, y } = element.getBoundingClientRect();
      return { height, width, x, y };
    };
    const range = document.createRange();
    range.selectNodeContents(frame.title);
    const rects: Record<string, Box> = {
      body: rect(frame.body),
      card: rect(frame.card),
      close: rect(close),
      header: rect(frame.header),
      title: rect(frame.title),
      titleInk: rect(range),
    };
    const slot = frame.header.querySelector(".ui-modal-start");
    if (slot !== null) {
      // The content's own boxes, which may reach past the slot.
      const content = document.createRange();
      content.selectNodeContents(slot.firstElementChild!);
      rects.start = rect(slot);
      rects.startContent = rect(content);
    }
    Object.assign(window, {
      modalFrames: { ...Reflect.get(window, "modalFrames"), [spec.id]: frame },
    });
    return {
      frame: placed as unknown as Record<string, unknown>,
      html: frame.element.outerHTML,
      rects,
      units: units as unknown as Record<string, unknown>,
    };
  }, spec);
}

async function open(page: Page, spec: Spec) {
  await page.setViewportSize(spec.viewport);
  await page.emulateMedia({ forcedColors: "none" });
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.evaluate(() => document.fonts.ready);
}

async function routeFixture(page: Page, origin: string) {
  await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
  await page.route(`${origin}fixture.css`, (route) =>
    route.fulfill({ body: fixtureCss, contentType: "text/css" }),
  );
}

// Lays out spec on a fresh page and records its report and screenshots, normal and forced.
async function record(page: Page, spec: Spec) {
  await open(page, spec);
  const report = await build(page, spec);
  const png = await page.screenshot();
  await page.emulateMedia({ forcedColors: "active" });
  const forced = await page.screenshot();
  await page.emulateMedia({ forcedColors: "none" });
  if (outputs !== undefined) {
    writeFileSync(join(outputs, `${spec.id}.json`), `${JSON.stringify(report, null, 1)}\n`);
    writeFileSync(join(outputs, `${spec.id}.png`), png);
    writeFileSync(join(outputs, `${spec.id}-forced.png`), forced);
  }
  return { forced, png, report };
}

const landscape = {
  content: { height: LANDSCAPE.height, width: LANDSCAPE.width, x: 0, y: 0 },
  close: ADA_CLOSE,
  families: ADA_WIDTHS,
  family: "large",
};
const portrait = {
  close: ADA_CLOSE,
  content: { height: PORTRAIT.height, width: PORTRAIT.width, x: 0, y: 0 },
  variant: "page",
};
// Ada's Station balances.
const BALANCES = { ore: 37, stardust: 12450 } as const;
// Frames without start content, laid out as GameKit 0.97.0 lays them out.
const PLAIN: readonly Spec[] = [
  { context: landscape, footer: true, id: "plain", title: "Station", viewport: LANDSCAPE },
  { context: portrait, id: "plain-page", title: "Station", viewport: PORTRAIT },
  { context: landscape, id: "plain-untitled", label: "Station", viewport: LANDSCAPE },
];

const centre = (box: Box) => box.x + box.width / 2;
const right = (box: Box) => box.x + box.width;
const near = (actual: number, expected: number, label: string, within = 0.01) =>
  assert(Math.abs(actual - expected) <= within, `${label}: ${actual} is not ${expected}`);

// The drawn start slot and title against the placement: the slot the padding in from the card's
// left edge at its content's measured width, the title centred in the card between mirrored
// clearances of the wider of the start and the close, and the close 6 in from the right edge.
function assertHeader(report: Report, label: string) {
  const { card, close, start, startContent, title, titleInk } = report.rects;
  const placed = report.frame as { start: Box; title: Box };
  assert(start !== undefined && startContent !== undefined, `${label} has a start slot`);
  assert(
    card !== undefined && close !== undefined && title !== undefined && titleInk !== undefined,
  );
  for (const key of ["x", "y", "width", "height"] as const) {
    near(start[key], placed.start[key], `${label} start ${key}`);
    near(title[key], placed.title[key], `${label} title ${key}`);
  }
  near(start.x - card.x, 16, `${label} start inset`);
  near(right(card) - right(close), 6, `${label} close inset`);
  const reserve = Math.max(50, 16 + start.width + 8);
  near(title.x - card.x, reserve, `${label} title left clearance`);
  near(right(card) - right(title), reserve, `${label} title right clearance`);
  near(centre(title), centre(card), `${label} title centre`);
  near(centre(titleInk), centre(card), `${label} title ink centre`, 0.5);
  assert(right(start) + 8 <= title.x, `${label} start clears the title`);
  assert(titleInk.x >= title.x && right(titleInk) <= right(title), `${label} ink in its room`);
}

// The dialog's accessible name and description, as Chromium computes them.
async function accessible(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = (await cdp.send("Accessibility.getFullAXTree")) as {
    nodes: {
      role?: { value: string };
      name?: { value: string };
      description?: { value: string };
    }[];
  };
  await cdp.detach();
  const dialog = nodes.find((node) => node.role?.value === "dialog");
  return { description: dialog?.description?.value, name: dialog?.name?.value };
}

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ viewport: LANDSCAPE });
    await routeFixture(page, origin);
    const plain = new Map<string, Awaited<ReturnType<typeof record>>>();
    for (const spec of PLAIN) {
      // One page lays out each frame in turn.
      // eslint-disable-next-line no-await-in-loop
      plain.set(spec.id, await record(page, spec));
    }
    for (const [id, { report }] of plain) {
      assert(!report.html.includes("ui-modal-start"), `${id} has no start slot`);
      assert.equal(report.frame.start, undefined, `${id} places no start`);
    }
    const results: Record<string, unknown> = {};

    // 1. Ada's balances at Ada's 688 card: the title centred, close at the end, in both media.
    const station: Spec = {
      context: landscape,
      footer: true,
      id: "balances",
      start: BALANCES,
      title: "Station",
      viewport: LANDSCAPE,
    };
    const balances = await record(page, station);
    assertHeader(balances.report, "balances");
    assert.match(balances.report.html, /<div class="ui-modal-header"><div class="ui-modal-start"/);
    assert.deepEqual(await accessible(page), {
      description: "Docked. Trade, take a job or undock.",
      name: "Station",
    });
    await page.emulateMedia({ forcedColors: "active" });
    const forced = await page.evaluate(() => {
      const slot = document.querySelector<HTMLElement>(".ui-modal-start")!;
      const style = getComputedStyle(slot);
      const { height, width, x, y } = slot.getBoundingClientRect();
      return {
        adjust: style.forcedColorAdjust,
        box: { height, width, x, y },
        colour: style.color,
        overflow: style.overflow,
      };
    });
    await page.emulateMedia({ forcedColors: "none" });
    assert.deepEqual(forced.box, balances.report.rects.start, "forced colours move nothing");
    assert.equal(forced.adjust, "auto");
    assert.equal(forced.overflow, "clip");
    results.balances = {
      forced,
      start: balances.report.rects.start,
      startContent: balances.report.rects.startContent,
      title: balances.report.rects.title,
      titleInk: balances.report.rects.titleInk,
    };

    // 2. The same balances on Ada's 360 page: the title's room shrinks and the title wraps in it.
    const narrow = await record(page, {
      context: portrait,
      id: "balances-page",
      start: BALANCES,
      title: "Station",
      viewport: PORTRAIT,
    });
    assertHeader(narrow.report, "balances-page");
    results.balancesPage = {
      header: narrow.report.rects.header,
      start: narrow.report.rects.start,
      title: narrow.report.rects.title,
      titleInk: narrow.report.rects.titleInk,
    };

    // 3. Focusable balances: the first tab stops in the card, then the footer, then close.
    await open(page, station);
    await build(page, { ...station, id: "focus", start: { ...BALANCES, focusable: true } });
    await page.evaluate(async () => {
      const layerPath = "/src/web/ui/dom/dialogs/modalLayer.ts";
      const { createModalLayer } = (await import(
        layerPath
      )) as typeof import("../../src/web/ui/dom/dialogs/modalLayer.ts");
      const frame = (Reflect.get(window, "modalFrames") as Record<string, ModalFrameLike>).focus!;
      const undock = document.querySelector<HTMLElement>(".fixture-action")!;
      frame.open({ close: () => {}, focus: undock, layer: createModalLayer(document.body) });
    });
    const tabs: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      // Each Tab follows the one before it.
      // eslint-disable-next-line no-await-in-loop
      await page.keyboard.press("Tab");
      // eslint-disable-next-line no-await-in-loop
      const focused = await page.evaluate(
        () => document.activeElement!.id || document.activeElement!.className,
      );
      tabs.push(focused);
    }
    assert.deepEqual(tabs, [
      "fixture-close ui-modal-close",
      "focus-stardust",
      "focus-ore",
      "fixture-action ui-action",
      "fixture-close ui-modal-close",
    ]);
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    const ring = await page.screenshot();
    if (outputs !== undefined) {
      writeFileSync(join(outputs, "balances-focus.png"), ring);
    }
    results.focus = tabs;

    // 4. Content wider than the slot is clipped at its edge: a given width, and balances that grew
    // after layout.
    await open(page, station);
    const given = await build(page, {
      ...station,
      id: "given",
      start: { ...BALANCES, height: 20, width: 60 },
    });
    assert.equal(given.rects.start!.width, 60);
    assert(right(given.rects.startContent!) > right(given.rects.start!), "given content overflows");
    const before = await page.screenshot();
    const grown = await page.evaluate(() => {
      document.getElementById("given-stardust")!.textContent = "1234567890123";
      const slot = document.querySelector(".ui-modal-start")!;
      const range = document.createRange();
      range.selectNodeContents(slot.firstElementChild!);
      const content = range.getBoundingClientRect();
      const box = slot.getBoundingClientRect();
      // Just past the slot's right edge, inside the content's box.
      const hit = document.elementFromPoint(box.right + 4, box.y + box.height / 2);
      return {
        box: { height: box.height, width: box.width, x: box.x, y: box.y },
        content: { height: content.height, width: content.width, x: content.x, y: content.y },
        hit: hit === null ? null : hit.className || hit.tagName,
        hitInSlot: hit !== null && slot.contains(hit),
        scrolled: slot.scrollLeft,
      };
    });
    const after = await page.screenshot();
    assert.deepEqual(grown.box, given.rects.start, "the slot keeps its placed box");
    assert(right(grown.content) > right(grown.box) + 40, "the content overflows the slot");
    assert.equal(grown.hitInSlot, false, "overflow takes no presses past the slot");
    assert.equal(grown.scrolled, 0);
    // Only the slot's own pixels change: clip both screenshots to everything right of the slot.
    const decoder = await browser.newPage();
    const outside = await decoder.evaluate(
      async ({ a, b, from }) => {
        const pixels = async (data: string) => {
          const bitmap = await createImageBitmap(
            await (await fetch(`data:image/png;base64,${data}`)).blob(),
          );
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const context = canvas.getContext("2d")!;
          context.drawImage(bitmap, 0, 0);
          return {
            data: context.getImageData(0, 0, bitmap.width, bitmap.height).data,
            width: bitmap.width,
          };
        };
        const [first, second] = await Promise.all([pixels(a), pixels(b)]);
        let inside = 0;
        let beyond = 0;
        for (let index = 0; index < first.data.length; index += 4) {
          if (
            first.data.slice(index, index + 4).join() !== second.data.slice(index, index + 4).join()
          ) {
            if ((index / 4) % first.width < from) {
              inside += 1;
            } else {
              beyond += 1;
            }
          }
        }
        return { beyond, inside };
      },
      {
        a: before.toString("base64"),
        b: after.toString("base64"),
        from: Math.ceil(right(grown.box)),
      },
    );
    await decoder.close();
    assert(outside.inside > 0, "the grown balances repaint inside the slot");
    assert.equal(outside.beyond, 0, "nothing paints past the slot");
    if (outputs !== undefined) {
      writeFileSync(join(outputs, "overflow.png"), after);
    }
    results.overflow = { ...grown, pixels: outside };

    // 5. Start content that leaves the title no room throws, and leaves no slot behind.
    await open(page, station);
    const refused = await page.evaluate(async () => {
      const framePath = "/src/web/ui/dom/dialogs/modalFrame.ts";
      const { createModalFrame } = (await import(
        framePath
      )) as typeof import("../../src/web/ui/dom/dialogs/modalFrame.ts");
      const frame = createModalFrame(document, { id: "wide", title: "Station" });
      document.getElementById("cards")!.append(frame.element);
      const close = document.createElement("button");
      const wide = document.createElement("div");
      wide.style.width = "321px";
      try {
        frame.layout(
          {
            close: { face: { height: 24, width: 24, x: 6, y: 6 } },
            content: { height: 540, width: 960, x: 0, y: 0 },
            families: { large: 688 },
            family: "large",
          },
          { close, start: { content: wide } },
        );
        return "laid out";
      } catch (error) {
        return `${String(error)} ${frame.startSlot.isConnected}`;
      }
    });
    assert.equal(refused, "RangeError: The modal frame leaves no room for its title or body false");

    // 6. A frame laid out with the slot, then without it, is the plain frame exactly.
    await open(page, station);
    await build(page, { ...station, id: "plain" });
    const released = await page.evaluate((context) => {
      const frame = (Reflect.get(window, "modalFrames") as Record<string, ModalFrameLike>).plain!;
      const close = frame.card.querySelector<HTMLElement>(".ui-modal-close")!;
      const undock = frame.footer.element.firstElementChild as HTMLElement;
      frame.layout(context, {
        close,
        footer: {
          actions: [{ element: undock, role: "primary", size: { height: 48, width: 120 } }],
        },
      });
      return frame.element.outerHTML;
    }, landscape);
    assert.equal(released, plain.get("plain")!.report.html);
    assert((await page.screenshot()).equals(plain.get("plain")!.png), "released screenshot");

    // 7. A touch-portrait turn must preserve the same layout boxes and fractional title height.
    const touch = await browser.newPage({ hasTouch: true });
    await routeFixture(touch, origin);
    const measureTurn = async (viewport: { width: number; height: number }) => {
      await open(touch, { ...station, viewport });
      await touch.addStyleTag({
        url: new URL("/src/web/view/frameTurnLandscapeGame.css?direct", origin).href,
      });
      return touch.evaluate(async () => {
        const module = "/src/web/ui/dom/dialogs/modalFrame.ts";
        const sizeModule = "/src/web/ui/dom/layoutSize.ts";
        const { createModalFrame } = (await import(
          module
        )) as typeof import("../../src/web/ui/dom/dialogs/modalFrame.ts");
        const { layoutBorderBoxSize } = (await import(
          sizeModule
        )) as typeof import("../../src/web/ui/dom/layoutSize.ts");
        const frame = createModalFrame(document, { id: "pause", title: "Paused" });
        const host = document.getElementById("cards")!;
        const unit = 13 / 12;
        host.style.setProperty("--ui-unit", String(unit));
        frame.title.style.lineHeight = "20.55px";
        const body = document.createElement("div");
        body.style.height = "169.656px";
        frame.content.append(body);
        const start = document.createElement("div");
        start.style.cssText = "width:70.2px; height:16.6px";
        frame.startSlot.style.cssText =
          "box-sizing:content-box; padding:1.125px 1.375px; border:1px solid";
        const back = document.createElement("button");
        back.textContent = "Back";
        const close = document.createElement("button");
        frame.footer.element.append(back);
        host.append(frame.element);
        const { footer, units } = frame.layout(
          {
            close: { face: { x: 6, y: 6, width: 24, height: 24 } },
            content: { x: 0, y: 0, width: 720, height: 360 },
            families: { medium: 500 },
            family: "medium",
          },
          {
            close,
            footer: {
              actions: [{ element: back, role: "primary", size: { width: 76, height: 48 } }],
            },
            start: { content: start },
          },
        );
        const localTitleHeight = layoutBorderBoxSize(frame.title).height;
        const integerTitleHeight = Math.ceil(frame.title.offsetHeight / unit);
        const viewportTitleHeight = frame.title.getBoundingClientRect().height;
        frame.card.hidden = true;
        const hiddenTitle = layoutBorderBoxSize(frame.title);
        return {
          footer: footer?.actions.map((action) => (action.hidden ? undefined : action.press)),
          hiddenTitle,
          integerTitleHeight,
          localTitleHeight,
          transform: getComputedStyle(document.body).transform,
          units,
          viewportTitleHeight,
        };
      });
    };
    const unturned = await measureTurn({ width: 844, height: 390 });
    const turned = await measureTurn({ width: 390, height: 844 });
    assert.equal(unturned.transform, "none");
    assert.match(turned.transform, /^matrix\(0, 1, -1, 0,/);
    assert(turned.viewportTitleHeight > 300);
    assert.equal(turned.localTitleHeight, unturned.localTitleHeight);
    assert.equal(turned.integerTitleHeight, 20);
    assert.equal(turned.units.title.height, 19);
    assert.equal(turned.units.body.height, 157);
    assert.equal(turned.units.start?.width, 70);
    assert.equal(turned.units.start?.height, 20);
    assert.deepEqual(turned.hiddenTitle, { height: 0, width: 0 });
    assert.equal(turned.units.scrolls, false);
    assert.deepEqual(turned.units, unturned.units);
    assert.deepEqual(turned.footer, unturned.footer);
    results.turned = { turned, unturned };
    await touch.close();

    console.log(
      JSON.stringify({ browser: browser.version(), plain: [...plain.keys()], results }, null, 1),
    );
    console.log("PASS modal header start: 7 cases");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
