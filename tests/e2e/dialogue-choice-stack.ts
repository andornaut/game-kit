// Run node tests/e2e/dialogue-choice-stack.ts in the stock Playwright container. Renders a hosted
// dialogue panel 600x260 in a card at --ui-unit 1, its lead column 300 wide and 16 from the
// choices, with the page's choices in the choice stack (setChoices): the faces stack from the
// choices column's start edge as wide as the widest, 8 apart, the primary last in place and focus
// order, under Previous and Next at the paging row's own edges; a choice wider than the column
// wraps at its width; and choices taller than the column scroll it and refit in the room its
// 12 scroll reserve leaves, the column staying out of the Tab order. measureChoices, taken before
// each layout, gives the stack's natural size, which is its laid-out box wherever the column is
// wide enough for it.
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
    #card { position: absolute; left: 20px; top: 20px; width: 600px; height: 260px;
      pointer-events: auto; --ui-unit: 1; --ui-scroll-reserve: 12; }
    #card .ui-dialogue-panel { height: 100%; }
    button { box-sizing: border-box; padding: 13px 16px; border: 0;
      font: 700 18px/22px "Liberation Sans", sans-serif; }
    .ui-dialogue-words { margin: 0; }
  </style>
  <div class="ui-layer"><div id="card"></div></div>`;

interface Box {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

interface Shown {
  readonly column: Box;
  readonly faces: readonly Box[];
  readonly focus: readonly string[];
  readonly hit: readonly boolean[];
  readonly marked: boolean;
  readonly measured: { readonly height: number; readonly width: number } | undefined;
  readonly natural: readonly number[];
  readonly next: Box;
  readonly previous: Box;
  readonly stack: Box;
  readonly tabIndex: string | null;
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
    const shown = await page.evaluate(async () => {
      const panelPath = "/src/web/ui/dom/dialogs/dialoguePanel.ts";
      const { createHostedDialoguePanel } = (await import(
        panelPath
      )) as typeof import("../../src/web/ui/dom/dialogs/dialoguePanel.ts");
      const button = (name: string) => {
        const created = document.createElement("button");
        created.textContent = name;
        return created;
      };
      const [previous, next] = ["Previous", "Next"].map(button);
      const view = createHostedDialoguePanel(
        { choiceStack: { press: { margin: 0 } }, next: next!, previous: previous! },
        document.getElementById("card")!,
      );
      view.words.textContent = "The harbour master looks up.";
      const box = (target: Element): Box => {
        const { bottom, left, right, top } = target.getBoundingClientRect();
        return { bottom, left, right, top };
      };
      // The page's choices, the last one primary, laid out; natural widths measured alone.
      const show = (labels: readonly string[]): Shown => {
        const buttons = labels.map(button);
        const natural = buttons.map((choice) => {
          document.body.append(choice);
          const width = choice.getBoundingClientRect().width;
          choice.remove();
          return width;
        });
        view.setChoices(
          buttons.map((element, index) => ({
            element,
            role: index === buttons.length - 1 ? "primary" : "secondary",
          })),
        );
        const measured = view.measureChoices();
        view.layout({ gap: 16, lead: 300, width: 600 });
        view.choices.scrollTop = 0;
        const faces = buttons.map(box);
        // Tab follows the document order, the stack's place order.
        const focus = [...view.choices.querySelectorAll("button")].map(
          (choice) => choice.textContent ?? "",
        );
        view.choices.scrollTop = 0;
        return {
          column: box(view.choices),
          faces,
          focus,
          hit: buttons.map((choice, index) => {
            const face = faces[index]!;
            const x = (face.left + face.right) / 2;
            const y = (face.top + face.bottom) / 2;
            return y > box(view.choices).bottom || document.elementFromPoint(x, y) === choice;
          }),
          marked: view.choices.hasAttribute("data-ui-scrolls"),
          measured,
          natural,
          next: box(next!),
          previous: box(previous!),
          stack: box(view.choices.querySelector(".ui-dialogue-choice-stack")!),
          tabIndex: view.choices.getAttribute("tabindex"),
        };
      };
      return {
        few: show(["Ask about the map", "Trade", "Leave"]),
        long: show([
          "Ask whether the northern passage past the lighthouse is open this season",
          "Leave",
        ]),
        many: show(["One", "Two", "Three", "Four", "Five", "Leave"]),
      };
    });

    console.log(JSON.stringify({ browser: browser.version(), shown }, null, 1));
    const { few, long, many } = shown;
    // The choices column: 600 - 300 - 16 = 284 across, from x 20 + 316.
    assert.equal(few.column.left, 336);
    assert.equal(few.column.right, 620);
    const widest = Math.ceil(Math.max(...few.natural));
    for (const [index, face] of few.faces.entries()) {
      assert.equal(face.left, 336, `choice ${index} at the column's start edge`);
      assert.equal(face.right - face.left, widest, `choice ${index} as wide as the widest`);
      assert.equal(face.top, 20 + index * (face.bottom - face.top + 8), `choice ${index} 8 apart`);
    }
    assert.deepEqual(few.focus, ["Ask about the map", "Trade", "Leave"]);
    assert(few.hit.every(Boolean), "each face takes its own presses");
    assert.equal(few.marked, false);
    // Previous and Next keep their own widths at the paging row's edges.
    assert.equal(few.previous.left, 336);
    assert.equal(few.next.right, 620);
    assert(few.next.right - few.next.left < widest, "Next keeps its own width");
    // A choice wider than the column takes the column and wraps; its partner stretches to it.
    assert(long.natural[0]! > 284);
    assert.equal(long.faces[0]!.right - long.faces[0]!.left, 284);
    assert.equal(long.faces[1]!.right - long.faces[1]!.left, 284);
    assert(long.faces[0]!.bottom - long.faces[0]!.top > few.faces[0]!.bottom - few.faces[0]!.top);
    // Six choices overflow the column: it scrolls and the stack refits 12 narrower at most, the
    // column staying out of the Tab order (tabindex -1) since its choices take the focus.
    assert.equal(many.marked, true);
    assert.equal(many.tabIndex, "-1");
    const manyWidest = Math.ceil(Math.max(...many.natural));
    assert.equal(many.faces[0]!.right - many.faces[0]!.left, Math.min(manyWidest, 284 - 12));
    assert.deepEqual(many.focus, ["One", "Two", "Three", "Four", "Five", "Leave"]);
    // The measure is the natural stack: the laid-out box where the column is wide enough, the
    // widest face unwrapped where it is not.
    const size = ({ stack }: Shown) => ({
      height: stack.bottom - stack.top,
      width: stack.right - stack.left,
    });
    assert.deepEqual(few.measured, size(few));
    assert.equal(few.measured!.width, widest);
    assert(manyWidest <= 284 - 12, "six short choices fit beside the reserve");
    assert.deepEqual(many.measured, size(many));
    assert.equal(long.measured!.width, Math.ceil(long.natural[0]!));
    assert(long.measured!.height < size(long).height, "the wrapped stack is taller");
    console.log("PASS dialogue choice stack: content-sized, wrapped and scrolled choices");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
