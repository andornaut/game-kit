// Measuring boxes in the page frame's own axes. The turned-frame stylesheets
// (../frameTurnLandscapeGame.css, ../frameTurnPortraitGame.css) turn <body> by 90 or -90 degrees
// on a touch screen showing the other orientation than the game's, so getBoundingClientRect gives
// a box in the page's axes, its width and height swapped. A layout measurement reads its boxes
// through frameBox, which undoes the turn, and the safe-area insets on the frame's own edges
// through readFrameInsets.
import type { EdgeBox, Rect } from "../../../rect.ts";
import { type FrameTurn, pageRectToFrame } from "../../../view/index.ts";
import { FRAME_TURN_ATTRIBUTE } from "../index.ts";

export interface FrameAxes {
  // <body>'s box as drawn on the page, in client CSS px.
  readonly frame: Rect;
  readonly turn: FrameTurn;
}

// The turn <body> is drawn at: its computed transform's rotation, 90 or -90 under a turned-frame
// stylesheet and 0 otherwise. The computed style is read rather than watchFrameTurn's mark on
// <html>, since the stylesheet turns the frame before any script runs and whether or not a game
// watches the turn.
export function readDrawnFrameTurn(document: Document): FrameTurn {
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
    turn: readDrawnFrameTurn(document),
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

// The safe-area insets on the page frame's own edges, in CSS px: the turned-frame stylesheets'
// --inset-* properties on <html>, which follow the frame turn and compute to CSS px. For a game
// that places HUD in the canvas: view/playView edgeOffsets(insets) gives the offsets HUD and edge
// controls keep, as ui.css's --ui-edge-offset-* do. Read again when the frame resizes or turns,
// such as in a followFrameTurn refit, or follow them with followFrameInsets. Throws where a
// property is not a CSS px length, such as without a turned-frame stylesheet.
export function readFrameInsets(document: Document): EdgeBox {
  const { defaultView, documentElement } = document;
  if (defaultView === null) {
    throw new Error("Frame insets require a document window");
  }
  const style = defaultView.getComputedStyle(documentElement);
  const read = (edge: keyof EdgeBox): number => {
    const value = style.getPropertyValue(`--inset-${edge}`).trim();
    const px = /^(\d+(?:\.\d+)?(?:e[+-]?\d+)?)px$/i.exec(value);
    if (px === null) {
      throw new Error(`--inset-${edge} is not a CSS px length: ${JSON.stringify(value)}`);
    }
    return Number(px[1]);
  };
  return { bottom: read("bottom"), left: read("left"), right: read("right"), top: read("top") };
}

const sameInsets = (a: EdgeBox, b: EdgeBox) =>
  a.bottom === b.bottom && a.left === b.left && a.right === b.right && a.top === b.top;

// Calls listener with readFrameInsets(document) now and again whenever they change: rechecked on
// each window resize, visual viewport resize and change of the frame turn's mark on <html>, since
// an installed app can learn its insets after the first layout. Returns an idempotent function
// that stops following. Throws as readFrameInsets does, now; a later failing read keeps the last
// insets.
export function followFrameInsets(
  document: Document,
  listener: (insets: EdgeBox) => void,
): () => void {
  const { defaultView, documentElement } = document;
  if (defaultView === null) {
    throw new Error("Frame insets require a document window");
  }
  let last = readFrameInsets(document);
  listener(last);
  const recheck = () => {
    let now: EdgeBox;
    try {
      now = readFrameInsets(document);
    } catch {
      return;
    }
    if (!sameInsets(now, last)) {
      last = now;
      listener(now);
    }
  };
  defaultView.addEventListener("resize", recheck);
  defaultView.visualViewport?.addEventListener("resize", recheck);
  const observer = new defaultView.MutationObserver(recheck);
  observer.observe(documentElement, { attributeFilter: [FRAME_TURN_ATTRIBUTE] });
  let stopped = false;
  return () => {
    if (stopped) {
      return;
    }
    stopped = true;
    defaultView.removeEventListener("resize", recheck);
    defaultView.visualViewport?.removeEventListener("resize", recheck);
    observer.disconnect();
  };
}
