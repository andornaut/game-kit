// @vitest-environment happy-dom
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { SliderArt } from "../../../ui/layout/slider.ts";
import { createActionGroup, createPressContext } from "./controls/actionGroup.ts";
import { createFormRow, createFormRows } from "./controls/formRow.ts";
import { createSlider } from "./controls/slider.ts";
import { createModalFrame } from "./dialogs/modalFrame.ts";

// Callers without a projection get the same markup, inline styles and CSS as GameKit 0.83.0. The
// digests are of 0.83.0's output for the same calls, and of its stylesheets with comments removed
// and whitespace collapsed. Rules for opt-in parts (one-action rows and press dips, 0.90.0) apply
// only to rows that set them, so they are removed too, as are the switch glyph, note line and
// section heading rules. A placed list without the 0.90.0 options (artPixel and gaps) writes what
// 0.89.0 wrote. A placed list without per-row heights, and every row without an action, writes what
// 0.90.0 wrote; those digests are of 0.90.0's output. A two-action kit footer with align edges
// keeps 0.83.0's edge placement. Keyboard focus and press state rules, and the centred state
// word's lane on its switch, which 0.124.0 changed for every caller, are removed from the
// stylesheets before their digests. The groups' children are
// appended in screen order, with the hidden action after the visible one before it in the caller's
// order, so the group moves none of them.

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
// Markup less the placed switch's start, a length 0.124.0 added beside its end for every placed
// row; the digests predate it.
const markup = (...elements: Element[]) =>
  elements.map((e) => e.outerHTML.replace(/ --ui-form-switch-start: [^;]*;/g, "")).join("\n");

const OPT_IN_RULES = new RegExp(
  String.raw`[^{}]*(projected|data-ui-form-(action|press-dip|spacing|dividers|icon-text-gap)` +
    String.raw`|ui-switch-glyph|data-ui-switch-state|ui-form-row-note-line|ui-form-heading` +
    String.raw`|data-ui-form-switch-canvas|ui-form-switch-status-canvas|data-ui-form-status-painted` +
    String.raw`|data-ui-form-track-painted)` +
    String.raw`[^{}]*\{[^{}]*\}`,
  "g",
);

const STATE_RULES =
  /[^{}]*(:focus-visible|data-ui-pressed|\.ui-form-row:has\(\.ui-switch\))[^{}]*\{[^{}]*\}/g;

