import type { Rect } from "../rect.ts";
import { rampDown } from "../rgba.ts";

// Modal snapshots stay on the supplied palette ramps. The alpha is for an existing ink-layer
// fallback only; a palette-remapped image never receives an additional alpha shade.
export const MODAL_DIM = { fallbackAlpha: 0.72, rampSteps: 3 } as const;

export function modalDimmer(oneStep: ReadonlyMap<number, number>): (colour: number) => number {
  return rampDown(oneStep, MODAL_DIM.rampSteps);
}

// The same dim for raster paint that has no palette ramps, such as a live world under a modal or
// a native layer's art: a black layer at alpha over it, or a CSS brightness filter, which darken
// alike (each channel times 1 - alpha).
export const MODAL_RASTER_DIM = {
  alpha: MODAL_DIM.fallbackAlpha,
  brightness: 1 - MODAL_DIM.fallbackAlpha,
  colour: 0x000000,
} as const;

// rect less over, as up to four rects: the bands above and below over, then those left and right
// of it between them. rect itself where they do not overlap, and none where over covers it.
export function rectWithout(over: Rect, rect: Rect): Rect[] {
  const left = Math.max(rect.x, over.x);
  const top = Math.max(rect.y, over.y);
  const right = Math.min(rect.x + rect.width, over.x + over.width);
  const bottom = Math.min(rect.y + rect.height, over.y + over.height);
  if (left >= right || top >= bottom) {
    return [rect];
  }
  return [
    { height: top - rect.y, width: rect.width, x: rect.x, y: rect.y },
    { height: rect.y + rect.height - bottom, width: rect.width, x: rect.x, y: bottom },
    { height: bottom - top, width: left - rect.x, x: rect.x, y: top },
    { height: bottom - top, width: rect.x + rect.width - right, x: right, y: top },
  ].filter((part) => part.width > 0 && part.height > 0);
}

// Raster dims stacked back to front, each shading only what no dim in front of it covers, so
// overlapping dims darken each pixel once: the parts of each rect, in order.
export function uncoveredParts(rects: readonly Rect[]): Rect[][] {
  return rects.map((rect, index) =>
    rects
      .slice(index + 1)
      .reduce((parts, over) => parts.flatMap((part) => rectWithout(over, part)), [rect]),
  );
}
