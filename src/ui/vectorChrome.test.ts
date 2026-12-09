import { describe, expect, it } from "vitest";

import type { Point } from "../rect.ts";
import { type ChromeLayer, chromePixel, type ChromePixelLayer } from "./vectorChrome.ts";

// Verbatim copies of the games' rasterizers as oracles: Chibi src/ui/chrome/touchChrome.ts and
// Ada src/ui/touchChrome.ts, each with the kit's clamp01 they import.
function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

type TouchChromeLayer = ChromePixelLayer;

const chibi = (() => {
  function segmentDistance(point: Point, from: Point, to: Point): number {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const t = clamp01(((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy));
    return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
  }

  function coverage(scale: number, distance: number): number {
    return clamp01(0.5 - distance * scale);
  }

  return function touchChromePixel(
    scale: number,
    layers: readonly ChromeLayer[],
    point: Point,
  ): readonly [number, number, number, number] {
    let alpha = 0;
    let red = 0;
    let green = 0;
    let blue = 0;
    for (const layer of layers) {
      let amount: number;
      if (layer.kind === "rect") {
        const { rect } = layer;
        amount =
          coverage(scale, Math.max(rect.x - point.x, point.x - rect.x - rect.width)) *
          coverage(scale, Math.max(rect.y - point.y, point.y - rect.y - rect.height));
      } else if (layer.kind === "stroke") {
        let distance = Infinity;
        for (let index = 1; index < layer.path.length; index++) {
          distance = Math.min(
            distance,
            segmentDistance(point, layer.path[index - 1]!, layer.path[index]!),
          );
        }
        amount = coverage(scale, distance - layer.width / 2);
      } else {
        const distance = Math.hypot(point.x - layer.centre.x, point.y - layer.centre.y);
        amount =
          layer.kind === "disc"
            ? coverage(scale, distance - layer.radius)
            : coverage(scale, distance - layer.outer) - coverage(scale, distance - layer.inner);
      }
      const remaining = 1 - amount;
      red = ((layer.colour >> 16) & 255) * amount + red * remaining;
      green = ((layer.colour >> 8) & 255) * amount + green * remaining;
      blue = (layer.colour & 255) * amount + blue * remaining;
      alpha = amount + alpha * remaining;
    }
    if (alpha === 0) {
      return [0, 0, 0, 0];
    }
    return [
      Math.round(red / alpha),
      Math.round(green / alpha),
      Math.round(blue / alpha),
      Math.round(alpha * 255),
    ];
  };
})();

const ada = (() => {
  function segmentDistance(point: Point, from: Point, to: Point): number {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const t = clamp01(((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy));
    return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
  }

  function coverage(texels: number, distance: number): number {
    return clamp01(0.5 - distance * texels);
  }

  function polygonDistance(point: Point, points: readonly Point[]): number {
    let distance = Infinity;
    let inside = false;
    for (let index = 0, last = points.length - 1; index < points.length; last = index++) {
      const a = points[last]!;
      const b = points[index]!;
      distance = Math.min(distance, segmentDistance(point, a, b));
      if (
        a.y > point.y !== b.y > point.y &&
        point.x < a.x + ((point.y - a.y) * (b.x - a.x)) / (b.y - a.y)
      ) {
        inside = !inside;
      }
    }
    return inside ? -distance : distance;
  }

  return function touchChromePixel(
    texels: number,
    layers: readonly TouchChromeLayer[],
    point: Point,
  ): readonly [number, number, number, number] {
    let alpha = 0;
    let red = 0;
    let green = 0;
    let blue = 0;
    for (const layer of layers) {
      let amount: number;
      if (layer.kind === "rect") {
        const { rect } = layer;
        amount =
          coverage(texels, Math.max(rect.x - point.x, point.x - rect.x - rect.width)) *
          coverage(texels, Math.max(rect.y - point.y, point.y - rect.y - rect.height));
      } else if (layer.kind === "stroke") {
        let distance = Infinity;
        for (let index = 1; index < layer.path.length; index++) {
          distance = Math.min(
            distance,
            segmentDistance(point, layer.path[index - 1]!, layer.path[index]!),
          );
        }
        amount = coverage(texels, distance - layer.width / 2);
      } else if (layer.kind === "polygon") {
        amount = coverage(texels, polygonDistance(point, layer.points) - layer.grow);
      } else {
        const distance = Math.hypot(point.x - layer.centre.x, point.y - layer.centre.y);
        amount =
          layer.kind === "disc"
            ? coverage(texels, distance - layer.radius)
            : coverage(texels, distance - layer.outer) - coverage(texels, distance - layer.inner);
      }
      const remaining = 1 - amount;
      red = ((layer.colour >> 16) & 255) * amount + red * remaining;
      green = ((layer.colour >> 8) & 255) * amount + green * remaining;
      blue = (layer.colour & 255) * amount + blue * remaining;
      alpha = amount + alpha * remaining;
    }
    if (alpha === 0) {
      return [0, 0, 0, 0];
    }
    return [
      Math.round(red / alpha),
      Math.round(green / alpha),
      Math.round(blue / alpha),
      Math.round(alpha * 255),
    ];
  };
})();

const INK = 0x181425;
const CREAM = 0xead4aa;
const WHITE = 0xffffff;
const CENTRE = { x: 37.5, y: 37.5 };
const ARROW = [
  { x: 18, y: 34 },
  { x: 13, y: 37.5 },
  { x: 18, y: 41 },
];

// Layer sets in the 75 pixel touch frame: Chibi's stick and dots, a pause disc, degenerate paths
// and rects, and overlapping translucent-edged shapes.
const SHAPES: Record<string, readonly ChromeLayer[]> = {
  degenerate: [
    { colour: INK, kind: "stroke", path: [{ x: 30, y: 30 }], width: 6 },
    { colour: CREAM, kind: "stroke", path: [], width: 6 },
    {
      colour: WHITE,
      kind: "stroke",
      path: [
        { x: 10, y: 60 },
        { x: 10, y: 60 },
        { x: 20, y: 66 },
      ],
      width: 3,
    },
    { colour: 0x123456, kind: "rect", rect: { height: 0, width: 12, x: 40, y: 60 } },
    { centre: { x: 60, y: 15 }, colour: 0x654321, inner: 9, kind: "ring", outer: 6 },
    { centre: { x: 5, y: 5 }, colour: 0xabcdef, kind: "disc", radius: 0 },
  ],
  pause: [
    { centre: { x: 17.5, y: 17.5 }, colour: INK, kind: "disc", radius: 16.5 },
    { colour: WHITE, kind: "rect", rect: { height: 13, width: 4, x: 12, y: 11 } },
    { colour: WHITE, kind: "rect", rect: { height: 13, width: 4.5, x: 19.25, y: 11.5 } },
  ],
  stick: [
    { centre: CENTRE, colour: INK, inner: 31.5, kind: "ring", outer: 36.5 },
    { centre: CENTRE, colour: CREAM, inner: 32.5, kind: "ring", outer: 35.5 },
    { colour: INK, kind: "stroke", path: ARROW, width: 6 },
    { colour: WHITE, kind: "stroke", path: ARROW, width: 4 },
    {
      colour: INK,
      kind: "stroke",
      path: ARROW.map(({ x, y }) => ({ x: 75 - x, y })),
      width: 6,
    },
    { colour: CREAM, kind: "stroke", path: ARROW.map(({ x, y }) => ({ x: 75 - x, y })), width: 4 },
  ],
  use: [
    ...[28.5, 37.5, 46.5].map((x) => ({
      centre: { x, y: 37.5 },
      colour: INK,
      kind: "disc" as const,
      radius: 5,
    })),
    ...[28.5, 37.5, 46.5].map((x) => ({
      centre: { x, y: 37.5 },
      colour: WHITE,
      kind: "disc" as const,
      radius: 4,
    })),
  ],
};

const STAR = Array.from({ length: 5 }, (_, index) => {
  const angle = (index * 4 * Math.PI) / 5 - Math.PI / 2;
  return { x: 37.5 + 30 * Math.cos(angle), y: 37.5 + 30 * Math.sin(angle) };
});

// Ada's polygon layers: a triangle grown and shrunk, a concave notch with horizontal edges, a
// self-intersecting star whose centre the even-odd rule leaves empty, and degenerate polygons.
const POLYGONS: Record<string, readonly ChromePixelLayer[]> = {
  "degenerate polygons": [
    { colour: INK, grow: 2, kind: "polygon", points: [] },
    { colour: CREAM, grow: 2, kind: "polygon", points: [{ x: 20, y: 20 }] },
    {
      colour: WHITE,
      grow: 1.5,
      kind: "polygon",
      points: [
        { x: 50, y: 50 },
        { x: 60, y: 60 },
      ],
    },
  ],
  notch: [
    {
      colour: INK,
      grow: 1,
      kind: "polygon",
      points: [
        { x: 10, y: 10 },
        { x: 65, y: 10 },
        { x: 65, y: 65 },
        { x: 37.5, y: 30 },
        { x: 10, y: 65 },
      ],
    },
    { ...SHAPES.stick![1]!, colour: 0x3a4466 },
    {
      colour: CREAM,
      grow: 0,
      kind: "polygon",
      points: [
        { x: 10, y: 10 },
        { x: 65, y: 10 },
        { x: 65, y: 65 },
        { x: 37.5, y: 30 },
        { x: 10, y: 65 },
      ],
    },
  ],
  star: [
    { colour: INK, grow: 1, kind: "polygon", points: STAR },
    { colour: WHITE, grow: -0.75, kind: "polygon", points: STAR },
  ],
  triangle: [
    {
      colour: INK,
      grow: 1.5,
      kind: "polygon",
      points: [
        { x: 28, y: 42 },
        { x: 37.5, y: 33 },
        { x: 47, y: 42 },
      ],
    },
    {
      colour: CREAM,
      grow: -0.5,
      kind: "polygon",
      points: [
        { x: 28, y: 42 },
        { x: 37.5, y: 33 },
        { x: 47, y: 42 },
      ],
    },
    ...SHAPES.use!,
  ],
};

const TEXELS = [0.5, 1, 2, 3, 4];

// Points every 3/8 pixel from outside the frame's left and top edges past its right and bottom,
// so they fall on pixel centres, pixel edges and between.
const GRID: readonly Point[] = Array.from({ length: 216 }, (_, row) =>
  Array.from({ length: 216 }, (__, column) => ({ x: (column * 3) / 8 - 3, y: (row * 3) / 8 - 3 })),
).flat();

function mismatches<L extends ChromePixelLayer>(
  oracle: (texels: number, layers: readonly L[], point: Point) => readonly number[],
  layers: readonly L[],
): string[] {
  const found: string[] = [];
  for (const texels of TEXELS) {
    for (const point of GRID) {
      const expected = oracle(texels, layers, point);
      const actual = chromePixel(texels, layers, point);
      if (actual.some((value, index) => !Object.is(value, expected[index]))) {
        found.push(`${texels} ${point.x},${point.y}: ${actual.join()} vs ${expected.join()}`);
      }
    }
  }
  return found.slice(0, 5);
}

describe("chromePixel", () => {
  it.each(Object.entries(SHAPES))("matches Chibi's touchChromePixel on %s", (_name, layers) => {
    expect(mismatches(chibi, layers)).toEqual([]);
  });

  it.each(Object.entries({ ...SHAPES, ...POLYGONS }))(
    "matches Ada's touchChromePixel on %s",
    (_name, layers) => {
      expect(mismatches(ada, layers)).toEqual([]);
    },
  );

  it("paints nothing as transparent black, and a one-point path covers nothing", () => {
    expect(chromePixel(2, [], { x: 1, y: 1 })).toEqual([0, 0, 0, 0]);
    expect(
      chromePixel(2, [{ colour: WHITE, kind: "stroke", path: [{ x: 1, y: 1 }], width: 8 }], {
        x: 1,
        y: 1,
      }),
    ).toEqual([0, 0, 0, 0]);
  });

  it("keeps straight colour at a soft edge and composites later layers over earlier", () => {
    const disc = { centre: { x: 0, y: 0 }, colour: 0x336699, kind: "disc", radius: 10 } as const;
    expect(chromePixel(1, [disc], { x: 10, y: 0 })).toEqual([0x33, 0x66, 0x99, 128]);
    expect(chromePixel(1, [disc, { ...disc, colour: WHITE, radius: 5 }], { x: 0, y: 0 })).toEqual([
      255, 255, 255, 255,
    ]);
  });

  it("fills a polygon by the even-odd rule, grown past its edges", () => {
    const star = { colour: WHITE, grow: 0, kind: "polygon", points: STAR } as const;
    expect(chromePixel(1, [star], CENTRE)).toEqual([0, 0, 0, 0]);
    expect(chromePixel(1, [star], { x: 37.5, y: 10 })).toEqual([255, 255, 255, 255]);
    expect(chromePixel(1, [{ ...star, grow: 3 }], { x: 37.5, y: 5.5 })).toEqual([
      255, 255, 255, 255,
    ]);
  });
});
