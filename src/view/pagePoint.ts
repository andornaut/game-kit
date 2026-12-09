import type { Point, Rect } from "../rect.ts";

// How far the page's game frame is turned clockwise on the screen: 0, or 90 or -90 where the game
// is drawn on its side, such as a landscape game on a phone held in portrait.
export type FrameTurn = -90 | 0 | 90;

// A point on the page, in client pixels, in game pixels: canvasBox is the canvas's box on the page
// (its getBoundingClientRect), turned by turn and stretched to show a game gameSize big. Each axis
// scales on its own, so a canvas at a fractional zoom maps exactly. Turned by 90, the game's x
// runs down the page and its y from right to left, so the game's top-left is the box's top-right;
// turned by -90, its x runs up the page and its y from left to right, so its top-left is the
// box's bottom-left.
// Not clamped: a point off the canvas, in the bars or margins beside it, lies off the game by as
// far, so a drag across them still travels; clampInto puts it on the game's nearest pixel.
export function pageToGame(
  turn: FrameTurn,
  canvasBox: Rect,
  gameSize: Pick<Rect, "height" | "width">,
  client: Point,
): Point {
  if (turn === -90) {
    return {
      x: ((canvasBox.y + canvasBox.height - client.y) * gameSize.width) / canvasBox.height,
      y: ((client.x - canvasBox.x) * gameSize.height) / canvasBox.width,
    };
  }
  if (turn === 90) {
    return {
      x: ((client.y - canvasBox.y) * gameSize.width) / canvasBox.height,
      y: ((canvasBox.x + canvasBox.width - client.x) * gameSize.height) / canvasBox.width,
    };
  }
  return {
    x: ((client.x - canvasBox.x) * gameSize.width) / canvasBox.width,
    y: ((client.y - canvasBox.y) * gameSize.height) / canvasBox.height,
  };
}

// A box drawn on the page, in client pixels, in the page frame's own axes: frameBox is the
// frame's box on the page (its getBoundingClientRect), turned by turn, and the result is placed
// from the frame's own top-left, which the turn puts at frameBox's top-right turned by 90 and its
// bottom-left turned by -90. Turned, the box's width and height swap. Lengths keep their scale.
export function pageRectToFrame(turn: FrameTurn, frameBox: Rect, rect: Rect): Rect {
  if (turn === 90) {
    return {
      height: rect.width,
      width: rect.height,
      x: rect.y - frameBox.y,
      y: frameBox.x + frameBox.width - (rect.x + rect.width),
    };
  }
  if (turn === -90) {
    return {
      height: rect.width,
      width: rect.height,
      x: frameBox.y + frameBox.height - (rect.y + rect.height),
      y: rect.x - frameBox.x,
    };
  }
  return { height: rect.height, width: rect.width, x: rect.x - frameBox.x, y: rect.y - frameBox.y };
}

// The device pixel grid along the page frame's axes at rect, a box drawn on the page in client
// CSS px: a frame offset v CSS px from rect's top-left in the frame's axes lies on a device pixel
// edge where (origin + v) * devicePixelRatio is whole, on each axis. An axis the turn runs against
// the page's counts from rect's opposite page edge, negated, so the grid keeps its direction. Pass
// it as nineSlice deviceGrid's origin to snap frame offsets from rect's corner to device pixels.
export function frameGridOrigin(turn: FrameTurn, rect: Rect): Point {
  if (turn === 90) {
    return { x: rect.y, y: -(rect.x + rect.width) };
  }
  if (turn === -90) {
    return { x: -(rect.y + rect.height), y: rect.x };
  }
  return { x: rect.x, y: rect.y };
}
