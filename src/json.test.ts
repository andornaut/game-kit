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

// Verbatim game copies, the oracles.
// Ada src/lib/json.ts.
const adaIsRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const adaFinite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const adaPositive = (value: unknown) => adaFinite(value) && value > 0;
const adaNonnegative = (value: unknown) => adaFinite(value) && value >= 0;
const adaFraction = (value: unknown) => adaFinite(value) && value >= 0 && value <= 1;
const adaNonEmptyText = (value: unknown) => typeof value === "string" && value.length > 0;
const adaIsHexColour = (value: unknown) =>
  typeof value === "string" && /^#[0-9a-f]{6}$/iu.test(value);
const adaFinitePair = (value: unknown): value is [number, number] =>
  Array.isArray(value) && value.length === 2 && adaFinite(value[0]) && adaFinite(value[1]);
// Chibi src/progress/save/stats.ts record and duration.
const chibiRecord = (value: unknown) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const chibiDuration = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;
// Archie src/ui/dom/sheetFrames.ts isRect and isSize, over a JSON object.
const archieIsRect = (value: unknown) =>
  typeof value === "object" &&
  value !== null &&
  ["h", "w", "x", "y"].every((field) => adaFinite((value as Record<string, unknown>)[field]));

const VALUES: readonly unknown[] = [
  undefined,
  null,
  true,
  0,
  -0,
  0.5,
  1,
  1.5,
  -1,
  Number.MIN_VALUE,
  Number.MAX_VALUE,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
  "",
  " ",
  "1",
  "#abcdef",
  "#ABCDEF",
  "#abc",
  "#abcdef00",
  "abcdef",
  "#abcdeg",
  "#abcdef\n",
  [],
  [1, 2],
  [1, 2, 3],
  [1, Number.NaN],
  ["1", 2],
  {},
  { x: 1, y: 2 },
  { h: 1, w: 2, x: 3, y: 4 },
  { h: 1, w: 2, x: 3, y: "4" },
  Object.create(null) as unknown,
];

describe("number and text guards", () => {
  it("match Ada's and Chibi's copies", () => {
    for (const value of VALUES) {
      expect(isRecord(value)).toBe(adaIsRecord(value));
      expect(isRecord(value)).toBe(chibiRecord(value));
      expect(isFiniteNumber(value)).toBe(adaFinite(value));
      expect(isPositive(value)).toBe(adaPositive(value));
      expect(isNonnegative(value)).toBe(adaNonnegative(value));
      expect(isNonnegative(value)).toBe(chibiDuration(value));
      expect(isFraction(value)).toBe(adaFraction(value));
      expect(isNonEmptyString(value)).toBe(adaNonEmptyText(value));
      expect(isHexColour(value)).toBe(adaIsHexColour(value));
      expect(isFinitePair(value)).toBe(adaFinitePair(value));
    }
  });

  it("draw each boundary", () => {
    expect([0, -0, Number.MIN_VALUE].map(isPositive)).toEqual([false, false, true]);
    expect([-Number.MIN_VALUE, -0, 0].map(isNonnegative)).toEqual([false, true, true]);
    expect([-0.001, 0, 1, 1.001].map(isFraction)).toEqual([false, true, true, false]);
    expect([[], {}, null].map(isRecord)).toEqual([false, true, false]);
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
  it("matches Archie's frame rect for JSON objects", () => {
    for (const value of VALUES.filter((entry) => !Array.isArray(entry))) {
      expect(hasFiniteFields(["h", "w", "x", "y"], value)).toBe(archieIsRect(value));
    }
  });

  it("checks only the named fields and rejects arrays", () => {
    expect(hasFiniteFields(["h", "w"], { h: 1, label: "a", w: 0 })).toBe(true);
    expect(hasFiniteFields(["h", "w"], { h: 1 })).toBe(false);
    expect(hasFiniteFields(["h", "w"], { h: 1, w: Number.NaN })).toBe(false);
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
