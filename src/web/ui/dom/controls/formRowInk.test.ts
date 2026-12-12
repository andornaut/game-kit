// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import { createFormRow, createFormRows } from "./formRow.ts";
import {
  balanceFormRowLeading,
  type FormRowInkContext,
  measureFormRowPaint,
} from "./formRowInk.ts";
import { placedDividers } from "./placedRows.ts";

const rule = { holdMs: 500, slopPx: 5 };
const FACE = { ascent: 0.8, descent: 0.2 } as const;

function drawBox(
  element: Pick<Element, "getBoundingClientRect">,
  box: { height: number; width: number; x: number; y: number },
) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
    ...box,
    bottom: box.y + box.height,
    left: box.x,
    right: box.x + box.width,
    toJSON: () => ({}),
    top: box.y,
  });
}

// The page frame as frameTurnLandscapeGame.css draws it on a 390x844 portrait page, <body> turned
// by 90 about its top-left onto the page, or unturned.
let turned = false;
function turnFrame(): void {
  turned = true;
  const read = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((target, pseudo) =>
    target === document.body
      ? ({ transform: "matrix(0, 1, -1, 0, 390, 0)" } as CSSStyleDeclaration)
      : read(target, pseudo),
  );
  drawBox(document.body, { height: 844, width: 390, x: 0, y: 0 });
}

// A box 100 wide from the frame's left edge, top to top + height down the frame, drawn on the
// page: turned by 90, the frame's x runs down the page and its y from right to left.
function placeBox(element: Element, top: number, height: number): void {
  drawBox(
    element,
    turned
      ? { height: 100, width: height, x: 390 - top - height, y: 0 }
      : { height, width: 100, x: 0, y: top },
  );
}

