import { describe, expect, it } from "vitest";

import {
  checkProgressBarStyle,
  indeterminateTravel,
  progressBarLayout,
  type ProgressBarStyle,
} from "./progress.ts";

const style: ProgressBarStyle = {
  border: 1,
  fills: [0xffff00, 0xffaa00],
  frame: 0,
  track: 0x333333,
};
const frame = { height: 4, width: 102, x: 10, y: 20 };

describe("checkProgressBarStyle", () => {
  it.each([{}, { frameAlpha: 0, trackAlpha: 1 }])("accepts alphas %o", (alphas) => {
    expect(() => checkProgressBarStyle({ ...style, ...alphas })).not.toThrow();
  });

  it.each([
    { frameAlpha: -0.01 },
    { frameAlpha: 1.01 },
    { frameAlpha: NaN },
    { trackAlpha: -1 },
    { trackAlpha: 2 },
    { trackAlpha: Infinity },
  ])("rejects alphas %o", (alphas) => {
    expect(() => checkProgressBarStyle({ ...style, ...alphas })).toThrow(RangeError);
  });
});

describe("progressBarLayout", () => {
  it.each([
    [-1, 0],
    [0.339, 33],
    [2, 100],
    [NaN, 0],
  ])("clamps measured %s and covers only complete pixels", (value, width) => {
    const layout = progressBarLayout(style, frame, value);
    expect(layout.track).toEqual({ height: 2, width: 100, x: 11, y: 21 });
    expect(layout.fills).toEqual([
      { height: 1, width, x: 11, y: 21 },
      { height: 1, width, x: 11, y: 22 },
    ]);
  });

  it("keeps a narrow bar's track within its frame", () => {
    const layout = progressBarLayout(style, { height: 1, width: 1, x: 0, y: 0 }, 1);
    expect(layout.track).toEqual({ height: 0, width: 0, x: 0.5, y: 0.5 });
    expect(layout.fills.every(({ height, width }) => width === 0 && height === 0)).toBe(true);
  });
});

describe("indeterminateTravel", () => {
  it.each([
    [100, 0.25, { length: 25, steps: 125 }],
    [358, 0.25, { length: 90, steps: 448 }],
    [100.9, 0.001, { length: 1, steps: 101 }],
    [100, 1, { length: 100, steps: 200 }],
    [0.5, 0.25, { length: 0, steps: 0 }],
  ])("rounds a %s px track's %s segment to whole pixels", (width, segment, travel) => {
    expect(indeterminateTravel({ cycleMs: 1000, segment }, width)).toEqual(travel);
  });

  it.each([
    { cycleMs: 0, segment: 0.25 },
    { cycleMs: Infinity, segment: 0.25 },
    { cycleMs: 1000, segment: 0 },
    { cycleMs: 1000, segment: 1.5 },
  ])("rejects motion %o", (bad) => {
    expect(() => indeterminateTravel(bad, 100)).toThrow(RangeError);
  });
});
