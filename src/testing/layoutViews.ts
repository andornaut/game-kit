import type { EdgeBox, Rect } from "../rect.ts";
import type { GameOrientation } from "../web/view/index.ts";

// The two views layout captures, layout test fixtures and fit tables use: the game's plain base
// view, and a real notched phone in the game's orientation with its own CSS safe-area insets. A
// screen at the base aspect gets exactly the base view, the tightest layout any screen produces,
// and safe-area insets exist only on notched phones, whose aspect is wider. Any other view is the
// same layout scaled or describes no real device.

export interface LayoutView {
  // The viewport in CSS pixels.
  readonly css: Readonly<Pick<Rect, "height" | "width">>;
  readonly devicePixelRatio: number;
  // The screen's safe-area insets in CSS pixels, env(safe-area-inset-*) on its own edges.
  readonly insets: EdgeBox;
  readonly name: "base" | "notched phone";
}

// The reference notched phone: 874x402 CSS at DPR 3 in landscape, insets 62 left and right and
// 21 bottom; in portrait 402x874, insets 62 top and 34 bottom.
export const NOTCHED_PHONE: Readonly<Record<GameOrientation, LayoutView>> = {
  landscape: {
    css: { height: 402, width: 874 },
    devicePixelRatio: 3,
    insets: { bottom: 21, left: 62, right: 62, top: 0 },
    name: "notched phone",
  },
  portrait: {
    css: { height: 874, width: 402 },
    devicePixelRatio: 3,
    insets: { bottom: 34, left: 0, right: 0, top: 62 },
    name: "notched phone",
  },
};

// The base view, base CSS pixels at DPR 1 without insets, then the notched phone in orientation.
export function layoutViews(
  orientation: GameOrientation,
  base: Readonly<Pick<Rect, "height" | "width">>,
): readonly [LayoutView, LayoutView] {
  return [
    {
      css: { height: base.height, width: base.width },
      devicePixelRatio: 1,
      insets: { bottom: 0, left: 0, right: 0, top: 0 },
      name: "base",
    },
    NOTCHED_PHONE[orientation],
  ];
}
