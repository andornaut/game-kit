// Run node tests/e2e/dialogue-compact-panel.ts in the stock Playwright container. Renders Chibi's
// compact conversation in a 720x360 view through createHostedDialoguePanel and the game's own host
// CSS: the panel at 120,76,480,60 over a navy face at 0.60 opacity (opaque in a room
// conversation) with no modal card, the 52 portrait frame on the speaker's side (setSide), the
// speaker's name tab in their colour overhanging the panel's top at the opposite end, Skip 16 in
// from the view's top right, and Previous and Next in a paging host across the view's bottom
// (x 16 to 704, faces y 296 to 344). The panel and its tab take presses, as a game's tap area,
// and a hit test finds the tab where it overhangs, so the scrolling lead column does not clip it.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { chromium } from "playwright-core";
import { createServer } from "vite";

// The game's host CSS, as Chibi's dialogue.css would place the Kit's parts, at --ui-unit 1.
const markup = `<!doctype html>
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/actionGroup.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/dialogs/modalFrame.css?direct">
  <style>
    body { margin: 0; font: 400 16px/20px "Liberation Sans", sans-serif; }
    #view { position: absolute; inset: 0; width: 720px; height: 360px; --ui-unit: 1; }
    button { box-sizing: border-box; padding: 13px 16px; border: 0;
      font: 700 18px/22px "Liberation Sans", sans-serif; }
    .talk { position: absolute; left: 120px; top: 76px; width: 480px; height: 60px;
      color: #fff6e0; pointer-events: auto; --talk-alpha: 0.6; }
    .talk[data-room] { --talk-alpha: 1; }
    .talk::before { position: absolute; inset: 0; background: #1b2140; content: "";
      opacity: var(--talk-alpha); }
    .talk .ui-dialogue-panel { height: 100%; }
    .talk .ui-dialogue-portrait { position: absolute; top: 4px; left: 4px; width: 52px;
      height: 52px; background: #6b4a2b; }
    .talk .ui-dialogue-lead[data-ui-dialogue-side="end"] > .ui-dialogue-portrait { right: 4px;
      left: auto; }
    .talk .ui-dialogue-speaker { position: absolute; top: -10px; right: 8px; height: 20px;
      padding: 0 6px; line-height: 20px; white-space: nowrap; color: #1b2140; }
    .talk .ui-dialogue-lead[data-ui-dialogue-side="end"] > .ui-dialogue-speaker { right: auto;
      left: 8px; }
    .talk .ui-dialogue-speaker[data-colour="amber"] { background: rgb(240, 176, 64); }
    .talk .ui-dialogue-speaker[data-colour="green"] { background: rgb(96, 192, 112); }
    .talk .ui-dialogue-words { position: absolute; top: 0; left: 64px; width: 408px; height: 60px;
      display: flex; align-items: center; }
    .talk .ui-dialogue-lead[data-ui-dialogue-side="end"] > .ui-dialogue-words { left: 8px; }
    .skip { position: absolute; top: 16px; right: 16px; }
    .paging { position: absolute; left: 16px; bottom: 16px; width: 688px; height: 48px; }
  </style>
  <div class="ui-layer"><div id="view"></div></div>`;