// Every glyph run's ink reaches 8 above its baseline and 2 below.
function measure() {
  const fonts: string[] = [];
  const context = {
    set font(font: string) {
      fonts.push(font);
    },
    measureText: () => ({ actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
  };
  return { context: context as unknown as CanvasRenderingContext2D, fonts };
}

// A switch row with a two-line note, its text at 10 px on 16 px lines, at 2 CSS px per unit.
function switchRow(rows = createFormRows(document, { columnGap: 8, height: 48 })) {
  const row = createFormRow(document, {
    getAction: () => null,
    getState: () => ({ checked: true, value: "On" }),
    label: "Laser",
    note: ["Level 2", "Needs a mount"],
    rule,
    switch: true,
  });
  rows.element.append(row.element);
  document.body.append(rows.element);
  for (const part of [row.label, row.note, row.state]) {
    part.style.fontSize = "10px";
    part.style.lineHeight = "16px";
  }
  placeBox(row.element, 100, 96);
  placeBox(row.label, 110, 16);
  placeBox(row.note, 130, 32);
  placeBox(row.switch!, 120, 32);
  placeBox(row.state, 150, 16);
  placeBox(row.value, 120, 50);
  return row;
}

afterEach(() => {
  turned = false;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("measureFormRowPaint", () => {
  it("gives the ink insets, the painted bounds and the value stack height", () => {
    const row = switchRow();
    const { context, fonts } = measure();
    // Baseline (16 + 0.6 x 10) / 2 = 11: 3 px clear above the ink and 3 below.
    expect(measureFormRowPaint({ fontFace: FACE, measure: context, unit: 2 }, row)).toEqual({
      ink: { controlStateInsetPx: 3, labelNoteInsetPx: 6 },
      labelInkTopPx: 13,
      // Label ink from 13 px, state ink to 50 + 16 - 3 = 63 px: units 6.5 down and 31.5 up.
      painted: { bottom: 32, top: 6 },
      valueHeight: 25,
    });
    expect(fonts.every((font) => font.includes("10px"))).toBe(true);
  });

  it("measures a row in a turned frame in the frame's axes", () => {
    turnFrame();
    const row = switchRow();
    const { context } = measure();
    expect(measureFormRowPaint({ fontFace: FACE, measure: context, unit: 2 }, row)).toEqual({
      ink: { controlStateInsetPx: 3, labelNoteInsetPx: 6 },
      labelInkTopPx: 13,
      painted: { bottom: 32, top: 6 },
      valueHeight: 25,
    });
  });

  it("skips a hidden note and an empty state word", () => {
    const row = switchRow();
    row.setNote(undefined);
    row.state.textContent = "";
    const { context } = measure();
    const paint = measureFormRowPaint({ fontFace: FACE, measure: context, unit: 2 }, row);
    expect(paint.ink).toEqual({});
    // Label ink 13 to 23 px and the switch 20 to 52 px.
    expect(paint.painted).toEqual({ bottom: 26, top: 6 });
    expect(paint.valueHeight).toBe(25);
  });

  it("gives the label's ink top from the padded content, where iconTopPx places the icon", () => {
    const row = switchRow();
    row.element.style.borderTop = "2px solid";
    row.element.style.paddingTop = "6px";
    const { context } = measure();
    const paint = measureFormRowPaint({ fontFace: FACE, measure: context, unit: 2 }, row);
    // Label ink 13 px below the row's top, 2 + 6 below which its content starts.
    expect(paint.labelInkTopPx).toBe(5);
    expect(paint.ink).not.toHaveProperty("iconTopPx");
    row.label.hidden = true;
    expect(
      measureFormRowPaint({ fontFace: FACE, measure: context, unit: 2 }, row),
    ).not.toHaveProperty("labelInkTopPx");
  });

  it("balances the leading group against a fixed value and refits from the unshifted layout", () => {
    const row = switchRow();
    const list = row.element.parentElement!;
    list.setAttribute("data-ui-form-projected", "");
    list.setAttribute("data-ui-form-spacing", "");
    const icon = document.createElement("span");
    icon.className = "ui-form-row-icon";
    const glyph = document.createElement("span");
    const secondGlyph = document.createElement("span");
    icon.append(glyph, secondGlyph);
    row.element.append(icon);
    placeBox(glyph, 100, 20);
    placeBox(secondGlyph, 158, 4);
    const { context } = measure();
    const plain = { fontFace: FACE, measure: context, unit: 2 };
    const fit = () => balanceFormRowLeading(plain, 25, [row]).paints[0]!;
    const property = "--ui-form-leading-offset-px";
    expect(measureFormRowPaint(plain, row).painted).toEqual({ bottom: 32, top: 0 });
    expect(measureFormRowPaint(plain, row).ink).not.toHaveProperty("leadingOffsetPx");
    const paint = fit();
    // With the second glyph, the leading bounds are [0, 62). The fixed value is
    // [20, 63). Shifting 17 gives [17, 79), which is already the union.
    expect(paint.ink.leadingOffsetPx).toBeCloseTo(17, 5);
    expect(paint.painted).toEqual({ bottom: 40, top: 8 });
    expect(paint.valueHeight).toBe(25);
    row.setInkSpacing(paint.ink);
    expect(Number(row.element.style.getPropertyValue(property))).toBeCloseTo(17, 5);
    const unshiftedBox = secondGlyph.getBoundingClientRect();
    vi.mocked(secondGlyph.getBoundingClientRect).mockImplementation(() => {
      const offset = Math.round(Number(row.element.style.getPropertyValue(property)));
      return { ...unshiftedBox, y: unshiftedBox.y + offset };
    });
    expect(fit()).toEqual(paint);
    expect(Number(row.element.style.getPropertyValue(property))).toBeCloseTo(17, 5);

    placeBox(row.element, 100, 100);
    const taller = fit();
    expect(taller.ink.leadingOffsetPx).toBeCloseTo(19, 5);
    expect(taller.painted).toEqual({ bottom: 41, top: 9 });
    expect(taller.valueHeight).toBe(25);
    row.setInkSpacing(measureFormRowPaint(plain, row).ink);
    expect(row.element.style.getPropertyValue(property)).toBe("");
    expect(row.element.hasAttribute("data-ui-form-leading-balance")).toBe(false);
  });

  it("uses the laid-out text baseline to avoid moving the nearly balanced narrow row", () => {
    const row = switchRow();
    const list = row.element.parentElement!;
    list.setAttribute("data-ui-form-projected", "");
    list.setAttribute("data-ui-form-spacing", "");
    row.setLabel("Invincibility");
    row.setNote("Contact hazards only");
    row.state.textContent = "On";
    const boxes = [160.296875, 181.3125, 179.390625];
    [row.label, row.note, row.state].forEach((part, i) => {
      part.style.fontSize = "14.222222px";
      part.style.lineHeight = "17.777778px";
      placeBox(part, boxes[i]!, 17.78125);
    });
    placeBox(row.element, 158.203125, 43);
    placeBox(row.switch!, 162.203125, 14);
    placeBox(row.value, 162.203125, 34.96875);
    const context: FormRowInkContext = {
      fontFace: { ascent: 1854 / 2048, descent: 434 / 2048 },
      measure: {
        measureText: (text: string) => ({
          actualBoundingBoxAscent: 10,
          actualBoundingBoxDescent: text === "On" ? 0 : 3,
          fontBoundingBoxAscent: 13,
        }),
      } as CanvasRenderingContext2D,
      unit: 8 / 9,
    };
    const solve = () => balanceFormRowLeading(context, 25, [row]).paints[0]!;
    expect(solve().ink.leadingOffsetPx).toBe(-1);

    const createRange = document.createRange.bind(document);
    const ranges = [...boxes];
    vi.spyOn(document, "createRange").mockImplementation(() => {
      const range = createRange();
      drawBox(range, { height: 16, width: 100, x: 0, y: ranges.shift()! });
      return range;
    });
    const solved = solve();
    expect(solved.ink.leadingOffsetPx).toBe(0);
    expect(solved.ink.controlStateInsetPx).toBeCloseTo(3.81945);
    expect(solved.painted).toEqual(measureFormRowPaint(context, row).painted);
  });

  it("constrains adjacent offsets at final compact placement and protects fixed divider sides", () => {
    const list = createFormRows(document, { columnGap: 8, height: 48 });
    const first = switchRow(list);
    const second = switchRow(list);
    list.element.setAttribute("data-ui-form-projected", "");
    list.element.setAttribute("data-ui-form-spacing", "");
    const { context } = measure();
    const ink = { fontFace: FACE, measure: context, unit: 1 };
    // First leading [113,159), value [120,163). Second leading [183,229), value [190,233).
    placeBox(second.label, 180, 16);
    placeBox(second.note, 200, 32);
    placeBox(second.switch!, 190, 32);
    placeBox(second.state, 220, 16);
    placeBox(second.value, 190, 50);
    placeBox(second.element, 170, 80);
    const fits = (gap: number) => balanceFormRowLeading(ink, gap, [first, second]);
    const compact = fits(20);
    expect(compact.requiredClearanceFeasible).toBe(true);
    // First can only use 8 px of its independent 17 px shift. Its bottom touches
    // the allowed end edge at 167, with the second leading starting at 187.
    expect(compact.paints.map(({ ink }) => ink.leadingOffsetPx)).toEqual([8, 4]);
    const strict = fits(28);
    expect(strict.requiredClearanceFeasible).toBe(false);
    expect(strict.paints).toEqual(compact.paints);

    const divider = document.createElement("span");
    list.element.append(divider);
    placeBox(divider, 174, 1);
    placedDividers.set(second.element, divider);
    const divided = fits(20);
    expect(divided.requiredClearanceFeasible).toBe(false);
    // The fixed first value leaves 11 px to the rule. Preserve those 11 and the
    // second side's full baseline clearance while allowing the second row to balance.
    expect(divided.paints.map(({ ink }) => ink.leadingOffsetPx)).toEqual([4, 4]);
  });

  it("refuses a unit that is not positive", () => {
    const row = switchRow();
    const { context } = measure();
    expect(() => measureFormRowPaint({ fontFace: FACE, measure: context, unit: 0 }, row)).toThrow(
      RangeError,
    );
  });
});
