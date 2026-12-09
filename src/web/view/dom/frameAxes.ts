// Measuring boxes in the page frame's own axes. The turned-frame stylesheets
// (../frameTurnLandscapeGame.css, ../frameTurnPortraitGame.css) turn <body> by 90 or -90 degrees
// on a touch screen showing the other orientation than the game's, so getBoundingClientRect gives
// a box in the page's axes, its width and height swapped. A layout measurement reads its boxes
// through frameBox, which undoes the turn.
import type { Rect } from "../../../rect.ts";
import { type FrameTurn, pageRectToFrame } from "../../../view/index.ts";

export interface FrameAxes {
  // <body>'s box as drawn on the page, in client CSS px.
  readonly frame: Rect;
  readonly turn: FrameTurn;
}

// The turn <body> is drawn at: its computed transform's rotation, 90 or -90 under a turned-frame
// stylesheet and 0 otherwise. The computed style is read rather than watchFrameTurn's mark on
// <html>, since the stylesheet turns the frame before any script runs and whether or not a game
// watches the turn.
export function readFrameTurn(document: Document): FrameTurn {
  const { body, defaultView } = document;
  const transform = defaultView?.getComputedStyle(body).transform ?? "none";
  const matrix = /^matrix\(([^)]*)\)$/.exec(transform);
  // matrix(a, b, c, d, e, f): b is the sine of the rotation.
  const sine = matrix === null ? 0 : Number.parseFloat(matrix[1]!.split(",")[1] ?? "");
  if (sine > 0.5) {
    return 90;
  }
  return sine < -0.5 ? -90 : 0;
}

// The page frame's turn and box now. Read once per measurement pass: each read takes the computed
// style.
export function readFrameAxes(document: Document): FrameAxes {
  const box = document.body.getBoundingClientRect();
  return {
    frame: { height: box.height, width: box.width, x: box.left, y: box.top },
    turn: readFrameTurn(document),
  };
}

// element's border box as drawn, in client CSS px in the frame's axes from the frame's top-left:
// the turn undone, so its width runs along the frame's width. Only lengths and offsets between
// boxes read with the same axes are meaningful.
export function frameBox(axes: FrameAxes, element: Element): Rect {
  const box = element.getBoundingClientRect();
  return pageRectToFrame(axes.turn, axes.frame, {
    height: box.height,
    width: box.width,
    x: box.left,
    y: box.top,
  });
}
