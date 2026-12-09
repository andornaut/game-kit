import { describe, expect, it } from "vitest";

import { clampInto, type Point, type Rect } from "../rect.ts";
import { frameGridOrigin, type FrameTurn, pageRectToFrame, pageToGame } from "./pagePoint.ts";

// A 648x360 game drawn at 720x400 (10/9 scale) with 140 px bars either side, unturned; turned,
// the same canvas on its side, its box 400 wide and 720 tall with 140 px bars above and below, so
// the game's top-left is the box's top-right turned by 90 and its bottom-left turned by -90.
const GAME = { height: 360, width: 648 };
const CANVAS: Record<FrameTurn, { height: number; width: number; x: number; y: number }> = {
  0: { height: 400, width: 720, x: 140, y: 0 },
  90: { height: 720, width: 400, x: 0, y: 140 },
  [-90]: { height: 720, width: 400, x: 0, y: 140 },
};

describe("pageToGame", () => {
  it.each<[string, FrameTurn, Point, Point]>([
    ["the canvas's top-left", 0, { x: 140, y: 0 }, { x: 0, y: 0 }],
    ["mid-canvas", 0, { x: 500, y: 200 }, { x: 324, y: 180 }],
    ["the left bar", 0, { x: 50, y: 200 }, { x: -81, y: 180 }],
    ["above the canvas", 0, { x: 500, y: -30 }, { x: 324, y: -27 }],
    ["the game's top-left", 90, { x: 400, y: 140 }, { x: 0, y: 0 }],
    ["the bar above the game's left edge", 90, { x: 200, y: 50 }, { x: -81, y: 180 }],
    ["right of the canvas", 90, { x: 430, y: 500 }, { x: 324, y: -27 }],
    ["the game's top-left", -90, { x: 0, y: 860 }, { x: 0, y: 0 }],
    ["the bar below the game's left edge", -90, { x: 200, y: 950 }, { x: -81, y: 180 }],
    ["left of the canvas", -90, { x: -30, y: 500 }, { x: 324, y: -27 }],
  ])("maps %s, turned %i, without clamping", (_, turn, client, game) => {
    expect(pageToGame(turn, CANVAS[turn], GAME, client)).toEqual(game);
  });

  it.each<[string, FrameTurn, Point, Point]>([
    ["a corner beyond both edges", 0, { x: 1000, y: 500 }, { x: 647, y: 359 }],
    ["the game's bottom-right", 90, { x: 0, y: 860 }, { x: 647, y: 359 }],
    ["the game's bottom-right", -90, { x: 400, y: 140 }, { x: 647, y: 359 }],
  ])(
    "maps %s, turned %i, onto the game's nearest pixel through clampInto",
    (_, turn, client, game) => {
      const point = pageToGame(turn, CANVAS[turn], GAME, client);
      expect(clampInto({ ...GAME, x: 0, y: 0 }, point)).toEqual(game);
    },
  );
});

// A row 280 wide and 44 tall, 100 from the frame's left and 50 from its top, in an 844x390 frame
// on a 390x844 portrait page: turned by 90 the frame's top-left is the page's top-right, turned
// by -90 its bottom-left; unturned, the frame sits 8 in from the page's corner.
const ROW = { height: 44, width: 280, x: 100, y: 50 };
const PAGE_FRAME: Record<FrameTurn, Rect> = {
  0: { height: 390, width: 844, x: 8, y: 8 },
  90: { height: 844, width: 390, x: 0, y: 0 },
  [-90]: { height: 844, width: 390, x: 0, y: 0 },
};
const DRAWN: Record<FrameTurn, Rect> = {
  0: { height: 44, width: 280, x: 108, y: 58 },
  90: { height: 280, width: 44, x: 296, y: 100 },
  [-90]: { height: 280, width: 44, x: 50, y: 464 },
};

describe("pageRectToFrame", () => {
  it.each<FrameTurn>([0, 90, -90])("maps a box drawn turned %i into the frame's axes", (turn) => {
    expect(pageRectToFrame(turn, PAGE_FRAME[turn], DRAWN[turn])).toEqual(ROW);
  });
});

describe("frameGridOrigin", () => {
  // The page edge, in client CSS px, that a frame offset v from the drawn row's corner lies on
  // along each frame axis: turned by 90 the frame's x runs down the page and its y leftward from
  // the row's right edge; turned by -90 its x runs up from the row's bottom edge and its y
  // rightward.
  const pageEdges = (turn: FrameTurn, rect: Rect, v: number) => {
    if (turn === 90) {
      return { x: rect.y + v, y: rect.x + rect.width - v };
    }
    if (turn === -90) {
      return { x: rect.y + rect.height - v, y: rect.x + v };
    }
    return { x: rect.x + v, y: rect.y + v };
  };

  it.each<FrameTurn>([0, 90, -90])(
    "puts a frame offset on the page's device grid, turned %i",
    (turn) => {
      // A fractional box, as a page at a device pixel ratio of 3 lays it out.
      const rect = { height: 280.333, width: 44.667, x: 296.333, y: 100.667 };
      const origin = frameGridOrigin(turn, rect);
      for (const v of [0, 1 / 3, 12.5, 44]) {
        const edges = pageEdges(turn, rect, v);
        expect(Math.abs(origin.x + v)).toBeCloseTo(edges.x, 9);
        expect(Math.abs(origin.y + v)).toBeCloseTo(edges.y, 9);
      }
    },
  );

  it("is the box's corner unturned", () => {
    expect(frameGridOrigin(0, DRAWN[0])).toEqual({ x: 108, y: 58 });
  });
});
