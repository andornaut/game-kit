import { describe, expect, it } from "vitest";

import { approach, clamp, clamp01, clampFromMinimum, lerp, modulo } from "./numbers.ts";

describe("clamp01", () => {
  it.each([
    { held: 0, value: -0.5 },
    { held: 0.25, value: 0.25 },
    { held: 1, value: 3 },
  ])("holds $value at $held", ({ held, value }) => {
    expect(clamp01(value)).toBe(held);
  });
});

describe("clamp", () => {
  it.each([
    [-2, 4, -3, -2],
    [-2, 4, 1, 1],
    [-2, 4, 5, 4],
    [4, -2, 1, -2],
  ])("uses the literal min/max order for %j,%j,%j", (minimum, maximum, value, expected) => {
    expect(clamp(minimum, maximum, value)).toBe(expected);
  });

  it("propagates NaN in any argument and preserves min/max signed-zero behaviour", () => {
    expect(clamp(NaN, 4, 1)).toBeNaN();
    expect(clamp(-2, NaN, 1)).toBeNaN();
    expect(clamp(-2, 4, NaN)).toBeNaN();
    expect(Object.is(clamp(0, 1, -0), 0)).toBe(true);
    expect(Object.is(clamp(-1, -0, 0), -0)).toBe(true);
  });
});

describe("lerp", () => {
  it.each([
    [2, 6, 0, 2],
    [2, 6, 0.5, 4],
    [2, 6, 1, 6],
    [2, 6, 2, 10],
    [2, 6, -1, -2],
  ])("interpolates without clamping %j,%j,%j", (from, to, fraction, expected) => {
    expect(lerp(from, to, fraction)).toBe(expected);
  });

  it("keeps IEEE non-finite arithmetic without endpoint shortcuts", () => {
    expect(lerp(2, 6, NaN)).toBeNaN();
    expect(lerp(Infinity, Infinity, 0)).toBeNaN();
    expect(lerp(2, Infinity, 0)).toBeNaN();
    expect(lerp(2, 6, Infinity)).toBe(Infinity);
  });
});

const GRID = [-Infinity, -7.5, -3, -1, -0.25, -0, 0, 0.25, 1, 3, 7.5, Infinity, NaN];

describe("clampFromMinimum", () => {
  it("matches Math.max(minimum, Math.min(maximum, value)) bit for bit", () => {
    for (const minimum of GRID) {
      for (const maximum of GRID) {
        for (const value of GRID) {
          expect(clampFromMinimum(minimum, maximum, value)).toBe(
            Math.max(minimum, Math.min(maximum, value)),
          );
        }
      }
    }
  });

  it.each([
    [-2, 4, -3, -2],
    [-2, 4, 1, 1],
    [-2, 4, 5, 4],
    [-2, 4, -Infinity, -2],
    [-2, 4, Infinity, 4],
  ])("holds %j,%j,%j at %j", (minimum, maximum, value, expected) => {
    expect(clampFromMinimum(minimum, maximum, value)).toBe(expected);
  });

  it("returns minimum for reversed bounds, where clamp returns maximum", () => {
    expect(clampFromMinimum(4, -2, 1)).toBe(4);
    expect(clamp(4, -2, 1)).toBe(-2);
  });

  it("propagates NaN in any argument and keeps max/min signed zeros", () => {
    expect(clampFromMinimum(NaN, 4, 1)).toBeNaN();
    expect(clampFromMinimum(-2, NaN, 1)).toBeNaN();
    expect(clampFromMinimum(-2, 4, NaN)).toBeNaN();
    expect(Object.is(clampFromMinimum(0, 1, -0), 0)).toBe(true);
    expect(Object.is(clampFromMinimum(-0, -0, 0), -0)).toBe(true);
  });
});

describe("modulo", () => {
  it("matches ((value % modulus) + modulus) % modulus bit for bit", () => {
    for (const modulus of GRID) {
      for (const value of [...GRID, -1e-17, 1e300, -1e300, 0.1 + 0.2]) {
        expect(modulo(modulus, value)).toBe(((value % modulus) + modulus) % modulus);
      }
    }
  });

  it.each([
    [3, -4, 2],
    [3, -3, 0],
    [3, 4, 1],
    [2.5, -0.5, 2],
    [1, -1e-17, 0],
  ])("puts modulo(%j, %j) at %j, in [0, modulus)", (modulus, value, expected) => {
    expect(modulo(modulus, value)).toBe(expected);
  });

  it("gives +0 for -0 and negative multiples", () => {
    expect(Object.is(modulo(3, -0), 0)).toBe(true);
    expect(Object.is(modulo(3, -6), 0)).toBe(true);
  });

  it("gives NaN for a NaN or infinite argument or a zero modulus, without throwing", () => {
    for (const [modulus, value] of [
      [3, NaN],
      [NaN, 1],
      [3, Infinity],
      [3, -Infinity],
      [Infinity, 1],
      [-Infinity, 1],
      [0, 1],
    ] as const) {
      expect(modulo(modulus, value)).toBeNaN();
    }
  });
});

// Verbatim game copy, the oracle: Chibi src/rules/bird/bird.ts approach.
function chibiApproach(speed: number, target: number, step: number): number {
  return speed < target ? Math.min(target, speed + step) : Math.max(target, speed - step);
}

describe("approach", () => {
  it("matches Chibi's copy bit for bit", () => {
    const values = [-Infinity, -3.5, -0, 0, 0.1, 0.3, 1, 2.75, Infinity, Number.NaN];
    for (const target of values) {
      for (const step of [0, 0.2, 1, 5, -1, Infinity]) {
        for (const value of values) {
          const kit = approach(target, step, value);
          expect(Object.is(kit, chibiApproach(value, target, step))).toBe(true);
        }
      }
    }
  });

  it("moves by at most step and stops on target", () => {
    expect(approach(10, 3, 2)).toBe(5);
    expect(approach(10, 3, 9)).toBe(10);
    expect(approach(-4, 1.5, 0)).toBe(-1.5);
    expect(approach(-4, 10, 0)).toBe(-4);
  });
});
