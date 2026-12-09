import type { EdgeBox, Rect } from "../rect.ts";

// The play-view geometry in a game's logical pixels: the logical view a CSS box shows at the
// largest scale that fits the game's base view, the base game area placed in it, the safe-area
// insets in logical pixels and the rects HUD and edge controls keep clear of them. Logical layout
// depends only on the aspect: a box at the base aspect gets exactly the base view and any other
// aspect gets more room on one axis.
//
// Device safe-area insets apply only to HUD and edge controls; the canvas stays full-screen.
// edgeOffsets is the one rule for them: the left and right edges both clear the larger of the
// left and right insets, so the layout does not shift when the phone turns over, and the top and
// bottom edges clear their own.

type Size = Readonly<Pick<Rect, "height" | "width">>;

export const NO_INSETS: EdgeBox = { bottom: 0, left: 0, right: 0, top: 0 };

// Where an area sits in a larger span, centred across. centre: centred down as well. top: at the
// top, so extra height is a band below it. Each offset is a whole unit with the odd unit right or
// below.
export type AreaAlign = "centre" | "top";

// Where the base game area sits in the logical view: as placeArea, or safeTop: its top on the top
// safe-area inset rounded up to a whole logical pixel, so a band sits above it under the cutout
// and the rest below, but never so low that it leaves the view.
export type PlayAlign = AreaAlign | "safeTop";

// A game's base view (logical pixels) and where its game area sits in a larger view.
export interface PlayArea {
  readonly align: PlayAlign;
  readonly base: Size;
}

// CSS pixels per logical pixel: the largest scale that fits base in css.
export function viewScale(base: Size, css: Size): number {
  return Math.min(css.width / base.width, css.height / base.height);
}

// The logical view: css at viewScale, at least base, one axis wider with the aspect.
export function logicalView(base: Size, css: Size): Size {
  const s = viewScale(base, css);
  return { height: css.height / s, width: css.width / s };
}

// CSS pixel insets as logical pixels at s CSS pixels per logical pixel.
export function safeInsets(s: number, cssInsets: EdgeBox): EdgeBox {
  return {
    bottom: cssInsets.bottom / s,
    left: cssInsets.left / s,
    right: cssInsets.right / s,
    top: cssInsets.top / s,
  };
}

// The insets HUD and edge controls clear: left and right both the larger of the left and right
// insets, top and bottom their own.
export function edgeOffsets(insets: EdgeBox): EdgeBox {
  const side = Math.max(insets.left, insets.right);
  return { bottom: insets.bottom, left: side, right: side, top: insets.top };
}

// view with each edge moved in by the larger of margin and that edge's inset. Pass
// edgeOffsets(insets) for HUD and edge controls.
export function safeRect(insets: EdgeBox, margin: number, view: Size): Rect {
  const left = Math.max(margin, insets.left);
  const top = Math.max(margin, insets.top);
  return {
    height: view.height - top - Math.max(margin, insets.bottom),
    width: view.width - left - Math.max(margin, insets.right),
    x: left,
    y: top,
  };
}

// The offset that centres length in span on a whole unit: floor((floor(span) - length) / 2), at
// least 0. A span a float error short of a whole unit (744 / (744 / 720)) counts as that unit, so
// a view that fits the base exactly on an axis has no band there.
function centred(span: number, length: number): number {
  return Math.max(0, Math.floor((Math.floor(span + 1e-9) - length) / 2));
}

// area placed in span by align, on whole units. In device pixels it is a camera's viewport;
// renderScale's topCentredViewport is placeArea("top", fit.backing, fit.view).
export function placeArea(align: AreaAlign, span: Size, area: Size): Rect {
  return {
    height: area.height,
    width: area.width,
    x: centred(span.width, area.width),
    y: align === "top" ? 0 : centred(span.height, area.height),
  };
}

// The game area: the base view placed in the logical view by area.align, insets the safe-area
// insets in logical pixels (only safeTop reads them). Screens of other aspects show bands outside
// it.
export function playView(area: PlayArea, insets: EdgeBox, view: Size): Rect {
  const { align, base } = area;
  if (align !== "safeTop") {
    return placeArea(align, view, base);
  }
  // As centred() does, a top inset a float error past a whole pixel counts as that pixel.
  const room = Math.max(0, Math.floor(view.height + 1e-9) - base.height);
  return {
    ...placeArea("top", view, base),
    y: Math.min(Math.max(0, Math.ceil(insets.top - 1e-9)), room),
  };
}

// The game area clamped by safeRect(edgeOffsets(insets), margin, view), in game-area pixels: from
// the game area's top-left corner.
export function safeGameArea(
  context: PlayArea & { readonly margin: number },
  insets: EdgeBox,
  view: Size,
): Rect {
  const area = playView(context, insets, view);
  const safe = safeRect(edgeOffsets(insets), context.margin, view);
  const left = Math.max(area.x, safe.x);
  const top = Math.max(area.y, safe.y);
  const right = Math.min(area.x + area.width, safe.x + safe.width);
  const bottom = Math.min(area.y + area.height, safe.y + safe.height);
  return { height: bottom - top, width: right - left, x: left - area.x, y: top - area.y };
}

// The HUD rect: the lines the HUD's drawn art meets, edge in from the game area's edges and
// clear of edgeOffsets(insets), on whole pixels. Both sides keep the larger clearance from their
// game area edge, so the HUD stays symmetric about the game area. The top clears the top inset;
// the bottom stays edge above the game area's bottom and clears the bottom inset.
export function hudRect(
  context: PlayArea & { readonly edge: number },
  insets: EdgeBox,
  view: Size,
): Rect {
  const { edge } = context;
  const area = playView(context, insets, view);
  const offsets = edgeOffsets(insets);
  const areaRight = area.x + area.width;
  const side = Math.ceil(
    Math.max(edge, offsets.left - area.x, areaRight - (view.width - offsets.right)),
  );
  const top = Math.ceil(Math.max(area.y + edge, offsets.top));
  const bottom = Math.min(
    area.y + area.height - edge,
    view.height - Math.ceil(Math.max(edge, offsets.bottom)),
  );
  return { height: bottom - top, width: area.width - 2 * side, x: area.x + side, y: top };
}
