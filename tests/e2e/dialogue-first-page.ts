// Run node tests/e2e/dialogue-first-page.ts in the stock Playwright container. Lays out a dialogue
// panel's first page in Chromium, where a hidden Previous has no layout box and measures empty:
// framed (createDialoguePanel), hosted (createHostedDialoguePanel) and a modal frame page whose
// footer measures its hidden action with frame.footer.measure. Each lays out without a
// RangeError, the card takes its width, and Next sits alone at the footer's end edge.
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
    #cards { position: absolute; inset: 0; }
    button { box-sizing: border-box; padding: 0 12px; height: 48px; border: 0;
      font: 700 18px/22px "Liberation Sans", sans-serif; }
  </style>
  <div class="ui-layer"><div id="cards"></div></div>`;

interface Face {
  readonly right: number;
  readonly width: number;
}

interface Case {
  readonly card: number;
  readonly error?: string;
  readonly footer?: Face | undefined;
  readonly next?: Face | undefined;
  readonly previous?: Face | undefined;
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
    const page = await browser.newPage({ viewport: { height: 540, width: 960 } });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.goto(origin);
    await page.evaluate(() => document.fonts.ready);
    const cases = await page.evaluate(async () => {
      const panelPath = "/src/web/ui/dom/dialogs/dialoguePanel.ts";
      const { createDialoguePanel, createHostedDialoguePanel } = (await import(
        panelPath
      )) as typeof import("../../src/web/ui/dom/dialogs/dialoguePanel.ts");
      const framePath = "/src/web/ui/dom/dialogs/modalFrame.ts";
      const { createModalFrame } = (await import(
        framePath
      )) as typeof import("../../src/web/ui/dom/dialogs/modalFrame.ts");
      const cards = document.getElementById("cards")!;
      const context = {
        close: { face: { height: 24, width: 24, x: 6, y: 6 } },
        content: { height: 540, width: 960, x: 0, y: 0 },
        families: { large: 688 },
        family: "large",
      } as const;
      const button = (name: string, hidden = false) => {
        const element = document.createElement("button");
        element.textContent = name;
        element.hidden = hidden;
        return element;
      };
      const face = (element: HTMLElement) => {
        if (element.hidden) {
          return undefined;
        }
        const { width, x } = element.getBoundingClientRect();
        return { right: x + width, width };
      };
      const attempt = (run: () => Omit<Case, "error">): Case => {
        try {
          return run();
        } catch (error) {
          return { card: 0, error: String(error) };
        }
      };

      const framed = attempt(() => {
        const previous = button("Previous", true);
        const next = button("Next");
        const close = button("Close");
        const view = createDialoguePanel(document, {
          id: "talk",
          label: "Conversation",
          next,
          previous,
          skip: button("Skip", true),
        });
        cards.append(view.frame.element);
        view.layout({ ...context, lead: 240 }, { close });
        const card = view.frame.card.getBoundingClientRect().width;
        const footer = face(view.frame.footer.element);
        const result = { card, footer, next: face(next), previous: face(previous) };
        view.dispose();
        view.frame.element.remove();
        return result;
      });

      const hosted = attempt(() => {
        const previous = button("Previous", true);
        const next = button("Next");
        const host = document.createElement("div");
        host.style.width = "600px";
        cards.append(host);
        const view = createHostedDialoguePanel({ next, previous }, host);
        view.layout({ lead: 200, width: 600 });
        const card = view.element.getBoundingClientRect().width;
        const footer = face(view.paging.element);
        const result = { card, footer, next: face(next), previous: face(previous) };
        view.dispose();
        host.remove();
        return result;
      });

      const measured = attempt(() => {
        const previous = button("Previous", true);
        const next = button("Next");
        const close = button("Close");
        const frame = createModalFrame(document, { id: "page", title: "Story" });
        frame.footer.element.append(previous, next);
        cards.append(frame.element);
        const [previousSize, nextSize] = frame.footer.measure([previous, next]);
        frame.layout(context, {
          close,
          footer: {
            actions: [
              { edge: "start", element: previous, role: "secondary", size: previousSize! },
              { edge: "end", element: next, role: "primary", size: nextSize! },
            ],
          },
        });
        const card = frame.card.getBoundingClientRect().width;
        const footer = face(frame.footer.element);
        const result = { card, footer, next: face(next), previous: face(previous) };
        frame.dispose();
        frame.element.remove();
        return result;
      });

      return { framed, hosted, measured };
    });

    console.log(JSON.stringify({ browser: browser.version(), cases }, null, 1));
    for (const [name, result] of Object.entries(cases) as [string, Case][]) {
      assert.equal(result.error, undefined, `${name} lays out`);
      assert(result.card > 0, `${name}: the card takes its width`);
      assert(result.footer !== undefined && result.footer.width > 0, `${name}: footer width`);
      assert.equal(result.previous, undefined, `${name}: Previous stays hidden`);
      assert(result.next !== undefined && result.next.width > 0, `${name}: Next shows`);
      assert(
        Math.abs(result.next.right - result.footer.right) < 0.5,
        `${name}: Next ends at the footer's end edge`,
      );
    }
    assert.equal(cases.framed.card, 688);
    assert.equal(cases.measured.card, 688);
    console.log("PASS dialogue first page: framed, hosted and measured footer lay out");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
