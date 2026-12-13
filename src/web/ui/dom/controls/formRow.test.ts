// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FORM_ROW_ATTRIBUTES,
  FORM_ROW_ICON_TEXT_GAP,
  FORM_ROW_SPACING,
} from "../../../../ui/layout/formRow.ts";
import * as refusalCue from "../refusalCue.ts";
import { REFUSAL_ATTRIBUTES } from "../refusalCue.ts";
import {
  createFormHeading,
  createFormRow,
  createFormRows,
  createSwitchGlyph,
  FORM_ROW_ACTION_ATTRIBUTE,
  FORM_ROW_CLASS,
  FORM_ROW_FACE_CLASS,
  FORM_ROW_ICON_CLASS,
  FORM_ROW_LABEL_CLASS,
  FORM_ROW_PRESS_DIP_ATTRIBUTE,
  FORM_ROW_TEXT_CLASS,
  FORM_ROW_VALUE_CLASS,
  FORM_ROWS_CLASS,
  type FormRowState,
  pixelAlignedSwitchTrackEnd,
  SWITCH_CLASS,
  SWITCH_GLYPH_ATTRIBUTE,
  SWITCH_GLYPH_CLASS,
} from "./formRow.ts";
import { placedDividers } from "./placedRows.ts";

// The kit cue's functions, passed through as spies, so a test can prove a row never calls them.
vi.mock("../refusalCue.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../refusalCue.ts")>();
  return {
    ...original,
    refuse: vi.fn(original.refuse),
    refusing: vi.fn(original.refusing),
    stopRefusal: vi.fn(original.stopRefusal),
  };
});

describe("pixelAlignedSwitchTrackEnd", () => {
  const track = {
    checked: false,
    devicePixelRatio: 2.625,
    disabled: false,
    forcedColors: false,
    trackStart: 250.00000762939453,
    trackEnd: 282.0000057220459,
    trackInlineStart: 882,
    trackInlineEnd: 945.9999961853027,
  };

  it("accepts the device-grid edge despite fractional multiplication noise", () => {
    expect(pixelAlignedSwitchTrackEnd(track)).toBe(282);
    expect(pixelAlignedSwitchTrackEnd(track, { bottom: 15, height: 16, width: 32 })).toBe(280);
  });

  it("rejects a genuinely fractional track origin", () => {
    expect(
      pixelAlignedSwitchTrackEnd({ ...track, trackStart: 250.0625, trackEnd: 282.0625 }),
    ).toBeUndefined();
  });
});

const rule = { holdMs: 500, slopPx: 5 };
const css = readFileSync(join(import.meta.dirname, "formRow.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.clearAllMocks();
});

const CUE = { shake: 2, stepMs: 50, steps: 4 };

// A click as a pointer (detail 1) or as Enter, Space or click() (detail 0) delivers it.
const click = (element: HTMLElement, detail: 0 | 1) =>
  element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail }));