interface Box {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

interface Page {
  readonly cards: number;
  readonly faceOpacity: string;
  readonly next: Box;
  readonly panel: Box;
  readonly portrait: Box;
  readonly previous: Box | undefined;
  readonly skip: Box;
  readonly tab: Box;
  readonly tabColour: string;
  readonly tabOnTop: boolean;
  readonly words: Box;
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
    const pages = await page.evaluate(async () => {
      const panelPath = "/src/web/ui/dom/dialogs/dialoguePanel.ts";
      const { createHostedDialoguePanel } = (await import(
        panelPath
      )) as typeof import("../../src/web/ui/dom/dialogs/dialoguePanel.ts");
      const root = document.getElementById("view")!;
      const element = (className: string) => {
        const created = document.createElement("div");
        created.className = className;
        return created;
      };
      const button = (name: string) => {
        const created = document.createElement("button");
        created.textContent = name;
        return created;
      };
      const talk = element("talk");
      const skipGroup = element("skip");
      const pagingHost = element("paging");
      const [previous, next, skip] = ["Previous", "Next", "Skip"].map(button);
      skipGroup.append(skip!);
      root.append(talk, pagingHost, skipGroup);
      const view = createHostedDialoguePanel(
        { next: next!, pagingHost, previous: previous! },
        talk,
      );
      const box = (target: Element): Box => {
        const { bottom, left, right, top } = target.getBoundingClientRect();
        return { bottom, left, right, top };
      };
      const show = (
        side: "end" | "start",
        name: string,
        colour: string,
        first: boolean,
        room: boolean,
      ): Page => {
        view.setSide(side);
        view.speaker.textContent = name;
        view.speaker.dataset.colour = colour;
        view.words.textContent = "The path home runs past the old mill.";
        previous!.hidden = first;
        talk.toggleAttribute("data-room", room);
        view.layout({ gap: 0, lead: 480, paging: 688, width: 480 });
        const tab = box(view.speaker);
        return {
          cards: document.querySelectorAll(".ui-modal-card, .ui-modal-backdrop").length,
          faceOpacity: getComputedStyle(talk, "::before").opacity,
          next: box(next!),
          panel: box(view.element),
          portrait: box(view.portrait),
          previous: previous!.hidden ? undefined : box(previous!),
          skip: box(skip!),
          tab,
          tabColour: getComputedStyle(view.speaker).backgroundColor,
          tabOnTop: document.elementFromPoint(tab.left + 2, tab.top + 2) === view.speaker,
          words: box(view.words),
        };
      };
      return {
        first: show("start", "Chibi", "amber", true, false),
        room: show("end", "Mole", "green", false, true),
      };
    });

    console.log(JSON.stringify({ browser: browser.version(), pages }, null, 1));
    const { first, room } = pages;
    for (const [name, shown] of Object.entries(pages) as [string, Page][]) {
      assert.equal(shown.cards, 0, `${name}: no modal card or backdrop`);
      assert.deepEqual(shown.panel, { bottom: 136, left: 120, right: 600, top: 76 }, name);
      assert.equal(shown.portrait.bottom - shown.portrait.top, 52, `${name}: portrait height`);
      assert.equal(shown.portrait.right - shown.portrait.left, 52, `${name}: portrait width`);
      assert.equal(shown.portrait.top, 80, `${name}: portrait 4 below the panel's top`);
      assert.equal(shown.tab.top, 66, `${name}: tab overhangs to y 66`);
      assert(shown.tabOnTop, `${name}: the overhanging tab is not clipped`);
      assert.deepEqual(shown.skip.right, 704, `${name}: Skip 16 in from the right`);
      assert.deepEqual(shown.skip.top, 16, `${name}: Skip 16 below the top`);
      assert.deepEqual([shown.next.top, shown.next.bottom], [296, 344], `${name}: Next row`);
      assert.equal(shown.next.right, 704, `${name}: Next at the row's end edge`);
    }
    // The speaker on the left: portrait at the panel's start, tab at its end, Previous hidden.
    assert.equal(first.portrait.left, 124);
    assert.equal(first.tab.right, 592);
    assert.equal(first.words.left, 184);
    assert.equal(first.previous, undefined);
    assert.equal(first.faceOpacity, "0.6");
    assert.equal(first.tabColour, "rgb(240, 176, 64)");
    // The speaker on the right in a room: portrait at the end, tab at the start, opaque face.
    assert.equal(room.portrait.right, 596);
    assert.equal(room.tab.left, 128);
    assert.equal(room.words.left, 128);
    assert.deepEqual(room.previous && [room.previous.left, room.previous.top], [16, 296]);
    assert.equal(room.faceOpacity, "1");
    assert.equal(room.tabColour, "rgb(96, 192, 112)");
    console.log("PASS dialogue compact panel: Chibi's geometry through the hosted panel");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
