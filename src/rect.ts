import { clamp01, clampFromMinimum } from "./numbers.ts";

// A position in the caller's coordinate units.
export interface Point {
  readonly x: number;
  readonly y: number;
}

// Placed by its top-left corner, in the caller's coordinate units.
export interface Rect {
  height: number;
  width: number;
  x: number;
  y: number;
}

// A width and height in the caller's coordinate units.
export type Size = Readonly<Pick<Rect, "height" | "width">>;

// Box edges in the caller's coordinate units.
export interface EdgeBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

// The left and top edges are inside the rect, the right and bottom edges outside.
export function containsPoint(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}

// Whether inner lies within outer, edges included: inner's edges may equal outer's. Like
// rectsOverlap it compares the supplied edges without special cases, so an empty inner rect (zero
// width or height) is contained when its edges lie within or on outer's.
export function rectContains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

// Whether two rects share any pixel.
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

// One axis of a rect: its start (x or y) and length (width or height).
export interface Span {
  readonly length: number;
  readonly start: number;
}

// Whether inner lies within outer grown by epsilon on every side, edges included: rectContains
// with a tolerance. A negative epsilon shrinks outer.
export function insideWithin(
  epsilon: number,
  outer: Readonly<Rect>,
  inner: Readonly<Rect>,
): boolean {
  return (
    inner.x >= outer.x - epsilon &&
    inner.y >= outer.y - epsilon &&
    inner.x + inner.width <= outer.x + outer.width + epsilon &&
    inner.y + inner.height <= outer.y + outer.height + epsilon
  );
}

// Whether a and b overlap by more than epsilon on both axes: rectsOverlap with a tolerance, so
// rects that touch or overlap by epsilon or less do not overlap.
export function overlapsWithin(epsilon: number, a: Readonly<Rect>, b: Readonly<Rect>): boolean {
  return (
    a.x < b.x + b.width - epsilon &&
    b.x < a.x + a.width - epsilon &&
    a.y < b.y + b.height - epsilon &&
    b.y < a.y + a.height - epsilon
  );
}

// insideWithin on one axis.
export function spanInsideWithin(epsilon: number, outer: Span, inner: Span): boolean {
  return (
    inner.start >= outer.start - epsilon &&
    inner.start + inner.length <= outer.start + outer.length + epsilon
  );
}

// overlapsWithin on one axis: the spans share more than epsilon.
export function spansOverlapWithin(epsilon: number, a: Span, b: Span): boolean {
  return a.start < b.start + b.length - epsilon && b.start < a.start + a.length - epsilon;
}

// Whether the spans meet or come within epsilon of each other: touching counts.
export function spansTouchWithin(epsilon: number, a: Span, b: Span): boolean {
  return a.start <= b.start + b.length + epsilon && b.start <= a.start + a.length + epsilon;
}

// Compares the supplied edges directly. Touching edges do not overlap.
export function edgeBoxesOverlap(a: EdgeBox, b: EdgeBox): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

// The rect shrunk by the same amount on every side.
export function insetRect(amount: number, rect: Rect): Rect {
  return {
    height: rect.height - 2 * amount,
    width: rect.width - 2 * amount,
    x: rect.x + amount,
    y: rect.y + amount,
  };
}

// A ring of the given thickness just inside rect's edge, as its top, bottom, left and right
// bands; the side bands run the rect's full height.
export function ringRects(thickness: number, rect: Rect): Rect[] {
  const { height, width, x, y } = rect;
  return [
    { height: thickness, width, x, y },
    { height: thickness, width, x, y: y + height - thickness },
    { height, width: thickness, x, y },
    { height, width: thickness, x: x + width - thickness, y },
  ];
}

// A rect size big, centred on x with its bottom at bottom, moved the least to lie inside bounds
// (its top-left inside them where it is bigger than they are).
export function rectAboveIn(
  bounds: Rect,
  at: { bottom: number; x: number },
  size: Pick<Rect, "height" | "width">,
): Rect {
  const keep = (start: number, length: number, from: number, room: number) =>
    clampFromMinimum(from, from + room - length, start);
  return {
    ...size,
    x: keep(Math.round(at.x - size.width / 2), size.width, bounds.x, bounds.width),
    y: keep(at.bottom - size.height, size.height, bounds.y, bounds.height),
  };
}

// The point of rect nearest to point: the point itself inside rect, else on rect's edge, the last
// column or row for one past its right or bottom edge (containsPoint leaves those edges out).
export function clampInto(rect: Rect, point: Point): Point {
  const within = (value: number, start: number, size: number) =>
    Math.min(Math.max(value, start), start + size - 1);
  return { x: within(point.x, rect.x, rect.width), y: within(point.y, rect.y, rect.height) };
}

// The top-left of a frame of size whose centre pixel sits on centre: centre less (size - 1) / 2
// on each axis, whole for an odd size.
export function centredAt(size: Readonly<Pick<Rect, "height" | "width">>, centre: Point): Point {
  return { x: centre.x - (size.width - 1) / 2, y: centre.y - (size.height - 1) / 2 };
}

// The distance from point to the segment from from to to: to the segment's nearest point, at
// t = clamp01(((point - from) . (to - from)) / |to - from|^2) along it, or t = 0 for a
// zero-length segment, as Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy).
export function segmentDistance(from: Point, to: Point, point: Point): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = dx * dx + dy * dy;
  const t = length > 0 ? clamp01(((point.x - from.x) * dx + (point.y - from.y) * dy) / length) : 0;
  return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
}
