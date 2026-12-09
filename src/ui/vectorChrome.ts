import { clamp01 } from "../numbers.ts";
import type { Point, Rect } from "../rect.ts";

// Vector control chrome's layers (rings, discs, paths and bars, such as a pause disc, skill
// circles, touch control rings and their help illustrations), in a frame's base pixels with
// 0xrrggbb colours, and their rasterized pixels. web/ui/dom/layout/vectorChrome draws the same
// layers as inline SVG.

export type ChromeLayer =
  | {
      readonly centre: Point;
      readonly colour: number;
      readonly kind: "disc";
      readonly radius: number;
    }
  | {
      readonly centre: Point;
      readonly colour: number;
      readonly inner: number;
      readonly kind: "ring";
      readonly outer: number;
    }
  | {
      readonly colour: number;
      readonly kind: "stroke";
      readonly path: readonly Point[];
      readonly width: number;
    }
  | { readonly colour: number; readonly kind: "rect"; readonly rect: Rect };

// A closed polygon filled by the even-odd rule, its fill grown grow base pixels past its edges
// (shrunk for a negative grow). Only chromePixel paints it.
export interface ChromePolygonLayer {
  readonly colour: number;
  readonly grow: number;
  readonly kind: "polygon";
  readonly points: readonly Point[];
}

export type ChromePixelLayer = ChromeLayer | ChromePolygonLayer;

// rect.segmentDistance without its guard: a zero-length segment gives NaN, which chromePixel
// keeps for pixel parity.
function segmentDistance(point: Point, from: Point, to: Point): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const t = clamp01(((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy));
  return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
}

// Coverage changes only within one texel of each geometric boundary, at texels per base pixel.
function coverage(texels: number, distance: number): number {
  return clamp01(0.5 - distance * texels);
}

// The signed distance from a point to a closed polygon's edge: negative inside, by even-odd
// crossings.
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

// The straight [red, green, blue, alpha] (each rounded, 0 to 255) of the layers at point, in base
// pixels, painted at texels per base pixel: each layer's coverage is clamp01(0.5 - distance x
// texels) from its edge, composited source-over in order, the later over the earlier. A rect's
// coverage is the product of its two axes', a ring's is its outer disc's less its inner disc's,
// and a stroke is round-capped along its path, so a one-point path covers nothing. Where nothing
// covers the point it is [0, 0, 0, 0].
export function chromePixel(
  texels: number,
  layers: readonly ChromePixelLayer[],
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
}
