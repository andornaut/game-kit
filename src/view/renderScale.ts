import type { Point, Rect } from "../rect.ts";

type Size = Readonly<Pick<Rect, "height" | "width">>;

// The default cap on the WebGL backing's device pixels per CSS pixel.
export const MAX_RENDER_SCALE = 2;

// Device pixels per CSS pixel for the WebGL backing: devicePixelRatio, at most max. A
// non-finite or non-positive ratio gives 1.
export function renderScale(max: number, devicePixelRatio: number): number {
  return Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
    ? Math.min(devicePixelRatio, max)
    : 1;
}

// A logical base resolution fitted to a CSS area at render scale r.
export interface RenderFit {
  // round(css x r), in device pixels.
  readonly backing: Size;
  // CSS pixels per logical pixel: the largest that keeps the base inside css.
  readonly fit: number;
  readonly r: number;
  // round(base x zoom), in device pixels.
  readonly view: Size;
  // r x fit, device pixels per logical pixel, fractional.
  readonly zoom: number;
}

// Fits base (logical pixels) to css (CSS pixels) with a backing r device pixels per CSS pixel.
export function renderFit(base: Size, r: number, css: Size): RenderFit {
  const fit = Math.min(css.width / base.width, css.height / base.height);
  const zoom = r * fit;
  return {
    backing: { height: Math.round(css.height * r), width: Math.round(css.width * r) },
    fit,
    r,
    view: { height: Math.round(base.height * zoom), width: Math.round(base.width * zoom) },
    zoom,
  };
}

// The fitted view in the backing, in whole device pixels: fit.view's size at the backing's top,
// centred across with Math.floor, so an odd spare pixel goes to the right bar. A camera's
// viewport.
export function topCentredViewport(fit: RenderFit): Rect {
  return {
    height: fit.view.height,
    width: fit.view.width,
    x: Math.floor((fit.backing.width - fit.view.width) / 2),
    y: 0,
  };
}

// The whole backing in logical pixels, at fit.zoom: what a camera at that zoom over the whole
// backing shows.
export function canvasSize(fit: RenderFit): Size {
  return { height: fit.backing.height / fit.zoom, width: fit.backing.width / fit.zoom };
}

// canvasSize placed in the view's logical coordinates: its origin is the backing's top-left,
// (0 - view.x) / zoom and (0 - view.y) / zoom from the topCentredViewport's top-left, so it is
// zero or negative.
export function canvasBounds(fit: RenderFit): Rect {
  const view = topCentredViewport(fit);
  return {
    height: fit.backing.height / fit.zoom,
    width: fit.backing.width / fit.zoom,
    x: (0 - view.x) / fit.zoom,
    y: (0 - view.y) / fit.zoom,
  };
}

// How far content placed in the view's logical coordinates moves to sit in the whole backing:
// view's top-left over fit.zoom, which can be fractional since view is whole in device pixels.
// view defaults to topCentredViewport(fit); pass a game's own viewport where it places the view
// otherwise.
export function viewShift(
  fit: RenderFit,
  view: Readonly<Pick<Rect, "x" | "y">> = topCentredViewport(fit),
): Point {
  return { x: view.x / fit.zoom, y: view.y / fit.zoom };
}

// The inverse of viewShift: where a point in the whole backing's logical coordinates, such as a
// pointer on the canvas, sits in the view's own coordinates. view as for viewShift.
export function viewPoint(
  fit: RenderFit,
  point: Readonly<Point>,
  view: Readonly<Pick<Rect, "x" | "y">> = topCentredViewport(fit),
): Point {
  const shift = viewShift(fit, view);
  return { x: point.x - shift.x, y: point.y - shift.y };
}

// Texels for a screen-density texture logical pixels long, drawn at zoom device pixels per
// logical pixel: at least one.
export function densityTexels(zoom: number, logical: number): number {
  return Math.max(1, Math.round(logical * zoom));
}

export type CameraFitScale = {
  readonly gameSize: RenderFit["backing"];
  readonly zoom: number;
};

// A Phaser scale manager's gameSize is the device-pixel backing and its zoom is CSS pixels per
// device pixel. Pure, so callers outside Phaser modules can read the fit.
export function readCameraFit(base: RenderFit["backing"], scale: CameraFitScale): RenderFit {
  const { gameSize, zoom } = scale;
  return renderFit(base, 1 / zoom, {
    height: gameSize.height * zoom,
    width: gameSize.width * zoom,
  });
}
