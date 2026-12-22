import { describe, expect, it } from "vitest";

import {
  asRecord,
  hasFiniteFields,
  isFiniteNumber,
  isFinitePair,
  isFraction,
  isHexColour,
  isNonEmptyString,
  isNonnegative,
  isNonnegativeSafeInteger,
  isPositive,
  isRecord,
  readPoint,
} from "./json.ts";

describe("number and text guards", () => {
  it("draw each boundary", () => {
    expect([0, -0, Number.MIN_VALUE].map(isPositive)).toEqual([false, false, true]);
    expect([-Number.MIN_VALUE, -0, 0].map(isNonnegative)).toEqual([false, true, true]);
    expect([-0.001, 0, 1, 1.001].map(isFraction)).toEqual([false, true, true, false]);
    expect([[], {}, null, Object.create(null)].map(isRecord)).toEqual([false, true, false, true]);
  });

  it("take only finite numbers, non-empty strings and pairs of finite numbers", () => {
    expect([0, -1.5, Number.MAX_VALUE].every(isFiniteNumber)).toBe(true);
    expect([Number.NaN, Infinity, -Infinity, "1", null, true].some(isFiniteNumber)).toBe(false);
    expect([" ", "1"].every(isNonEmptyString)).toBe(true);
    expect(["", 1, undefined, ["a"]].some(isNonEmptyString)).toBe(false);
    expect(isFinitePair([1, -2.5])).toBe(true);
    const others = [[], [1], [1, 2, 3], [1, Number.NaN], ["1", 2], { x: 1, y: 2 }, "12"];
    expect(others.some(isFinitePair)).toBe(false);
  });

  it("take #rrggbb in either case as a hex colour and no other form", () => {
    expect(["#abcdef", "#ABCDEF", "#012345"].every(isHexColour)).toBe(true);
    const others = ["#abc", "#abcdef00", "abcdef", "#abcdeg", "#abcdef\n", " #abcdef", 0xabcdef];
    expect(others.some(isHexColour)).toBe(false);
  });
});

describe("isNonnegativeSafeInteger", () => {
  it("preserves the save counter domain after parsing JSON", () => {
    const counts: unknown[] = JSON.parse(
      '[0, -0, 1, 9007199254740991, 9007199254740992, -1, 0.5, "1", null, true, 1e400]',
    );
    expect(Object.is(counts[1], -0)).toBe(true);
    expect(counts.map(isNonnegativeSafeInteger)).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it("rejects nonfinite numbers and leaves fractional durations valid", () => {
    expect([NaN, Infinity, -Infinity, undefined].some(isNonnegativeSafeInteger)).toBe(false);
    expect(isNonnegative(0.5)).toBe(true);
    expect(isNonnegativeSafeInteger(0.5)).toBe(false);
  });
});

describe("asRecord", () => {
  it("returns a JSON object itself and undefined for anything else", () => {
    const object = { a: 1 };
    expect(asRecord(object)).toBe(object);
    expect(asRecord([object])).toBeUndefined();
    expect(asRecord(null)).toBeUndefined();
    expect(asRecord("a")).toBeUndefined();
  });
});

describe("hasFiniteFields", () => {
  it("checks only the named fields and rejects arrays", () => {
    expect(hasFiniteFields(["h", "w"], { h: 1, label: "a", w: 0 })).toBe(true);
    expect(hasFiniteFields(["h", "w"], { h: 1 })).toBe(false);
    expect(hasFiniteFields(["h", "w"], { h: 1, w: Number.NaN })).toBe(false);
    expect(hasFiniteFields(["h", "w"], { h: 1, w: "2" })).toBe(false);
    expect(hasFiniteFields(["h"], null)).toBe(false);
    expect(hasFiniteFields([], {})).toBe(true);
    expect(hasFiniteFields(["length"], [1])).toBe(false);
  });
});

describe("readPoint", () => {
  it("reads a finite pair as x and y", () => {
    expect(readPoint([3, -4])).toEqual({ x: 3, y: -4 });
    expect(readPoint([3, -4, 5])).toBeUndefined();
    expect(readPoint([3, Number.POSITIVE_INFINITY])).toBeUndefined();
    expect(readPoint({ x: 3, y: 4 })).toBeUndefined();
  });
});
