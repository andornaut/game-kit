import type { Point, Rect } from "../../rect.ts";

// Nine-slice frames drawn as parts on a device-pixel grid, for a frame whose edges must land on
// whole art pixels where CSS border-image would round each edge on its own: the corners and edges
// at whole art pixels, the middle row and column stretched, and each edge's width its own. The
// caller places each part's box (in its grid's device pixels) and shows that part of the art
// frame in it (slicePartBackground, or web/ui/dom/sheetFrames nineSliceElements).

// A nine-slice frame's insets, in the frame's own pixels.
export interface SliceInsets {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

// The grid a frame snaps to: one art pixel's device pixels, and the device column and row, from
// the layer's corner, of a layout column and row.
export interface SliceGrid {
  readonly pixel: number;
  x(at: number): number;
  y(at: number): number;
}

// A DOM layer's scale: device pixels per CSS px, the layer's corner on the page in CSS px, and CSS
// px per layout (base) pixel.
export interface DeviceScale {
  readonly dpr: number;
  readonly origin: Point;
  readonly unit: number;
}

// The device pixels one art pixel takes: unit x dpr rounded down, at least 1, so every art pixel
// is the same size.
export function artPixel(scale: DeviceScale): number {
  return Math.max(1, Math.floor(scale.unit * scale.dpr + 1e-9));
}

// The art-pixel grid over scale: a layout column or row's exact device place, measured from the
// device column or row nearest the layer's corner, rounded to whole art pixels. Edges that meet
// in layout pixels meet on the grid.
export function deviceGrid(scale: DeviceScale): SliceGrid {
  const pixel = artPixel(scale);
  const snap = (origin: number, at: number) =>
    Math.round(((origin + at * scale.unit) * scale.dpr - Math.round(origin * scale.dpr)) / pixel) *
    pixel;
  return {
    pixel,
    x: (at) => snap(scale.origin.x, at),
    y: (at) => snap(scale.origin.y, at),
  };
}

// One part: its box in the frame's box, in device pixels, and the rect of the art frame it shows,
// in frame pixels.
export interface SlicePart {
  readonly box: {
    readonly height: number;
    readonly left: number;
    readonly top: number;
    readonly width: number;
  };
  readonly from: Rect;
}

interface Span {
  readonly at: number;
  readonly from: number;
  readonly length: number;
  readonly size: number;
}

function spans(
  length: number,
  frameLength: number,
  start: number,
  end: number,
  nearSize: number,
  farSize: number,
): Span[] {
  const near = Math.min(nearSize, length);
  const far = Math.min(farSize, length - near);
  return [
    { at: 0, from: 0, length: start, size: near },
    { at: near, from: start, length: frameLength - start - end, size: length - near - far },
    { at: length - far, from: frameLength - end, length: end, size: far },
  ];
}

// The parts of a frame (its size in frame pixels, cut at slices) over a box size device pixels
// across: each edge slices x grid.pixel, cut short where the box is smaller, and the middles
// stretched. With layout, the frame's rect in layout pixels, each edge instead spans the grid
// distance from the rect's edge to slices in from it, so a thick cap (such as a 24 pixel header)
// meets the same grid row as the layout beside it. Parts with no art or no room are left out, so
// a three-slice gives three. Row by row, top to bottom, left to right.
export function nineSliceParts(
  grid: SliceGrid,
  size: { readonly height: number; readonly width: number },
  frame: { readonly height: number; readonly width: number },
  slices: SliceInsets,
  layout?: Rect,
): SlicePart[] {
  const { pixel } = grid;
  const columns = spans(
    size.width,
    frame.width,
    slices.left,
    slices.right,
    layout === undefined ? slices.left * pixel : grid.x(layout.x + slices.left) - grid.x(layout.x),
    layout === undefined
      ? slices.right * pixel
      : grid.x(layout.x + layout.width) - grid.x(layout.x + layout.width - slices.right),
  );
  const rows = spans(
    size.height,
    frame.height,
    slices.top,
    slices.bottom,
    layout === undefined ? slices.top * pixel : grid.y(layout.y + slices.top) - grid.y(layout.y),
    layout === undefined
      ? slices.bottom * pixel
      : grid.y(layout.y + layout.height) - grid.y(layout.y + layout.height - slices.bottom),
  );
  return rows.flatMap((row) =>
    columns.flatMap((column) =>
      column.length > 0 && row.length > 0 && column.size > 0 && row.size > 0
        ? [
            {
              box: { height: row.size, left: column.at, top: row.at, width: column.size },
              from: { height: row.length, width: column.length, x: column.from, y: row.from },
            },
          ]
        : [],
    ),
  );
}

// The CSS background that shows part's art in its box, for a frame at frame on a sheet of sheet's
// size: the sheet scaled by the part's stretch on each axis and shifted to the part's corner, in
// the box's units.
export function slicePartBackground(
  image: {
    readonly frame: Point;
    readonly sheet: { readonly height: number; readonly width: number };
  },
  part: SlicePart,
): { readonly position: string; readonly size: string } {
  const { box, from } = part;
  const across = box.width / from.width;
  const down = box.height / from.height;
  return {
    position: `${-(image.frame.x + from.x) * across}px ${-(image.frame.y + from.y) * down}px`,
    size: `${image.sheet.width * across}px ${image.sheet.height * down}px`,
  };
}
