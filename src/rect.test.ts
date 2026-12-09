import { describe, expect, it } from "vitest";

import {
  clampInto,
  containsPoint,
  type EdgeBox,
  edgeBoxesOverlap,
  insetRect,
  insideWithin,
  overlapsWithin,
  type Rect,
  rectAboveIn,
  rectContains,
  rectsOverlap,
  spanInsideWithin,
  spansOverlapWithin,
  spansTouchWithin,
} from "./rect.ts";

describe("containsPoint", () => {
  const rect = { height: 20, width: 10, x: 5, y: 40 };

  it("holds a point inside, on the edge or outside", () => {
    for (const [, x, y, expected] of [
      ["the top-left corner", 5, 40, true],
      ["the last pixel inside", 14, 59, true],
      ["the right edge", 15, 50, false],
      ["the bottom edge", 10, 60, false],
      ["outside", 4, 50, false],
    ] as const) {
      expect(containsPoint(rect, x, y)).toBe(expected);
    }
  });
});

describe("rectContains", () => {
  const outer = { height: 20, width: 10, x: 5, y: 40 };

  it.each([
    ["itself", outer, true],
    ["a rect inside it", { height: 2, width: 2, x: 8, y: 50 }, true],
    ["a rect on its top-left edges", { height: 5, width: 5, x: 5, y: 40 }, true],
    ["a rect on its right and bottom edges", { height: 5, width: 5, x: 10, y: 55 }, true],
    ["a rect one past its right edge", { height: 5, width: 5, x: 11, y: 50 }, false],
    ["a rect one past its bottom edge", { height: 5, width: 5, x: 8, y: 56 }, false],
    ["a rect starting left of it", { height: 5, width: 5, x: 4, y: 50 }, false],
    ["a rect starting above it", { height: 5, width: 5, x: 8, y: 39 }, false],
    ["a rect around it", { height: 22, width: 12, x: 4, y: 39 }, false],
    ["an empty rect inside it", { height: 0, width: 0, x: 8, y: 50 }, true],
    ["an empty rect on its corner", { height: 0, width: 0, x: 15, y: 60 }, true],
    ["an empty rect outside it", { height: 0, width: 0, x: 16, y: 50 }, false],
    ["a rect with NaN edges", { height: 5, width: 5, x: NaN, y: 50 }, false],
  ])("holds %s", (_, inner, expected) => {
    expect(rectContains(outer, inner)).toBe(expected);
  });
});

describe("rectsOverlap", () => {
  const rect = { height: 20, width: 10, x: 5, y: 40 };

  it("overlaps only rects that share area", () => {
    for (const [, other, expected] of [
      ["a rect sharing its last pixel", { height: 5, width: 5, x: 14, y: 59 }, true],
      ["a rect touching its right edge", { height: 20, width: 10, x: 15, y: 40 }, false],
      ["a rect touching its bottom edge", { height: 5, width: 10, x: 5, y: 60 }, false],
      ["a rect inside it", { height: 2, width: 2, x: 8, y: 50 }, true],
    ] as const) {
      expect(rectsOverlap(rect, other)).toBe(expected);
      expect(rectsOverlap(other, rect)).toBe(expected);
    }
  });
});

describe("edgeBoxesOverlap", () => {
  const box: EdgeBox = { bottom: 4, left: 0, right: 4, top: 0 };

  it.each<[string, EdgeBox, boolean]>([
    ["overlapping edges", { bottom: 6, left: 3, right: 6, top: 3 }, true],
    ["touching sides", { bottom: 4, left: 4, right: 6, top: 0 }, false],
    ["zero-area box strictly inside", { bottom: 2, left: 2, right: 2, top: 2 }, true],
    ["zero-area box on an edge", { bottom: 2, left: 4, right: 4, top: 2 }, false],
    ["inverted vertical edges", { bottom: 2, left: 1, right: 3, top: 8 }, false],
  ])("compares %s as supplied", (_, other, expected) => {
    expect(edgeBoxesOverlap(box, other)).toBe(expected);
    expect(edgeBoxesOverlap(other, box)).toBe(expected);
  });

  it("keeps touching fractional edges exact without reconstructing the bottom", () => {
    const upper: EdgeBox = { bottom: 0.1, left: 0, right: 1, top: -0.2 };
    const lower: EdgeBox = { bottom: 0.4, left: 0, right: 1, top: 0.1 };
    const height = upper.bottom - upper.top;
    expect(upper.top + height).toBe(0.10000000000000003);
    expect(edgeBoxesOverlap(upper, lower)).toBe(false);
    expect(edgeBoxesOverlap(lower, upper)).toBe(false);
  });
});

describe("insetRect", () => {
  it("shrinks the rect by the amount on every side", () => {
    expect(insetRect(1, { height: 192, width: 72, x: 4, y: 44 })).toEqual({
      height: 190,
      width: 70,
      x: 5,
      y: 45,
    });
  });
});