describe("createFormRows", () => {
  it("centres measured switch stacks before snapping and keeps the same hit boxes on toggle", () => {
    const list = createFormRows(document, {
      columnGap: 4,
      height: 48,
      spacing: FORM_ROW_SPACING,
      switch: { height: 16, width: 24 },
      value: { height: 30, track: 36 },
    });
    let checked = false;
    const first = createFormRow(document, {
      getAction: () => ({
        activate: () => {
          checked = !checked;
        },
      }),
      getState: () => ({ checked, value: checked ? "On" : "Off" }),
      label: "FPS counter",
      rule,
      switch: true,
    });
    const second = createFormRow(document, {
      getAction: () => null,
      getState: () => ({ checked: true, value: "On" }),
      label: "Reduced motion",
      rule,
      switch: true,
    });
    list.element.append(first.element, second.element);
    document.body.append(list.element);
    first.element.focus();
    const snap = (edge: number) => Math.round(edge * 1.5);
    const context = { artPixel: 2, project: { x: snap, y: snap }, width: 280 };
    const place = () =>
      list.place(context, [
        {
          element: first.element,
          painted: { bottom: 47, top: 0 },
          valueHeight: checked ? 31.40625 : 31,
        },
        { element: second.element, valueHeight: 31.40625 },
      ]);
    const offset = (row: HTMLElement) => row.style.getPropertyValue("--ui-form-value-offset");
    const before = place();
    expect([offset(first.element), offset(second.element)]).toEqual(["13", "12"]);
    expect(before.units.rows[1]!.stack.height).toBe(31.40625);
    expect(before.placed.rows[0]!.switch!.height).toBe(32);
    click(first.element, 0);
    first.refresh();
    const after = place();
    expect([offset(first.element), offset(second.element)]).toEqual(["12", "12"]);
    expect(first.element.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(first.element);
    expect(after.placed.rows.map(({ row }) => row)).toEqual(
      before.placed.rows.map(({ row }) => row),
    );

    expect(() =>
      list.place(context, [{ element: first.element, valueHeight: Number.NaN }]),
    ).toThrow(RangeError);
    expect(offset(first.element)).toBe("12");
    list.place(context, [first, second]);
    expect(offset(first.element)).toBe("14");
    expect(first.element.hasAttribute("data-ui-form-measured-value")).toBe(false);
    first.dispose();
    second.dispose();
    list.element.remove();
  });

  it("shares caller-supplied spacing across text and state in flow and projected rows", () => {
    const layout = {
      columnGap: 4,
      gap: 8,
      height: 48,
      spacing: { ...FORM_ROW_SPACING, dividerThickness: 1 },
      switch: { height: 16, width: 24 },
      value: { gap: 10, track: 36 },
    };
    const rows = createFormRows(document, layout);
    const createRow = () =>
      createFormRow(document, {
        getAction: () => null,
        getState: () => ({ checked: false, value: "Off" }),
        label: "Sound",
        note: "Adjust what plays in the game.",
        rule,
        switch: true,
      });
    // In flow the list publishes both gaps, even when old callers supply legacy lengths.
    expect(rows.element.style.getPropertyValue("--ui-form-rows-gap")).toBe("25");
    expect(rows.element.style.getPropertyValue("--ui-form-label-gap")).toBe("8");
    expect(rows.element.style.getPropertyValue("--ui-form-value-gap")).toBe("8");

    const row = createRow();
    const second = createRow();
    rows.element.append(row.element, second.element);
    const scale = (value: number) => Math.round(value * 1.5);
    const project = { x: scale, y: scale };
    const context = { project, width: 280 };
    rows.place(context, [row, second]);
    expect(row.element.style.getPropertyValue("--ui-form-label-gap")).toBe("12");
    expect(row.element.style.getPropertyValue("--ui-form-value-gap")).toBe("12");
    row.setInkSpacing({ controlStateInsetPx: 3, iconTopPx: 2, labelNoteInsetPx: 8 });
    expect(row.element.style.getPropertyValue("--ui-form-note-inset-px")).toBe("8");
    expect(row.element.style.getPropertyValue("--ui-form-state-inset-px")).toBe("3");
    expect(row.element.style.getPropertyValue("--ui-form-icon-top-px")).toBe("2");
    expect(row.element.hasAttribute("data-ui-form-icon-ink")).toBe(true);
    expect(() => row.setInkSpacing({ labelNoteInsetPx: Number.NaN })).toThrow(RangeError);
    expect(row.element.style.getPropertyValue("--ui-form-note-inset-px")).toBe("8");
    row.setInkSpacing();
    expect(row.element.style.getPropertyValue("--ui-form-note-inset-px")).toBe("");
    expect(row.element.style.getPropertyValue("--ui-form-state-inset-px")).toBe("");
    expect(row.element.hasAttribute("data-ui-form-icon-ink")).toBe(false);
    const divider = rows.element.querySelector(".ui-form-row-divider");
    expect(divider?.getAttribute("aria-hidden")).toBe("true");
    expect(placedDividers.get(second.element)).toBe(divider);
    second.element.hidden = true;
    rows.place(context, [row, second]);
    expect(rows.element.querySelector(".ui-form-row-divider")).toBeNull();
    expect(placedDividers.has(second.element)).toBe(false);
    row.dispose();
    second.dispose();
  });

  it("can center the flowing value stack independently and clear the opt-in", () => {
    const layout = { align: "start", columnGap: 4, height: 48, value: { state: "end" } } as const;
    const rows = createFormRows(document, layout);
    const attribute = "data-ui-form-flow-value-center";
    expect(rows.element.hasAttribute(attribute)).toBe(false);
    rows.setLayout({ ...layout, value: { ...layout.value, flowAlign: "center" } });
    expect(rows.element.hasAttribute(attribute)).toBe(true);
    expect(rows.element.getAttribute(FORM_ROW_ATTRIBUTES.align)).toBe("start");
    expect(rows.element.getAttribute(FORM_ROW_ATTRIBUTES.state)).toBe("end");
    rows.setLayout(layout);
    expect(rows.element.hasAttribute(attribute)).toBe(false);
  });

  it("writes the layout on the list and clears lengths a later layout leaves out", () => {
    const rows = createFormRows(
      document,
      {
        columnGap: 4,
        height: 48,
        icon: { size: 16, slot: 16 },
        iconTextGap: FORM_ROW_ICON_TEXT_GAP,
      },
      { className: "game-rows" },
    );
    expect(rows.element.className).toBe(`game-rows ${FORM_ROWS_CLASS}`);
    expect(rows.element.getAttribute(FORM_ROW_ATTRIBUTES.icons)).toBe("slot");
    expect(rows.element.style.getPropertyValue("--ui-form-icon-slot")).toBe("16");
    expect(rows.element.getAttribute("data-ui-form-icon-text-gap")).toBe("");
    expect(rows.element.style.getPropertyValue("--ui-form-icon-text-gap")).toBe("8");
    expect(rows.element.style.getPropertyValue("--ui-form-row-column-gap")).toBe("4");
    rows.setLayout({ columnGap: 4, height: 48, value: { state: "end" } });
    expect(rows.element.getAttribute(FORM_ROW_ATTRIBUTES.icons)).toBe("none");
    expect(rows.element.getAttribute(FORM_ROW_ATTRIBUTES.state)).toBe("end");
    expect(rows.element.style.getPropertyValue("--ui-form-icon-slot")).toBe("");
    expect(rows.element.getAttribute("data-ui-form-icon-text-gap")).toBeNull();
    expect(rows.element.style.getPropertyValue("--ui-form-icon-text-gap")).toBe("");
    expect(() => rows.setLayout({ columnGap: 0.5, height: 48 })).toThrow(RangeError);
    expect(rows.element.getAttribute(FORM_ROW_ATTRIBUTES.state)).toBe("end");
  });
});

describe("createFormRow", () => {
  it("makes the whole row one switch named by its label, its stack decorative", () => {
    let state: FormRowState = { checked: false, value: "Off" };
    const activate = vi.fn(() => {
      state = { checked: true, value: "On" };
    });
    const icon = document.createElement("img");
    const row = createFormRow(document, {
      getAction: () => ({ activate }),
      getState: () => state,
      icon,
      label: "FPS counter",
      note: "Shows frames per second.",
      rule,
      switch: true,
    });
    const { element } = row;
    expect(element.tagName).toBe("BUTTON");
    expect(element.classList.contains(FORM_ROW_CLASS)).toBe(true);
    expect(element.getAttribute("role")).toBe("switch");
    expect(element.getAttribute("aria-checked")).toBe("false");
    expect(element.hasAttribute("aria-pressed")).toBe(false);
    expect([...element.children].map((child) => child.className)).toEqual([
      FORM_ROW_ICON_CLASS,
      FORM_ROW_TEXT_CLASS,
      FORM_ROW_VALUE_CLASS,
    ]);
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(row.label.className).toBe(FORM_ROW_LABEL_CLASS);
    expect(row.label.textContent).toBe("FPS counter");
    expect(row.label.hasAttribute(REFUSAL_ATTRIBUTES.label)).toBe(true);
    expect(row.switch?.classList.contains(SWITCH_CLASS)).toBe(true);
    expect(row.switch?.parentElement).toBe(row.value);
    expect(row.state.textContent).toBe("Off");
    expect(row.state.getAttribute("aria-hidden")).toBe("true");
    expect(row.note.getAttribute("aria-hidden")).toBe("true");
    expect(element.getAttribute("aria-describedby")).toBe(row.note.id);
    // Only the label is read as the name: every other cell's text is hidden from it.
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const named: string[] = [];
    while (walker.nextNode()) {
      if (walker.currentNode.parentElement?.closest("[aria-hidden]") === null) {
        named.push(walker.currentNode.textContent ?? "");
      }
    }
    expect(named).toEqual(["FPS counter"]);
    document.body.append(element);
    element.click();
    row.refresh();
    expect(activate).toHaveBeenCalledOnce();
    expect(element.getAttribute("aria-checked")).toBe("true");
    expect(row.state.textContent).toBe("On");
    row.dispose();
  });

  it("shows a note of several lines, each its own block, and one line as plain text", () => {
    const row = createFormRow(document, {
      getAction: () => null,
      label: "Laser",
      note: ["Level 2", "", "Needs a weapon slot"],
      rule,
    });
    const lines = [...row.note.children];
    expect(lines.map((line) => [line.className, line.textContent])).toEqual([
      ["ui-form-row-note-line", "Level 2"],
      ["ui-form-row-note-line", "Needs a weapon slot"],
    ]);
    expect(row.note.hidden).toBe(false);
    expect(row.element.getAttribute("aria-describedby")).toBe(row.note.id);
    row.setNote(["Level 3"]);
    expect(row.note.children).toHaveLength(0);
    expect(row.note.textContent).toBe("Level 3");
    row.setNote([]);
    expect(row.note.hidden).toBe(true);
    expect(row.element.hasAttribute("aria-describedby")).toBe(false);
    expect(() =>
      createFormRow(document, {
        action: { size: { height: 33, width: 145 } },
        getAction: () => null,
        label: "Install",
        note: ["", "Note"],
        rule,
      }),
    ).toThrow(RangeError);
  });

  it("writes a row's own value offset for a flowing list and its placed entry", () => {
    const row = createFormRow(document, {
      getAction: () => null,
      label: "Ghost",
      rule,
      switch: true,
      valueOffset: 3,
    });
    expect(row.element.style.getPropertyValue("--ui-form-value-offset")).toBe("3");
    expect(() =>
      createFormRow(document, { getAction: () => null, label: "x", rule, valueOffset: -1 }),
    ).toThrow(RangeError);
  });

  it("describes a value row by its note and value, and updates its text", () => {
    const row = createFormRow(document, {
      getAction: () => null,
      getState: () => ({ value: "Large" }),
      label: "Text size",
      rule,
    });
    const { element } = row;
    expect(element.hasAttribute("role")).toBe(false);
    expect(row.switch).toBeUndefined();
    expect(element.getAttribute("aria-describedby")).toBe(row.state.id);
    expect(row.note.hidden).toBe(true);
    row.setNote("Scales the text.");
    expect(element.getAttribute("aria-describedby")).toBe(`${row.note.id} ${row.state.id}`);
    row.setNote(undefined);
    expect(element.getAttribute("aria-describedby")).toBe(row.state.id);
    row.setLabel("Type size");
    expect(row.label.textContent).toBe("Type size");
    expect(row.label.classList.contains("ui-control-label")).toBe(false);
    expect(row.label.parentElement?.className).toBe(FORM_ROW_TEXT_CLASS);
  });

  it("keeps the kit button's unavailable and disabled states", () => {
    const onUnavailable = vi.fn();
    const row = createFormRow(document, {
      getAction: () => ({ activate: vi.fn() }),
      getState: () => ({ availability: { kind: "unavailable", reason: "Not on this device" } }),
      label: "Vibration",
      onUnavailable,
      rule,
      switch: true,
    });
    document.body.append(row.element);
    expect(row.element.getAttribute("aria-disabled")).toBe("true");
    row.element.click();
    expect(onUnavailable).toHaveBeenCalledWith("Not on this device");
    expect(row.state.hidden).toBe(true);
  });

  it.each([
    ["value", false],
    ["switch", true],
  ])(
    "plays the game's refuse on each key, pointer and hold refusal of a %s row",
    (_kind, isSwitch) => {
      let reduced = false;
      let current = true;
      const activate = vi.fn();
      const refuse = vi.fn();
      const row = createFormRow(document, {
        getAction: () => (current ? { activate } : null),
        getState: () => ({ availability: { kind: "refused" }, checked: false, value: "Off" }),
        label: "Vibration",
        refusal: { reducedMotion: () => reduced, refuse },
        rule,
        switch: isSwitch,
      });
      const { element } = row;
      document.body.append(element);
      expect(element.getAttribute("aria-disabled")).toBe("true");
      expect(element.tabIndex).toBe(0);
      expect(click(element, 0)).toBe(false);
      expect(refuse.mock.calls).toEqual([[false, element]]);
      reduced = true;
      click(element, 1);
      row.holdAction()!.hold!();
      row.holdAction()!.activate();
      expect(refuse.mock.calls).toEqual([
        [false, element],
        [true, element],
        [true, element],
        [true, element],
      ]);
      current = false;
      click(element, 1);
      expect(row.holdAction()).toBeNull();
      expect(refuse).toHaveBeenCalledTimes(4);
      expect(activate).not.toHaveBeenCalled();
      row.dispose();
      expect(element.hasAttribute(REFUSAL_ATTRIBUTES.red)).toBe(false);
      expect(refusalCue.refuse).not.toHaveBeenCalled();
      expect(refusalCue.refusing).not.toHaveBeenCalled();
      expect(refusalCue.stopRefusal).not.toHaveBeenCalled();
    },
  );

  it("gives pointer refusal to the caller's onPointerRefusal only, never the kit cue", () => {
    const onPointerRefusal = vi.fn();
    const refuse = vi.fn();
    const row = createFormRow(document, {
      getAction: () => ({ activate: vi.fn() }),
      getState: () => ({ availability: { kind: "pointer-refusal" }, checked: true, value: "On" }),
      label: "Vibration",
      onPointerRefusal,
      refusal: { reducedMotion: () => false, refuse },
      rule,
      switch: true,
    });
    const { element } = row;
    document.body.append(element);
    expect(element.tabIndex).toBe(-1);
    expect(element.getAttribute("aria-disabled")).toBe("true");
    click(element, 1);
    row.holdAction()!.activate();
    expect(onPointerRefusal).toHaveBeenCalledTimes(2);
    click(element, 0);
    expect(onPointerRefusal).toHaveBeenCalledTimes(2);
    expect(refuse).not.toHaveBeenCalled();
    expect(refusalCue.refuse).not.toHaveBeenCalled();
    expect(refusalCue.refusing).not.toHaveBeenCalled();
    expect(refusalCue.stopRefusal).not.toHaveBeenCalled();
  });

  it("plays the kit cue by default, leaving a playing cue to finish, as 0.88.0 did", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const row = createFormRow(document, {
      getAction: () => ({ activate: vi.fn() }),
      getState: () => ({ availability: { kind: "refused" }, checked: false, value: "Off" }),
      label: "Vibration",
      refusal: { cue: CUE, reducedMotion: () => true },
      rule,
      switch: true,
    });
    const { element } = row;
    document.body.append(element);
    click(element, 0);
    expect(element.hasAttribute(REFUSAL_ATTRIBUTES.red)).toBe(true);
    vi.advanceTimersByTime(150);
    click(element, 1);
    vi.advanceTimersByTime(50);
    expect(element.hasAttribute(REFUSAL_ATTRIBUTES.red)).toBe(false);
    expect(vi.mocked(refusalCue.refuse).mock.calls).toEqual([[CUE, true, element]]);
    row.dispose();
  });
});

