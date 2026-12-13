import { describe, expect, it } from "vitest";

import { easeProgress, progressAt, segmentAt } from "./motion.ts";

describe("progressAt", () => {
  it.each([
    [-Infinity, 0],
    [4, 0],
    [6, 0.5],
    [8, 1],
    [Infinity, 1],
  ])("clamps position %s to %s", (position, expected) => {
    expect(progressAt(4, 4, position)).toBe(expected);
  });

  it("changes instantly at a zero-duration segment's start", () => {
    expect([-Infinity, 3, 4, 5, Infinity].map((position) => progressAt(4, 0, position))).toEqual([
      0, 0, 1, 1, 1,
    ]);
  });

  it("does not turn an invalid position into a valid endpoint", () => {
    expect(progressAt(4, 4, NaN)).toBeNaN();
    expect(progressAt(4, 0, NaN)).toBeNaN();
  });
});

describe("easeProgress", () => {
  it("eases quadratically in and out as Archie's walk-up and Ada's fleck reach do", () => {
    for (const progress of [0, 0.2, 0.5, 0.75, 1]) {
      expect(easeProgress("quadIn", progress)).toBe(progress * progress);
      // Ada src/art/weaponEffects.ts: 1 - (1 - m) ** 2.
      expect(easeProgress("quadOut", progress)).toBe(1 - (1 - progress) ** 2);
      // Archie src/home/returnHome.ts walkUpOffset: left * left, left = 1 - t.
      const left = 1 - progress;
      expect(1 - easeProgress("quadOut", progress)).toBeCloseTo(left * left, 12);
    }
  });

  it("has fixed endpoints and symmetric sine easing", () => {
    for (const easing of [
      "linear",
      "quadIn",
      "quadOut",
      "sineIn",
      "sineInOut",
      "sineOut",
      "smoothstep",
    ] as const) {
      expect(easeProgress(easing, -Infinity)).toBe(0);
      expect(easeProgress(easing, Infinity)).toBe(1);
      expect(easeProgress(easing, Number.NaN)).toBeNaN();
    }
    for (const easing of ["linear", "sineInOut", "smoothstep"] as const) {
      for (const progress of [0, 0.1, 0.25, 0.5, 0.9, 1]) {
        expect(easeProgress(easing, progress) + easeProgress(easing, 1 - progress)).toBeCloseTo(1);
      }
    }
    expect(easeProgress("sineInOut", 0.25)).toBeLessThan(0.25);
    for (const progress of [0, 0.1, 0.25, 0.5, 0.9, 1]) {
      expect(easeProgress("quadIn", progress) + easeProgress("quadOut", 1 - progress)).toBeCloseTo(
        1,
      );
    }
    expect(easeProgress("sineInOut", 0.75)).toBeGreaterThan(0.75);
  });

  it("matches the smoothstep formula bit for bit", () => {
    for (const x of [
      -Infinity,
      -2,
      -0.5,
      -0,
      0,
      0.1,
      0.25,
      1 / 3,
      0.5,
      0.75,
      0.9,
      1,
      1.5,
      Infinity,
    ]) {
      const h = Math.max(0, Math.min(1, x));
      expect(easeProgress("smoothstep", x)).toBe(h * h * (3 - 2 * h));
    }
    expect(easeProgress("smoothstep", 0.25)).toBe(0.15625);
    expect(Object.is(easeProgress("smoothstep", -0), 0)).toBe(true);
  });

  it("keeps NaN progress NaN for every easing", () => {
    for (const easing of ["linear", "sineInOut", "smoothstep"] as const) {
      expect(easeProgress(easing, NaN)).toBeNaN();
    }
  });
});

describe("segmentAt", () => {
  const segment: Parameters<typeof segmentAt>[0] = Object.freeze({
    duration: 4,
    easing: "linear",
    from: Object.freeze({ x: -2, y: 9 }),
    start: 3,
    to: Object.freeze({ x: 6, y: 1 }),
  });

  it("evaluates in any query order without mutating its geometry", () => {
    expect(
      [7, 3, 5, -Infinity, Infinity, 5].map((position) => segmentAt(segment, position)),
    ).toEqual([
      { x: 6, y: 1 },
      { x: -2, y: 9 },
      { x: 2, y: 5 },
      { x: -2, y: 9 },
      { x: 6, y: 1 },
      { x: 2, y: 5 },
    ]);
  });

  it("holds a constant segment and handles instant moves", () => {
    expect(segmentAt({ ...segment, to: segment.from }, 5)).toEqual(segment.from);
    expect(segmentAt({ ...segment, duration: 0 }, 3)).toEqual(segment.to);
  });

  it("reverses a curved segment without changing its geometric path", () => {
    const curved: Parameters<typeof segmentAt>[0] = { ...segment, easing: "sineInOut" };
    const reversed = { ...curved, from: curved.to, to: curved.from };
    for (const position of [3, 3.5, 4, 5, 6.5, 7]) {
      const forward = segmentAt(curved, position);
      const backward = segmentAt(reversed, 10 - position);
      expect(forward.x).toBeCloseTo(backward.x);
      expect(forward.y).toBeCloseTo(backward.y);
    }
  });
});

describe("sine easings", () => {
  // Phaser's Sine.easeIn, Sine.easeOut and Sine.easeInOut (math/easing/sine), as Phaser computes them.
  const phaser = {
    sineIn: (v: number) => (v === 0 ? 0 : v === 1 ? 1 : 1 - Math.cos((v * Math.PI) / 2)),
    sineInOut: (v: number) => (v === 0 ? 0 : v === 1 ? 1 : 0.5 * (1 - Math.cos(Math.PI * v))),
    sineOut: (v: number) => (v === 0 ? 0 : v === 1 ? 1 : Math.sin((v * Math.PI) / 2)),
  } as const;

  it.each(Object.keys(phaser) as (keyof typeof phaser)[])(
    "%s matches Phaser bit for bit",
    (easing) => {
      for (let step = 0; step <= 4096; step++) {
        const v = step / 4096;
        expect(Object.is(easeProgress(easing, v), phaser[easing](v))).toBe(true);
      }
      expect(easeProgress(easing, 1)).toBe(1);
    },
  );

  it("eases in slowly and out quickly, and the reverse", () => {
    expect(easeProgress("sineIn", 0.5)).toBeCloseTo(1 - Math.SQRT1_2);
    expect(easeProgress("sineOut", 0.5)).toBeCloseTo(Math.SQRT1_2);
    expect(easeProgress("sineIn", 0.3) + easeProgress("sineOut", 0.7)).toBeCloseTo(1);
  });
});
