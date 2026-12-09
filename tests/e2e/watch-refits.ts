// Run node tests/e2e/watch-refits.ts in the stock Playwright container. Lays out a modal card
// (mountModalCard) at --ui-unit 1 whose body holds a stacked action group (bindActionGroupFit),
// then adds a choice and lengthens a label with no explicit fit: the one batch fits the card, then
// the group, then the card again, so the card's body takes the group's new height, and neither
// fits again in the frames after, though each fit writes into its subtree.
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
    .ui-layer { --ui-unit: 1; }
    button { box-sizing: border-box; padding: 9px 12px; border: 0;
      font: 700 18px/22px "Liberation Sans", sans-serif; }
  </style>
  <div class="ui-layer" id="layer"></div>`;

interface Snapshot {
  readonly body: { readonly height: number; readonly width: number };
  readonly group: { readonly height: number; readonly width: number };
  readonly fits: readonly string[];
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
    const initial = await page.evaluate(async () => {
      const framePath = "/src/web/ui/dom/dialogs/modalFrame.ts";
      const cardPath = "/src/web/ui/dom/dialogs/modalCard.ts";
      const groupPath = "/src/web/ui/dom/controls/actionGroup.ts";
      const { createModalFrame } = (await import(
        framePath
      )) as typeof import("../../src/web/ui/dom/dialogs/modalFrame.ts");
      const { mountModalCard } = (await import(
        cardPath
      )) as typeof import("../../src/web/ui/dom/dialogs/modalCard.ts");
      const { bindActionGroupFit, createActionGroup } = (await import(
        groupPath
      )) as typeof import("../../src/web/ui/dom/controls/actionGroup.ts");
      const fits: string[] = [];
      const frame = createModalFrame(document, { id: "refits", title: "Refits" });
      document.getElementById("layer")!.append(frame.element);
      const group = createActionGroup(document);
      frame.content.append(group.element);
      const button = (label: string) => {
        const created = document.createElement("button");
        created.textContent = label;
        group.element.append(created);
        return created;
      };
      const choices = [button("Ask"), button("Leave")];
      const binding = bindActionGroupFit(
        { context: () => ({ axis: "stack" as const }), width: "row" },
        group,
        () => {
          fits.push("group");
          // A fit that writes into its subtree each time: dropped, so it never refits itself.
          group.element.dataset.fits = String(fits.length);
          return choices.map((element) => ({ element, role: "secondary" as const }));
        },
      );
      const card = mountModalCard(
        {
          content: () => {
            fits.push("card");
            frame.card.dataset.fits = String(fits.length);
            return { height: 360, width: 720, x: 0, y: 0 };
          },
          families: { small: 400 },
          family: "small",
        },
        frame,
      );
      const snapshot = (): Snapshot => {
        const style = frame.card.style;
        const taken = [...fits];
        fits.length = 0;
        return {
          body: {
            height: Number(style.getPropertyValue("--ui-modal-body-height")),
            width: Number(style.getPropertyValue("--ui-modal-body-width")),
          },
          fits: taken,
          group: { height: group.element.offsetHeight, width: group.element.offsetWidth },
        };
      };
      const frames = (count: number) =>
        new Promise<void>((resolve) => {
          const step = (left: number) =>
            left === 0 ? resolve() : requestAnimationFrame(() => step(left - 1));
          step(count);
        });
      Object.assign(window, { button, choices, frames, snapshot });
      binding.fit();
      card.fit();
      await frames(2);
      return snapshot();
    });
    // The body holds the group and any content insets, which stay the same.
    const inset = initial.body.height - initial.group.height;
    assert.ok(initial.group.height > 0 && inset >= 0, "the card's body holds the group");

    const added = await page.evaluate(async () => {
      const { button, choices, frames, snapshot } = window as unknown as {
        button: (label: string) => HTMLButtonElement;
        choices: HTMLButtonElement[];
        frames: (count: number) => Promise<void>;
        snapshot: () => Snapshot;
      };
      choices.push(button("Trade"));
      await Promise.resolve();
      const batch = snapshot();
      await frames(4);
      return { after: snapshot(), batch };
    });
    assert.deepEqual(added.batch.fits, ["card", "group", "card"], "outer, inner, outer again");
    assert.ok(added.batch.group.height > initial.group.height, "the stack grows by a choice");
    assert.equal(added.batch.body.height - added.batch.group.height, inset, "the card takes it");
    assert.deepEqual(added.after.fits, [], "no fit triggers another");

    const relabelled = await page.evaluate(async () => {
      const { choices, frames, snapshot } = window as unknown as {
        choices: HTMLButtonElement[];
        frames: (count: number) => Promise<void>;
        snapshot: () => Snapshot;
      };
      choices[0]!.firstChild!.nodeValue = "Ask about the lighthouse keeper's map";
      await Promise.resolve();
      const batch = snapshot();
      await frames(4);
      return { after: snapshot(), batch };
    });
    assert.deepEqual(relabelled.batch.fits, ["card", "group", "card"]);
    assert.ok(relabelled.batch.body.width >= relabelled.batch.group.width, "the body holds it");
    assert.equal(relabelled.batch.body.height - relabelled.batch.group.height, inset);
    assert.deepEqual(relabelled.after.fits, []);
    console.log(
      JSON.stringify({ added, browser: browser.version(), initial, relabelled }, null, 1),
    );
    console.log("PASS watch refits: nested order, added nodes, text changes and the loop guard");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
