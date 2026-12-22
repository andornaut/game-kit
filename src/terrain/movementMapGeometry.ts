// Rect unions, the support rule and the collider grid of a movement map build. Not a package
// export: `movementMap` and `movementMapSpans` use it.
import type { Rect } from "../rect.ts";
import type { TraversalCollider, TraversalGeometry } from "./traversal.ts";

export function union(a: Readonly<Rect> | undefined, b: Readonly<Rect>): Rect {
  if (!a) {
    return { height: b.height, width: b.width, x: b.x, y: b.y };
  }
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    height: Math.max(a.y + a.height, b.y + b.height) - y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    x,
    y,
  };
}
// `union(union(a, b), c)` with the same arithmetic, without the intermediate rect.
export function union3(a: Readonly<Rect> | undefined, b: Readonly<Rect>, c: Readonly<Rect>): Rect {
  let x = b.x;
  let y = b.y;
  let width = b.width;
  let height = b.height;
  if (a) {
    x = Math.min(a.x, b.x);
    y = Math.min(a.y, b.y);
    width = Math.max(a.x + a.width, b.x + b.width) - x;
    height = Math.max(a.y + a.height, b.y + b.height) - y;
  }
  const left = Math.min(x, c.x);
  const top = Math.min(y, c.y);
  return {
    height: Math.max(y + height, c.y + c.height) - top,
    width: Math.max(x + width, c.x + c.width) - left,
    x: left,
    y: top,
  };
}

// The kernel's full-foot support rule over static colliders: the leftmost touching collider.
export function supportOf<Id>(
  epsilon: number,
  colliders: readonly TraversalCollider<Id>[],
  rect: Readonly<Rect>,
): TraversalCollider<Id> | undefined {
  const candidates = colliders
    .filter(
      (c) =>
        Math.abs(c.before.y - rect.y - rect.height) <= epsilon &&
        c.before.x < rect.x + rect.width &&
        c.before.x + c.before.width > rect.x,
    )
    .sort((a, b) => a.before.x - b.before.x);
  let edge = rect.x;
  for (const c of candidates) {
    if (c.before.x > edge + epsilon) {
      return undefined;
    }
    edge = Math.max(edge, c.before.x + c.before.width);
    if (edge >= rect.x + rect.width - epsilon) {
      return candidates[0];
    }
  }
  return undefined;
}

// The colliders whose grid cells meet a query widened by `margin`, in area order, from a uniform
// grid built once per build. The kernel touches only colliders within a few epsilons of its query,
// and area order keeps its tie-breaks, so a step sees the same result as with every collider.
const GRID_CELLS = 64;
export function colliderIndex<Id>(
  margin: number,
  colliders: readonly TraversalCollider<Id>[],
): (query: Readonly<Rect>) => TraversalGeometry<Id> {
  const all: TraversalGeometry<Id> = { colliders, complete: true };
  const none: TraversalGeometry<Id> = { colliders: [], complete: true };
  if (colliders.length === 0) {
    return () => all;
  }
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const { before: b } of colliders) {
    left = Math.min(left, b.x);
    top = Math.min(top, b.y);
    right = Math.max(right, b.x + b.width);
    bottom = Math.max(bottom, b.y + b.height);
  }
  const size = Math.max((right - left) / GRID_CELLS, (bottom - top) / GRID_CELLS, margin);
  const columns = Math.floor((right - left) / size) + 1;
  const rows = Math.floor((bottom - top) / size) + 1;
  const column = (x: number) => Math.floor((x - left) / size);
  const row = (y: number) => Math.floor((y - top) / size);
  const cells: number[][] = Array.from({ length: columns * rows }, () => []);
  colliders.forEach(({ before: b }, i) => {
    for (let cx = column(b.x); cx <= Math.min(columns - 1, column(b.x + b.width)); cx++) {
      for (let cy = row(b.y); cy <= Math.min(rows - 1, row(b.y + b.height)); cy++) {
        cells[cx * rows + cy]!.push(i);
      }
    }
  });
  const cache = new Map<number, TraversalGeometry<Id>>();
  const seen = new Uint32Array(colliders.length);
  let stamp = 0;
  const collect = (cx0: number, cx1: number, cy0: number, cy1: number, key: number) => {
    stamp++;
    const found: number[] = [];
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        for (const i of cells[cx * rows + cy]!) {
          if (seen[i] !== stamp) {
            seen[i] = stamp;
            found.push(i);
          }
        }
      }
    }
    const geometry = {
      colliders: found.sort((a, b) => a - b).map((i) => colliders[i]!),
      complete: true,
    };
    cache.set(key, geometry);
    return geometry;
  };
  interface Recent {
    readonly cx0: number;
    readonly cx1: number;
    readonly cy0: number;
    readonly cy1: number;
    readonly geometry: TraversalGeometry<Id>;
  }
  let last: Recent = { cx0: NaN, cx1: NaN, cy0: NaN, cy1: NaN, geometry: none };
  let prior = last;
  return (query) => {
    const x0 = column(query.x - margin);
    const x1 = column(query.x + query.width + margin);
    const y0 = row(query.y - margin);
    const y1 = row(query.y + query.height + margin);
    if (!(
      Number.isFinite(x0) &&
      Number.isFinite(x1) &&
      Number.isFinite(y0) &&
      Number.isFinite(y1)
    )) {
      return all;
    }
    if (x1 < 0 || y1 < 0 || x0 >= columns || y0 >= rows) {
      return none;
    }
    const cx0 = Math.max(0, x0);
    const cx1 = Math.min(columns - 1, x1);
    const cy0 = Math.max(0, y0);
    const cy1 = Math.min(rows - 1, y1);
    // Consecutive queries mostly repeat one of the last two cell ranges.
    if (cx0 === last.cx0 && cy0 === last.cy0 && cx1 === last.cx1 && cy1 === last.cy1) {
      return last.geometry;
    }
    if (cx0 === prior.cx0 && cy0 === prior.cy0 && cx1 === prior.cx1 && cy1 === prior.cy1) {
      const swap = prior;
      prior = last;
      last = swap;
      return last.geometry;
    }
    const key = ((cx0 * rows + cy0) * columns + cx1) * rows + cy1;
    const geometry = cache.get(key) ?? collect(cx0, cx1, cy0, cy1, key);
    prior = last;
    last = { cx0, cx1, cy0, cy1, geometry };
    return geometry;
  };
}