describe("rectAboveIn", () => {
  const bounds = { height: 100, width: 60, x: 10, y: 20 };
  const size = { height: 10, width: 20 };

  it.each([
    ["centred over the point", { bottom: 60, x: 40 }, { x: 30, y: 50 }],
    ["moved in from the left edge", { bottom: 60, x: 12 }, { x: 10, y: 50 }],
    ["moved in from the right edge", { bottom: 60, x: 68 }, { x: 50, y: 50 }],
    ["moved down from the top edge", { bottom: 25, x: 40 }, { x: 30, y: 20 }],
    ["moved up from the bottom edge", { bottom: 130, x: 40 }, { x: 30, y: 110 }],
  ])("lies %s", (_, at, place) => {
    expect(rectAboveIn(bounds, at, size)).toEqual({ ...size, ...place });
  });

  it("keeps its top-left inside bounds smaller than it", () => {
    expect(rectAboveIn(bounds, { bottom: 60, x: 40 }, { height: 200, width: 100 })).toEqual({
      height: 200,
      width: 100,
      x: 10,
      y: 20,
    });
  });
});

describe("clampInto", () => {
  const rect = { height: 560, width: 360, x: 10, y: 20 };

  it.each([
    ["a point inside stays", { x: 12.5, y: 300 }, { x: 12.5, y: 300 }],
    ["past the left edge", { x: -40, y: 300 }, { x: 10, y: 300 }],
    ["past the right edge, onto the last column", { x: 400, y: 300 }, { x: 369, y: 300 }],
    ["above the top edge", { x: 100, y: -8 }, { x: 100, y: 20 }],
    ["below the bottom edge, onto the last row", { x: 100, y: 700 }, { x: 100, y: 579 }],
  ])("%s", (_, point, expected) => {
    expect(clampInto(rect, point)).toEqual(expected);
  });
});

// Verbatim game copies, the oracles, with Chibi's EDGE (src/core/geometry.ts) as a parameter.
// Chibi src/rules/boss/behaviourIdle.ts, the reached test's box within goal.
const chibiInside = (EDGE: number, goal: Rect, box: Rect) =>
  box.x >= goal.x - EDGE &&
  box.x + box.width <= goal.x + goal.width + EDGE &&
  box.y >= goal.y - EDGE &&
  box.y + box.height <= goal.y + goal.height + EDGE;
// Chibi src/rules/boss/movementMaps.ts overlaps and touches.
function chibiOverlaps(EDGE: number, a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width - EDGE &&
    b.x < a.x + a.width - EDGE &&
    a.y < b.y + b.height - EDGE &&
    b.y < a.y + a.height - EDGE
  );
}
function chibiTouches(EDGE: number, a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width - EDGE &&
    b.x < a.x + a.width - EDGE &&
    a.y <= b.y + b.height + EDGE &&
    b.y <= a.y + a.height + EDGE
  );
}
// Chibi src/rules/boss/flyLanding.ts fitsOn's span test, object width as at's rect width.
const chibiFitsAcross = (EDGE: number, at: Rect, rect: Rect) =>
  at.x >= rect.x - EDGE && at.x + at.width <= rect.x + rect.width + EDGE;

const xSpan = (rect: Rect) => ({ length: rect.width, start: rect.x });
const ySpan = (rect: Rect) => ({ length: rect.height, start: rect.y });

// Rects around the 10x10 square at 0, 0, on and within 1e-6 of its edges, fractions included.
function* rectPairs(): Generator<[Rect, Rect]> {
  const outer = { height: 10, width: 10, x: 0, y: 0 };
  const starts = [-1e-6, -5e-7, 0, 0.1, 5, 10 - 1e-6, 10, 10 + 5e-7, 10 + 1e-6, -3];
  const lengths = [0, 1e-6, 2, 10, 10 + 1e-6, 10 + 2e-6];
  for (const x of starts) {
    for (const width of lengths) {
      for (const y of [0, 0.1 + 0.2, 10 + 1e-6]) {
        yield [outer, { height: 3, width, x, y }];
      }
    }
  }
}

describe("epsilon predicates", () => {
  it("match Chibi's copies bit for bit", () => {
    for (const epsilon of [0, 1e-6, 0.5]) {
      for (const [a, b] of rectPairs()) {
        for (const [p, q] of [
          [a, b],
          [b, a],
        ] as const) {
          expect(insideWithin(epsilon, p, q)).toBe(chibiInside(epsilon, p, q));
          expect(overlapsWithin(epsilon, p, q)).toBe(chibiOverlaps(epsilon, p, q));
          expect(
            spansOverlapWithin(epsilon, xSpan(p), xSpan(q)) &&
              spansTouchWithin(epsilon, ySpan(p), ySpan(q)),
          ).toBe(chibiTouches(epsilon, p, q));
          expect(spanInsideWithin(epsilon, xSpan(p), xSpan(q))).toBe(
            chibiFitsAcross(epsilon, q, p),
          );
        }
      }
    }
  });

  it("are rectContains and rectsOverlap at zero epsilon", () => {
    for (const [a, b] of rectPairs()) {
      expect(insideWithin(0, a, b)).toBe(rectContains(a, b));
      expect(overlapsWithin(0, a, b)).toBe(rectsOverlap(a, b));
    }
  });

  it("count touching only for spansTouchWithin", () => {
    const a = { length: 10, start: 0 };
    const touching = { length: 5, start: 10 };
    expect(spansOverlapWithin(0, a, touching)).toBe(false);
    expect(spansTouchWithin(0, a, touching)).toBe(true);
    expect(spansTouchWithin(1e-6, a, { length: 5, start: 10 + 1e-6 })).toBe(true);
    expect(spansTouchWithin(1e-6, a, { length: 5, start: 10 + 2e-6 })).toBe(false);
  });
});