describe("one-action rows and press dips", () => {
  it("hosts one face in the row, which stays the button and its whole press target", () => {
    const activate = vi.fn();
    const icon = document.createElement("img");
    const row = createFormRow(document, {
      action: { className: "game-face", role: "secondary", size: { height: 33, width: 145 } },
      getAction: () => ({ activate }),
      getState: () => ({ value: "ignored" }),
      icon,
      label: "Install",
      rule,
    });
    document.body.append(row.element);
    const { element, face } = row;
    expect(element.hasAttribute(FORM_ROW_ACTION_ATTRIBUTE)).toBe(true);
    expect(element.getAttribute("data-ui-button-role")).toBe("secondary");
    expect([...element.children]).toEqual([face]);
    expect(face?.className).toBe(`game-face ${FORM_ROW_FACE_CLASS} ui-button-face`);
    expect(face?.firstElementChild?.firstElementChild).toBe(icon);
    expect(row.label.parentElement).toBe(face);
    expect(row.label.textContent).toBe("Install");
    expect(element.hasAttribute("aria-describedby")).toBe(false);
    expect(element.style.getPropertyValue("--ui-form-action-width")).toBe("145");
    expect(element.style.getPropertyValue("--ui-form-action-height")).toBe("33");
    element.click();
    expect(activate).toHaveBeenCalledOnce();
    expect(() => row.setNote("A note")).toThrow(RangeError);
    const base = { getAction: () => null, label: "Install", rule };
    const size = { height: 33, width: 145 };
    expect(() => createFormRow(document, { ...base, action: { size }, switch: true })).toThrow(
      RangeError,
    );
    expect(() => createFormRow(document, { ...base, action: { size }, note: "Note" })).toThrow(
      RangeError,
    );
    expect(() =>
      createFormRow(document, { ...base, action: { size: { height: 0, width: 4 } } }),
    ).toThrow(RangeError);
  });

  it("marks a row that dips with its dip in units, and only such rows", () => {
    const dipping = createFormRow(document, {
      getAction: () => null,
      label: "Sound",
      pressDip: 1,
      rule,
    });
    expect(dipping.element.hasAttribute(FORM_ROW_PRESS_DIP_ATTRIBUTE)).toBe(true);
    expect(dipping.element.style.getPropertyValue("--ui-form-row-press-dip")).toBe("1");
    const still = createFormRow(document, { getAction: () => null, label: "Size", rule });
    expect(still.element.hasAttribute(FORM_ROW_PRESS_DIP_ATTRIBUTE)).toBe(false);
    expect(still.element.getAttribute("style")).toBeNull();
    expect(() =>
      createFormRow(document, { getAction: () => null, label: "Sound", pressDip: -1, rule }),
    ).toThrow(RangeError);
  });

  it("dips a pressed row's art but never a disabled row's, and leaves a face to the theme", () => {
    const dip = /:where\(\s*(\.ui-form-row\[data-ui-form-press-dip\][^{]*)\)\s*\{([^}]*)\}/.exec(
      css,
    );
    expect(dip?.[1]).toContain('[data-ui-pressed]:not(:disabled, [aria-disabled="true"])');
    expect(dip?.[1]).toContain("> :not(.ui-button-face)");
    expect(dip?.[2]).toContain(
      "translate: 0 calc(var(--ui-form-row-press-dip, 0) * var(--ui-form-length))",
    );
  });
});

