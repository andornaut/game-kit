// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import { createFormRow, createFormRows } from "./formRow.ts";
import { measureFormRowPaint } from "./formRowInk.ts";

const rule = { holdMs: 500, slopPx: 5 };
const FACE = { ascent: 0.8, descent: 0.2 } as const;

function placeBox(element: Element, top: number, height: number): void {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
    bottom: top + height,
    height,
    left: 0,
    right: 100,
    toJSON: () => ({}),
    top,
    width: 100,
    x: 0,
    y: top,
  });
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
function switchRow() {
  const rows = createFormRows(document, { columnGap: 8, height: 48 });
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
      // Label ink from 13 px, state ink to 50 + 16 - 3 = 63 px: units 6.5 down and 31.5 up.
      painted: { bottom: 32, top: 6 },
      valueHeight: 25,
    });
    expect(fonts.every((font) => font.includes("10px"))).toBe(true);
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

  it("refuses a unit that is not positive", () => {
    const row = switchRow();
    const { context } = measure();
    expect(() => measureFormRowPaint({ fontFace: FACE, measure: context, unit: 0 }, row)).toThrow(
      RangeError,
    );
  });
});
