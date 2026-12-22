import { describe, expect, it } from "vitest";

import {
  checkHudDiscHitArea,
  checkHudDiscSize,
  HUD_DISC_ROUND_SIDES,
  hudDiscGeometry,
  hudDiscHitAreaContains,
  hudDiscHitOutline,
  hudDiscIconOffset,
  pressedStripTiming,
} from "./hudDisc.ts";

describe("hudDiscIconOffset", () => {
  it("centres the icon box on the face, the odd unit right and below", () => {
    // Ada's disc: a 20 glyph on a 33 face, 13 spare: 6 before, 7 after.
    expect(hudDiscIconOffset({ face: 33, icon: 20 })).toEqual({ x: 6, y: 6 });
    expect(hudDiscIconOffset({ face: 32, icon: 20 })).toEqual({ x: 6, y: 6 });
  });

  it("centres the ink, not the box, by the side bearings", () => {
    // Ada's rapid missile glyph: ink 17 wide (1 left, 2 right) and 14 high (3 and 3).
    const bearings = { bottom: 3, left: 1, right: 2, top: 3 };
    expect(hudDiscIconOffset({ face: 33, icon: 20 }, bearings)).toEqual({ x: 7, y: 6 });
    // Ink 11 wide (4 left, 5 right) on 33: 22 spare, so the ink starts at 11 and the box at 7.
    expect(
      hudDiscIconOffset({ face: 33, icon: 20 }, { bottom: 1, left: 4, right: 5, top: 1 }),
    ).toEqual({ x: 7, y: 6 });
  });

  it("refuses sizes and bearings that are not whole units or leave no ink", () => {
    expect(() => checkHudDiscSize({ face: 33.5, icon: 20 })).toThrow(RangeError);
    expect(() => checkHudDiscSize({ face: 33, icon: 0 })).toThrow(RangeError);
    expect(() =>
      hudDiscIconOffset({ face: 33, icon: 20 }, { bottom: 0, left: 10, right: 10, top: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      hudDiscIconOffset({ face: 33, icon: 20 }, { bottom: 0, left: -1, right: 0, top: 0 }),
    ).toThrow(RangeError);
  });
});

describe("hudDiscGeometry", () => {
  it("places the face and icon from the origin through the projection", () => {
    const geometry = hudDiscGeometry(
      { origin: { x: 10, y: 4 }, project: { x: (edge) => edge * 3, y: (edge) => edge * 3 } },
      { face: 33, icon: 20 },
    );
    expect(geometry.face).toEqual({ height: 99, width: 99, x: 30, y: 12 });
    expect(geometry.icon).toEqual({ height: 60, width: 60, x: 48, y: 30 });
  });

  it("keeps every edge whole and in order", () => {
    expect(() =>
      hudDiscGeometry(
        { project: { x: (edge) => edge / 2, y: (edge) => edge } },
        { face: 33, icon: 20 },
      ),
    ).toThrow(RangeError);
    expect(() =>
      hudDiscGeometry(
        { project: { x: (edge) => -edge, y: (edge) => edge } },
        { face: 33, icon: 20 },
      ),
    ).toThrow(RangeError);
    expect(() => hudDiscGeometry({ origin: { x: 0.5, y: 0 } }, { face: 33, icon: 20 })).toThrow(
      new RangeError("origin.x must be a whole number of units, not 0.5"),
    );
  });
});

describe("pressedStripTiming", () => {
  it("counts the frames and plays each for the first frame's time", () => {
    expect(pressedStripTiming([60, 60, 200])).toEqual({ durationMs: 180, frames: 3 });
    expect(pressedStripTiming([40, 10])).toEqual({ durationMs: 80, frames: 2 });
  });

  it.each([[[60]], [[60, 80, 60]], [[0, 0]], [[60, Number.POSITIVE_INFINITY]]])(
    "refuses %j",
    (durations) => {
      expect(() => pressedStripTiming(durations)).toThrow(RangeError);
    },
  );
});

// Chibi's touch pair: 75 faces, Use's centre 80 left of and above Jump's, each area reaching 63
// past its face.
const TOUCH = { face: 75, icon: 75 };
const REACH = { bottom: 63, left: 63, right: 63, top: 63 };
const jump = { ...REACH, awayFrom: { x: -80, y: -80 } };
const use = { ...REACH, awayFrom: { x: 80, y: 80 } };

describe("hudDiscHitAreaContains", () => {
  it("is the rectangle around the face by default", () => {
    const inside = (x: number, y: number) => hudDiscHitAreaContains(TOUCH, REACH, { x, y });
    expect([inside(0, 0), inside(100, 100), inside(-100, 100), inside(100.5, 0)]).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect([inside(101, 0), inside(0, -101), inside(-101, -101)]).toEqual([false, false, false]);
  });

  it("takes each point of a diagonal pair on exactly the side of the cut nearer its centre", () => {
    // Jump's centre at the origin; Use's at (-80, -80).
    for (let x = -260; x <= 140; x += 5) {
      for (let y = -260; y <= 140; y += 5) {
        const inJump = hudDiscHitAreaContains(TOUCH, jump, { x, y });
        const inUse = hudDiscHitAreaContains(TOUCH, use, { x: x + 80, y: y + 80 });
        const side = x + y + 80;
        if (side !== 0) {
          expect(inJump && inUse, `${x}, ${y}`).toBe(false);
        }
        if (inJump) {
          expect(side, `${x}, ${y}`).toBeGreaterThanOrEqual(0);
        }
        if (inUse) {
          expect(side, `${x}, ${y}`).toBeLessThanOrEqual(0);
        }
      }
    }
    // Just either side of the midpoint, and out along the cut past the line between the centres.
    expect(hudDiscHitAreaContains(TOUCH, jump, { x: -39, y: -39 })).toBe(true);
    expect(hudDiscHitAreaContains(TOUCH, jump, { x: -41, y: -41 })).toBe(false);
    expect(hudDiscHitAreaContains(TOUCH, use, { x: 41, y: 41 })).toBe(false);
    expect(hudDiscHitAreaContains(TOUCH, use, { x: 39, y: 39 })).toBe(true);
    // Out along the cut, beside both faces: 2 either side of it.
    expect(hudDiscHitAreaContains(TOUCH, jump, { x: -95, y: 17 })).toBe(true);
    expect(hudDiscHitAreaContains(TOUCH, jump, { x: -95, y: 13 })).toBe(false);
    expect(hudDiscHitAreaContains(TOUCH, use, { x: -15, y: 93 })).toBe(true);
    expect(hudDiscHitAreaContains(TOUCH, use, { x: -15, y: 97 })).toBe(false);
  });

  it("rounds the rectangle to its inscribed ellipse, the face still whole", () => {
    const round = { ...REACH, round: true };
    // The rectangle's corner is outside the circle of radius 100.5; along an axis it reaches,
    // where a corner of its polygon lies.
    expect(hudDiscHitAreaContains(TOUCH, round, { x: 90, y: 90 })).toBe(false);
    expect(hudDiscHitAreaContains(TOUCH, round, { x: 70, y: 70 })).toBe(true);
    expect(hudDiscHitAreaContains(TOUCH, round, { x: 100, y: 0 })).toBe(true);
    // A round area that reaches nothing is the circle in the face, and the face's corners still
    // press.
    const none = { bottom: 0, left: 0, right: 0, round: true, top: 0 };
    expect(hudDiscHitAreaContains(TOUCH, none, { x: 37, y: 37 })).toBe(true);
    // Uneven reaches make an ellipse about the rectangle's centre, not the face's.
    const wide = { bottom: 0, left: 0, right: 100, round: true, top: 0 };
    expect(hudDiscHitAreaContains(TOUCH, wide, { x: 130, y: 0 })).toBe(true);
    expect(hudDiscHitAreaContains(TOUCH, wide, { x: 130, y: 30 })).toBe(false);
  });
});

describe("checkHudDiscHitArea", () => {
  it.each([
    [{ ...REACH, top: -1 }],
    [{ ...REACH, left: Number.NaN }],
    [{ ...REACH, round: "yes" as unknown as boolean }],
    [{ ...REACH, awayFrom: { x: 0, y: 0 } }],
    [{ ...REACH, awayFrom: { x: Number.POSITIVE_INFINITY, y: 0 } }],
    // The cut 37 from the centre would cross the face's corner, 37.5 along each axis.
    [{ ...REACH, awayFrom: { x: 74, y: 0 } }],
    [{ ...REACH, awayFrom: { x: 60, y: 60 } }],
  ])("refuses %j", (area) => {
    expect(() => checkHudDiscHitArea(TOUCH, area)).toThrow(RangeError);
  });

  it("accepts a cut along the face's edge", () => {
    expect(() => checkHudDiscHitArea(TOUCH, { ...REACH, awayFrom: { x: 75, y: 0 } })).not.toThrow();
    expect(() =>
      checkHudDiscHitArea(TOUCH, { ...REACH, awayFrom: { x: 75, y: 75 } }),
    ).not.toThrow();
  });
});

describe("hudDiscHitOutline", () => {
  it("is nothing for a rectangle, which needs no clip", () => {
    expect(hudDiscHitOutline(TOUCH, REACH)).toBeUndefined();
  });

  it("cuts the rectangle along the line midway to awayFrom, clockwise from its top-left", () => {
    // Jump's top-left corner, (-100.5, -100.5), is past the cut x + y = -80.
    expect(hudDiscHitOutline(TOUCH, jump)).toEqual([
      { x: 20.5, y: -100.5 },
      { x: 100.5, y: -100.5 },
      { x: 100.5, y: 100.5 },
      { x: -100.5, y: 100.5 },
      { x: -100.5, y: 20.5 },
    ]);
  });

  it("puts a round area's corners on the ellipse, then cuts it", () => {
    const round = hudDiscHitOutline(TOUCH, { ...REACH, round: true })!;
    expect(round).toHaveLength(HUD_DISC_ROUND_SIDES);
    for (const { x, y } of round) {
      expect(Math.hypot(x, y)).toBeCloseTo(100.5, 9);
    }
    const cut = hudDiscHitOutline(TOUCH, { ...jump, round: true })!;
    expect(cut.length).toBeLessThan(HUD_DISC_ROUND_SIDES);
    for (const { x, y } of cut) {
      expect(x + y + 80).toBeGreaterThan(-1e-9);
    }
  });
});