describe("Canvas switch status", () => {
  it("keeps native status when layout cannot be observed", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    try {
      const row = createFormRow(document, {
        getAction: () => null,
        getState: () => ({ checked: true, value: "On" }),
        label: "Sound",
        rule,
        switch: true,
        switchStatusCanvas: { trackPaintEnd: () => 16 },
      });
      document.body.append(row.element);
      row.refresh();
      expect(row.refreshSwitchStatusCanvas?.()).toBe(false);
      expect(row.state.textContent).toBe("On");
      expect(row.element.getAttribute("aria-checked")).toBe("true");
      expect(row.element.querySelector("canvas")).toBeNull();
      row.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("a switch glyph", () => {
  it("draws the kit glyph's off and on parts in the switch track", () => {
    const glyph = createSwitchGlyph(document);
    expect(glyph.getAttribute("viewBox")).toBe("0 0 32 16");
    expect(glyph.classList.contains(SWITCH_GLYPH_CLASS)).toBe(true);
    expect(glyph.getAttribute("aria-hidden")).toBe("true");
    const off = glyph.querySelector('[data-ui-switch-state="off"] circle')!;
    const on = glyph.querySelector('[data-ui-switch-state="on"] circle')!;
    expect(Number(off.getAttribute("cx"))).toBeLessThan(Number(on.getAttribute("cx")));
    let checked = false;
    const row = createFormRow(document, {
      getAction: () => ({ activate: () => (checked = !checked) }),
      getState: () => ({ checked, value: checked ? "On" : "Off" }),
      label: "Sound",
      rule,
      switch: true,
      switchGlyph: glyph,
    });
    expect(row.switch!.firstElementChild).toBe(glyph);
    expect(row.switch!.hasAttribute(SWITCH_GLYPH_ATTRIBUTE)).toBe(true);
    expect(row.element.getAttribute("aria-checked")).toBe("false");
  });

  it("takes a glyph only on a switch row", () => {
    expect(() =>
      createFormRow(document, {
        getAction: () => null,
        label: "Level",
        rule,
        switchGlyph: createSwitchGlyph(document),
      }),
    ).toThrow(RangeError);
  });

  it("shows the part for the row's state, without art, in theme or system colours", () => {
    expect(css).toMatch(
      /:where\(\.ui-switch\[data-ui-switch-glyph\]\) \{\s*background-image: none;/,
    );
    expect(css).toContain(
      '.ui-form-row:not([aria-checked="true"]) .ui-switch [data-ui-switch-state="on"]',
    );
    expect(css).toContain(
      '.ui-form-row[aria-checked="true"] .ui-switch [data-ui-switch-state="off"]',
    );
    expect(css).toContain("fill: var(--ui-switch-track-on, var(--ui-switch-track, currentColor))");
    const forced = css.slice(css.indexOf("@media (forced-colors: active)"));
    expect(forced).toContain("fill: Highlight");
  });
});

describe("formRow.css", () => {
  it("matches only through zero-specificity selectors, with no literals", () => {
    const selectors = [...css.matchAll(/(^|\n)\s*([^@{}\s][^{}]*)\{/g)].map((match) =>
      match[2]!.trim(),
    );
    expect(selectors.length).toBeGreaterThan(10);
    for (const selector of selectors) {
      expect(selector, selector).toMatch(/^:where\(/);
    }
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|hsl)a?\(/i);
    expect(css).not.toMatch(/\b(outline|box-shadow)\s*:/);
    expect(css.replace(/\* -?1px\b|--ui-form-length: 1px;/g, "")).not.toMatch(/\d(px|rem|em)\b/);
  });

  it("sizes the value column by CSS and shares it across rows", () => {
    expect(css).toContain("[value] var(--ui-form-value-track, max-content)");
    expect(css).toContain("grid-template-columns: subgrid");
    expect(css).toContain("var(--ui-form-rows-gap)");
  });

  it("keeps rows' fills to the theme with a clear idle face and no dip", () => {
    const list = /:where\(\.ui-form-rows\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(list).toContain("--ui-colour-button-face: transparent");
    expect(list).toContain("--ui-button-press-dip: 0");
    const row = /:where\(\.ui-form-row\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(row).not.toMatch(/(^|\s)(background|background-color|color)\s*:/m);
  });

  // A centred state word takes the switch's own side margins, so both share one centre: the
  // switch's right margin rounded up to whole units and the rest on its left, less the word's
  // right bearing on the right; in a placed list the switch's placed start and end. Chromium
  // checks the layout (tests/e2e/form-switch-centre.ts).
  it("centres a centred state word on its switch, flowing or placed", () => {
    const flat = css.replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
    const body = (selector: string) =>
      new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`).exec(
        flat,
      )?.[1];
    const spare = "(100% - var(--ui-switch-width) * var(--ui-form-length)) / 2";
    const switchRule = body(':where(.ui-form-rows[data-ui-form-state="center"] .ui-switch)');
    expect(switchRule).toContain(`round(up, ${spare}, var(--ui-form-length))`);
    const word = body(
      ':where(.ui-form-rows[data-ui-form-state="center"] .ui-form-row:has(.ui-switch) .ui-form-row-state)',
    );
    expect(word).toContain(
      `margin-right: calc(round(up, ${spare}, var(--ui-form-length)) - ` +
        "var(--ui-form-state-bearing, 0) * var(--ui-form-length));",
    );
    expect(word).toContain(`margin-left: round(down, ${spare}, var(--ui-form-length));`);
    const placed = body(
      ':where(.ui-form-rows[data-ui-form-projected][data-ui-form-state="center"] ' +
        ".ui-form-row:has(.ui-switch) .ui-form-row-state)",
    );
    expect(placed).toContain(
      "margin-right: calc((var(--ui-form-switch-end, 0) - var(--ui-form-state-bearing, 0)) * " +
        "var(--ui-form-length));",
    );
    expect(placed).toContain(
      "margin-left: calc(var(--ui-form-switch-start, 0) * var(--ui-form-length));",
    );
    expect(flat.indexOf(placed!)).toBeGreaterThan(flat.indexOf(word!));
  });

  it("centres a one-action row's face in the whole row, without the list's padding", () => {
    const action = /:where\(\.ui-form-row\[data-ui-form-action\]\)\s*\{([^}]*)\}/.exec(css)?.[1];
    expect(action).toMatch(/(^|\s)padding: 0;/);
    expect(css.indexOf("padding: 0;")).toBeGreaterThan(css.indexOf("padding: calc("));
  });
});

describe("createFormHeading", () => {
  it("heads a section across the list's columns and takes no presses when placed", () => {
    const rows = createFormRows(document, {
      columnGap: 4,
      height: 48,
      value: { track: 40 },
    });
    const heading = createFormHeading(document, { text: "Cheats" });
    const row = createFormRow(document, { getAction: () => null, label: "Ghost", rule });
    rows.element.append(heading.element, row.element);
    document.body.append(rows.element);
    expect(heading.element.tagName).toBe("H3");
    expect(heading.element.classList.contains("ui-form-heading")).toBe(true);
    const { units } = rows.place({ project: { x: (x) => x, y: (y) => y }, width: 200 }, [
      { element: heading.element, height: 24 },
      { element: row.element },
    ]);
    expect(units.rows.map(({ row: box }) => [box.y, box.height])).toEqual([
      [0, 24],
      [32, 48],
    ]);
    expect(heading.element.style.getPropertyValue("--ui-form-row-height")).toBe("24");
    heading.setText("Debug");
    expect(heading.element.textContent).toBe("Debug");
    expect(() => createFormHeading(document, { level: 1 as 2, text: "x" })).toThrow(RangeError);
    rows.element.remove();
  });
});
