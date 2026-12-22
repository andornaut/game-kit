import { describe, expect, it } from "vitest";

import { clamp01 } from "./numbers.ts";
import {
  centredAt,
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
  ringRects,
  segmentDistance,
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

describe("ringRects", () => {
  it("gives the top, bottom, left and right bands just inside the rect's edge", () => {
    expect(ringRects(2, { height: 20, width: 10, x: 5, y: 40 })).toEqual([
      { height: 2, width: 10, x: 5, y: 40 },
      { height: 2, width: 10, x: 5, y: 58 },
      { height: 20, width: 2, x: 5, y: 40 },
      { height: 20, width: 2, x: 13, y: 40 },
    ]);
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
  const outer = { height: 10, width: 10, x: 0, y: 0 };
  const span = { length: 10, start: 0 };

  it("insideWithin grows outer by epsilon on every side, and shrinks it for a negative one", () => {
    expect(insideWithin(0.5, outer, { height: 11, width: 11, x: -0.5, y: -0.5 })).toBe(true);
    expect(insideWithin(0.5, outer, { height: 5, width: 5, x: -0.75, y: 0 })).toBe(false);
    expect(insideWithin(0.5, outer, { height: 5, width: 5, x: 0, y: -0.75 })).toBe(false);
    expect(insideWithin(0.5, outer, { height: 5, width: 10.75, x: 0, y: 0 })).toBe(false);
    expect(insideWithin(0.5, outer, { height: 10.75, width: 5, x: 0, y: 0 })).toBe(false);
    expect(insideWithin(-1, outer, { height: 8, width: 8, x: 1, y: 1 })).toBe(true);
    expect(insideWithin(-1, outer, { height: 8, width: 8, x: 0.5, y: 1 })).toBe(false);
  });

  it("overlapsWithin needs more than epsilon shared on both axes, in either order", () => {
    for (const [other, expected] of [
      [{ height: 5, width: 5, x: 9.25, y: 0 }, true],
      [{ height: 5, width: 5, x: 9.5, y: 0 }, false],
      [{ height: 5, width: 5, x: 0, y: 9.25 }, true],
      [{ height: 5, width: 5, x: 0, y: 9.5 }, false],
    ] as const) {
      expect(overlapsWithin(0.5, outer, other)).toBe(expected);
      expect(overlapsWithin(0.5, other, outer)).toBe(expected);
    }
  });

  it("the span forms apply the same tolerance on one axis", () => {
    expect(spanInsideWithin(0.5, span, { length: 11, start: -0.5 })).toBe(true);
    expect(spanInsideWithin(0.5, span, { length: 5, start: -0.75 })).toBe(false);
    expect(spanInsideWithin(0.5, span, { length: 4.75, start: 6 })).toBe(false);
    expect(spansOverlapWithin(0.5, span, { length: 5, start: 9.25 })).toBe(true);
    expect(spansOverlapWithin(0.5, span, { length: 5, start: 9.5 })).toBe(false);
    expect(spansOverlapWithin(0.5, { length: 5, start: 9.5 }, span)).toBe(false);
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

type Vec = { readonly x: number; readonly y: number };
// The distance to the segment's closest point, found before subtracting from point.
function closestPointDistance(point: Vec, start: Vec, end: Vec): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const square = dx * dx + dy * dy;
  const t = square ? clamp01(((point.x - start.x) * dx + (point.y - start.y) * dy) / square) : 0;
  const closest = { x: start.x + dx * t, y: start.y + dy * t };
  return Math.hypot(point.x - closest.x, point.y - closest.y);
}

describe("segmentDistance", () => {
  const values = [-7.25, -1, 0, 0.1, 0.3, 1 / 3, 2, 5.5, 1e6 + 0.1];
  const points = values.flatMap((x) => values.map((y) => ({ x, y })));
  const segments = [
    [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ],
    [
      { x: 0.1, y: 0.2 },
      { x: -3.3, y: 7.7 },
    ],
    [
      { x: 1 / 3, y: 2 / 3 },
      { x: 1e6, y: -0.3 },
    ],
    [
      { x: 2, y: 2 },
      { x: 2, y: 2 },
    ],
  ] as const;

  it("measures to the segment's end and to the point of a zero-length segment", () => {
    expect(segmentDistance({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 13, y: 4 })).toBe(5);
    expect(segmentDistance({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 4, y: -2 })).toBe(2);
    expect(segmentDistance({ x: 2, y: 2 }, { x: 2, y: 2 }, { x: 5, y: 6 })).toBe(5);
  });

  it("agrees with the distance to the closest point to within rounding", () => {
    for (const [a, b] of segments) {
      for (const point of points) {
        const closest = closestPointDistance(point, a, b);
        expect(Math.abs(segmentDistance(a, b, point) - closest)).toBeLessThanOrEqual(
          1e-9 * Math.max(1, closest),
        );
      }
    }
  });
});

describe("centredAt", () => {
  it("puts the centre pixel on centre, whole for an odd size and half off for an even one", () => {
    expect(centredAt({ height: 5, width: 31 }, { x: 40, y: 17 })).toEqual({ x: 25, y: 15 });
    expect(centredAt({ height: 1, width: 1 }, { x: 40, y: 17 })).toEqual({ x: 40, y: 17 });
    expect(centredAt({ height: 4, width: 2 }, { x: 10, y: 10 })).toEqual({ x: 9.5, y: 8.5 });
  });
});