// A stylesheet as an unprojected caller resolves it: projected, opt-in and state rules gone and the
// length variable replaced by its unprojected definition, calc(var(--ui-unit, 1) * 1px).
function unprojectedCss(file: string, length: string): string {
  return readFileSync(join(import.meta.dirname, "controls", file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(OPT_IN_RULES, "")
    .replace(STATE_RULES, "")
    .replace(new RegExp(`\\s*${length}:[^;]*;`, "g"), "")
    .replace(/[^{}]*\{\s*\}/g, "")
    .replaceAll(`var(${length}) * -1`, "var(--ui-unit, 1) * -1px")
    .replaceAll(`var(${length})`, "var(--ui-unit, 1) * 1px")
    .replace(/\s+/g, " ")
    .trim();
}

const ART: SliderArt = {
  thumb: { height: 16, width: 10 },
  track: { caps: { left: 4, right: 3 }, height: 10 },
};
const rule = { holdMs: 500, slopPx: 5 };

describe("unprojected callers", () => {
  it.each([
    [
      "actionGroup.css",
      "--ui-action-length",
      "9b5502499d052de8531ada095e0745bacbbe80d3a11fe06efca6e3ecd2a6b81a",
    ],
    [
      "formRow.css",
      "--ui-form-length",
      "dc050ab09ae7b82f4657edefde4b34371309e70e38d07ec30997f30212fea608",
    ],
    [
      "slider.css",
      "--ui-form-length",
      "63cafa5a0f6d708bf19df073f21bac871954c8acbbe2354bc88849fe7b5b4fb7",
    ],
  ])("resolve %s as before", (file, length, expected) => {
    expect(digest(unprojectedCss(file, length))).toBe(expected);
  });

  it("get the same action group markup", () => {
    const root = document.createElement("div");
    const group = createActionGroup(document, { className: "game-actions" });
    const [back, pager, ok, hidden] = ["button", "div", "button", "button"].map((tag) =>
      document.createElement(tag),
    ) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    hidden.hidden = true;
    group.element.append(back, pager, ok, hidden);
    const grid = createActionGroup(document);
    const cells = [0, 1, 2].map(() => document.createElement("button"));
    grid.element.append(...cells);
    const row = document.createElement("button");
    root.append(group.element, grid.element, row);
    document.body.append(root);
    const states: string[] = [];
    group.arrange({ width: 201 }, [
      { element: back, role: "secondary", size: { height: 48, width: 61 } },
      { element: ok, role: "primary", size: { height: 48, width: 50 } },
      { element: hidden, role: "secondary", size: { height: 48, width: 20 } },
    ]);
    states.push(markup(root));
    group.arrange(
      {
        gap: "small",
        middle: { element: pager, size: { height: 40, width: 81 } },
        pressOverlap: "nearest",
        variant: "footer",
        width: 300,
      },
      [
        { element: back, role: "secondary", size: { height: 48, width: 60 } },
        { element: ok, role: "primary", size: { height: 47, width: 71 } },
      ],
    );
    states.push(markup(root));
    grid.arrangeGrid({ cellWidth: "fill", columns: 2, width: 203 }, [
      { element: cells[0]!, role: "secondary", size: { height: 40, width: 50 } },
      { element: cells[1]!, locked: true, role: "secondary", size: { height: 33, width: 41 } },
      { element: cells[2]!, role: "primary", size: { height: 40, width: 60 } },
    ]);
    states.push(markup(root));
    const context = createPressContext(root);
    context.add(group);
    context.add(grid);
    context.add(row);
    context.apply();
    states.push(markup(root));
    context.remove(grid);
    group.dispose();
    states.push(markup(root));
    root.remove();
    expect(states.map(digest)).toEqual([
      "84c17d11ff324c2a1499e2e300eb4b3af3733ad7e12d65c89e0761fd580e6abf",
      "881bf69bbe912001a25a264ec5475c3e737c8f110d41b5bf3672f74fd5252906",
      "a70095a5980decb45193f961bf387a72c0ad224a46aaed975d4dc6f15e04f50b",
      "76f50ca0bb8d59dfc4340034d707334c7bd5aa72f7aeb24e73ee1e3e607dad5c",
      "33bfc7fed1e484a68e23cf5b1144ecd730a91629d804228dca107991ea1374b6",
    ]);
  });

  it("get the same form row and slider markup", () => {
    const rows = createFormRows(
      document,
      {
        align: "start",
        columnGap: 4,
        height: 48,
        icon: { offset: 3, size: 15, slot: 18 },
        padding: { bottom: 2, left: 8, right: 7, top: 5 },
        switch: { height: 14, width: 27 },
        value: { bearing: 1, gap: 2, offset: 6, state: "end", track: 41 },
      },
      { className: "game-rows" },
    );
    document.body.append(rows.element);
    const toggle = createFormRow(document, {
      getAction: () => null,
      getState: () => ({ checked: true, value: "On" }),
      icon: document.createElement("img"),
      label: "Sound",
      note: "Plays effects.",
      rule,
      switch: true,
    });
    const plain = createFormRow(document, {
      getAction: () => null,
      getState: () => ({ value: "Large" }),
      label: "Text size",
      rule,
    });
    const slider = createSlider(document, {
      change: () => undefined,
      getState: () => ({ step: 7, value: "35%" }),
      icon: document.createElement("img"),
      label: "Music",
      layout: { art: ART, gap: 2, height: 57, inset: { left: 3, right: 5 } },
      note: "Background tunes.",
      slop: 4,
      steps: 20,
    });
    rows.element.append(toggle.element, plain.element, slider.element);
    toggle.refresh();
    plain.refresh();
    const states = [markup(rows.element)];
    rows.setLayout({ columnGap: 3, height: 44, value: { state: "center" } });
    slider.setLayout({ art: ART });
    slider.refresh();
    states.push(markup(rows.element));
    rows.element.remove();
    expect(states.map(digest)).toEqual([
      "00a7208a9ee2ac94e0420b0c68f5b3893916f5499b92ce0af4f1314b5dd47a0e",
      "741a89832222ab9e1d3e672a1b366ebb7f493f1f2c05c8d1b515c23c5b7f379b",
    ]);
  });

  it("place a list without art pixels or gaps as 0.89.0 did", () => {
    // Archie's grid at 390x844@3: whole 3 px art pixels, 3.25 device px per unit.
    const grid = (edge: number) => Math.round((edge * 3.25) / 3) * 3;
    const rows = createFormRows(document, {
      columnGap: 4,
      height: 48,
      icon: { size: 16, slot: 24 },
      padding: { bottom: 0, left: 8, right: 8, top: 0 },
      switch: { height: 16, width: 32 },
      value: { bearing: 1, gap: 4, state: "end", track: 40 },
    });
    document.body.append(rows.element);
    const toggle = createFormRow(document, {
      getAction: () => null,
      getState: () => ({ checked: true, value: "On" }),
      icon: document.createElement("img"),
      label: "Sound",
      rule,
      switch: true,
    });
    const plain = createFormRow(document, {
      getAction: () => null,
      getState: () => ({ value: "Large" }),
      label: "Text size",
      rule,
    });
    const slider = createSlider(document, {
      change: () => undefined,
      getState: () => ({ step: 7, value: "35%" }),
      icon: document.createElement("img"),
      label: "Music",
      layout: { art: ART, gap: 4, height: 56, inset: { left: 2 }, line: 20 },
      slop: 4,
      steps: 20,
    });
    rows.element.append(toggle.element, plain.element, slider.element);
    toggle.refresh();
    plain.refresh();
    const { placed } = rows.place(
      { origin: { x: 8, y: 103 }, project: { x: grid, y: grid }, width: 344 },
      [toggle, plain, slider],
    );
    const state = markup(rows.element) + JSON.stringify(placed);
    rows.element.remove();
    expect(digest(state)).toBe("c302a8e5895ec0b99300c0644920327704ed6840025deda99ae29ce259adcc5c");
  });

  it("place a list without per-row heights as 0.90.0 did, with spacing for the retired gap", () => {
    // Archie's grid at 390x844@3 with its 0.90.0 options, its row gap and switch-to-word gap as
    // spacing: art pixels, gaps and a press dip.
    const grid = (edge: number) => Math.round((edge * 3.25) / 3) * 3;
    const rows = createFormRows(document, {
      align: "start",
      columnGap: 4,
      height: 82,
      icon: { offset: 9, size: 16, slot: 16 },
      padding: { bottom: 0, left: 6, right: 8, top: 0 },
      spacing: { pairGap: 8, rowGap: 17 },
      switch: { height: 16, width: 32 },
      value: { gap: 8, offset: 9, state: "center", track: 46 },
    });
    document.body.append(rows.element);
    const toggle = createFormRow(document, {
      getAction: () => null,
      getState: () => ({ checked: true, value: "On" }),
      icon: document.createElement("img"),
      label: "Sound",
      note: "Plays effects.",
      pressDip: 1,
      rule,
      switch: true,
    });
    const slider = createSlider(document, {
      change: () => undefined,
      getState: () => ({ step: 7, value: "35%" }),
      icon: document.createElement("img"),
      label: "Music",
      layout: { art: ART, height: 56, inset: { left: 20, right: 0 }, line: 27 },
      slop: 4,
      steps: 20,
    });
    const motion = createFormRow(document, {
      getAction: () => null,
      getState: () => ({ checked: false, value: "Off" }),
      label: "Motion",
      rule,
      switch: true,
    });
    rows.element.append(toggle.element, slider.element, motion.element);
    toggle.refresh();
    motion.refresh();
    const { placed } = rows.place(
      { artPixel: 3, origin: { x: 8, y: 103 }, project: { x: grid, y: grid }, width: 330 },
      [toggle, slider, { element: motion.element, gap: 0 }],
    );
    const state = markup(rows.element) + JSON.stringify(placed);
    rows.element.remove();
    expect(digest(state)).toBe("52c848aa7ae6250e5da8cb398b6cca83667d042a38d2c335ee6a56f5837ddff7");
  });

  it("keep rows without an action as 0.90.0 did beside a one-action row", () => {
    // A padded list: only the one-action row's face moves (centred in the full row).
    const grid = (edge: number) => Math.round((edge * 3.25) / 3) * 3;
    const rows = createFormRows(document, {
      columnGap: 4,
      height: 48,
      icon: { size: 16, slot: 16 },
      padding: { bottom: 3, left: 6, right: 8, top: 5 },
      switch: { height: 16, width: 32 },
      value: { state: "end", track: 46 },
    });
    document.body.append(rows.element);
    const install = createFormRow(document, {
      action: { role: "secondary", size: { height: 33, width: 145 } },
      getAction: () => null,
      icon: document.createElement("img"),
      label: "Install",
      rule,
    });
    const fps = createFormRow(document, {
      getAction: () => null,
      getState: () => ({ checked: true, value: "Shown" }),
      icon: document.createElement("img"),
      label: "FPS",
      pressDip: 1,
      rule,
      switch: true,
    });
    rows.element.append(install.element, fps.element);
    fps.refresh();
    const unplaced = markup(rows.element);
    const { placed } = rows.place(
      { artPixel: 3, origin: { x: 8, y: 447 }, project: { x: grid, y: grid }, width: 330 },
      [install, fps],
    );
    const state = [
      unplaced,
      rows.element.getAttribute("style"),
      markup(fps.element),
      JSON.stringify(placed.list),
      JSON.stringify(placed.rows[1]),
    ].join("\n");
    rows.element.remove();
    expect(digest(state)).toBe("a272174fbff4699da8bb7caf69b0ea6876ac4ba2fd24c972aa7f2cae02ceae78");
  });

  it("get the same modal frame markup with a kit footer", () => {
    const frame = createModalFrame(document, { id: "leave", title: "Leave" });
    const stay = document.createElement("button");
    const leave = document.createElement("button");
    frame.footer.element.append(stay, leave);
    const close = document.createElement("button");
    document.body.append(frame.element);
    frame.layout(
      {
        close: { face: { height: 24, width: 24, x: 6, y: 6 } },
        content: { height: 540, width: 960, x: 0, y: 0 },
        families: { medium: 500 },
        family: "medium",
      },
      {
        body: 120,
        close,
        footer: {
          actions: [
            { element: stay, role: "secondary", size: { height: 48, width: 90 } },
            { element: leave, role: "primary", size: { height: 48, width: 100 } },
          ],
          context: { align: "edges" },
        },
        title: { height: 28 },
      },
    );
    const state = markup(frame.element);
    frame.element.remove();
    expect(digest(state)).toBe("fc524cf25c0cd8e9ddad233ba00bec964ed510bc5da7e4cbf621616321ab20ef");
  });
});
