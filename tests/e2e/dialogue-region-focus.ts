// Run node tests/e2e/dialogue-region-focus.ts in the stock Playwright container. A hosted dialogue
// panel's focus region, as Chibi's conversation focuses its dialog region around the panel with
// focusTarget on open: after a key the region draws the modal card's inset focus ring (the ring's
// whole depth inside its edge in the first band's colour, here (2 + 1) x 2 = 6 px), after a press
// it draws none, and in forced colours the ring stays an outline. Unset, the panel element is the
// region, for a game that gives it a tabindex and focuses it.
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
    #view { position: absolute; inset: 0; width: 720px; height: 360px; --ui-unit: 2;
      --ui-focus-ring-1-colour: rgb(255, 200, 0); --ui-focus-ring-1-width: 2;
      --ui-focus-ring-2-width: 1; }
    .region { position: absolute; inset: 0; }
    .talk { position: absolute; left: 120px; top: 76px; width: 480px; height: 60px; }
    .talk .ui-dialogue-panel { height: 100%; }
    .paging { position: absolute; left: 16px; bottom: 16px; width: 688px; height: 48px; }
  </style>
  <div class="ui-layer"><div id="view"></div></div>`;

interface Ring {
  readonly colour: string;
  readonly focused: boolean;
  readonly offset: string;
  readonly style: string;
  readonly width: string;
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
    await page.evaluate(async () => {
      const panelPath = "/src/web/ui/dom/dialogs/dialoguePanel.ts";
      const modalityPath = "/src/web/ui/dom/focusModality.ts";
      const { createHostedDialoguePanel } = (await import(
        panelPath
      )) as typeof import("../../src/web/ui/dom/dialogs/dialoguePanel.ts");
      const { focusTarget, trackInputModality } = (await import(
        modalityPath
      )) as typeof import("../../src/web/ui/dom/focusModality.ts");
      trackInputModality(document);
      const view = document.getElementById("view")!;
      const element = (tag: string, className: string) => {
        const created = document.createElement(tag);
        created.className = className;
        return created;
      };
      const button = (name: string) => {
        const created = document.createElement("button");
        created.textContent = name;
        return created;
      };
      // Chibi's conversation: the dialog region over the view, the panel's host and paging host
      // in it, the region focused on open.
      const region = element("section", "region");
      region.setAttribute("role", "dialog");
      region.tabIndex = -1;
      const talk = element("div", "talk");
      const pagingHost = element("div", "paging");
      region.append(talk, pagingHost);
      view.append(region);
      const hosted = createHostedDialoguePanel(
        { next: button("Next"), pagingHost, previous: button("Previous"), region },
        talk,
      );
      hosted.words.textContent = "The path home runs past the old mill.";
      hosted.layout({ gap: 0, lead: 480, paging: 688, width: 480 });
      // A second panel without a region: its panel element takes the mark and the game's tabindex.
      const card = element("div", "talk");
      card.style.top = "160px";
      view.append(card);
      const plain = createHostedDialoguePanel(
        { next: button("Next"), previous: button("Previous") },
        card,
      );
      plain.element.tabIndex = -1;
      plain.layout({ lead: 200, width: 480 });
      const targets = { panel: plain.element, region } as const;
      const ring = (name: keyof typeof targets) => {
        const target = targets[name];
        const style = getComputedStyle(target);
        return {
          colour: style.outlineColor,
          focused: document.activeElement === target,
          offset: style.outlineOffset,
          style: style.outlineStyle,
          width: style.outlineWidth,
        };
      };
      Object.assign(window, {
        // Focuses the target afresh, as on a conversation's open.
        focusRegion: (name: keyof typeof targets) => {
          (document.activeElement as HTMLElement | null)?.blur();
          focusTarget(targets[name]);
          return ring(name);
        },
      });
    });
    type Name = "panel" | "region";
    const focusAfterKey = async (name: Name): Promise<Ring> => {
      await page.keyboard.press("ArrowDown");
      return page.evaluate(
        (target) =>
          (window as unknown as { focusRegion: (name: Name) => Ring }).focusRegion(target),
        name,
      );
    };
    const focusAfterPress = async (name: Name): Promise<Ring> => {
      await page.mouse.click(700, 200);
      return page.evaluate(
        (target) =>
          (window as unknown as { focusRegion: (name: Name) => Ring }).focusRegion(target),
        name,
      );
    };
    const keyed = await focusAfterKey("region");
    const pressed = await focusAfterPress("region");
    const panel = await focusAfterKey("panel");
    await page.emulateMedia({ forcedColors: "active" });
    const forced = await focusAfterKey("region");
    const forcedPressed = await focusAfterPress("region");
    console.log(
      JSON.stringify(
        { browser: browser.version(), forced, forcedPressed, keyed, panel, pressed },
        null,
        1,
      ),
    );
    const inset = { offset: "-6px", style: "solid", width: "6px" };
    for (const [name, shown] of Object.entries({ forced, keyed, panel })) {
      assert(shown.focused, `${name}: focused`);
      assert.deepEqual(
        { offset: shown.offset, style: shown.style, width: shown.width },
        inset,
        `${name}: the ring's whole depth inside the edge`,
      );
    }
    assert.equal(keyed.colour, "rgb(255, 200, 0)", "the first band's colour");
    assert.equal(panel.colour, "rgb(255, 200, 0)", "the panel's ring in the first band's colour");
    for (const [name, shown] of Object.entries({ forcedPressed, pressed })) {
      assert(shown.focused, `${name}: focused`);
      assert.equal(shown.style, "none", `${name}: no ring after a press`);
    }
    console.log("PASS dialogue region focus: the modal card's inset ring after a key only");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
