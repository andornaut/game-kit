// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FrameTurn } from "../../../view/pagePoint.ts";
import { frameBox, readFrameAxes, readFrameTurn } from "./frameAxes.ts";

// The computed transforms Chromium gives <body> under frameTurnLandscapeGame.css on a 390x844
// portrait page, and unturned.
const TRANSFORM: Record<FrameTurn, string> = {
  0: "none",
  90: "matrix(6.12323e-17, 1, -1, 6.12323e-17, 390, 0)",
  [-90]: "matrix(6.12323e-17, -1, 1, 6.12323e-17, 0, 844)",
};

function drawn(element: Element, box: { height: number; width: number; x: number; y: number }) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
    ...box,
    bottom: box.y + box.height,
    left: box.x,
    right: box.x + box.width,
    toJSON: () => ({}),
    top: box.y,
  });
}

function turnBody(turn: FrameTurn) {
  const read = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((target, pseudo) =>
    target === document.body
      ? ({ transform: TRANSFORM[turn] } as CSSStyleDeclaration)
      : read(target, pseudo),
  );
  drawn(document.body, { height: 844, width: 390, x: 0, y: 0 });
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("readFrameTurn", () => {
  it.each<FrameTurn>([0, 90, -90])("reads <body>'s drawn turn %i", (turn) => {
    turnBody(turn);
    expect(readFrameTurn(document)).toBe(turn);
  });

  it("takes a transform without a turn as unturned", () => {
    document.body.style.transform = "translateX(10px)";
    expect(readFrameTurn(document)).toBe(0);
  });
});

describe("frameBox", () => {
  // A row 280 wide and 44 tall, 100 from the 844x390 frame's left and 50 from its top.
  it.each<[FrameTurn, { height: number; width: number; x: number; y: number }]>([
    [90, { height: 280, width: 44, x: 296, y: 100 }],
    [-90, { height: 280, width: 44, x: 50, y: 464 }],
  ])("measures a row drawn turned %i in the frame's axes", (turn, box) => {
    turnBody(turn);
    const row = document.createElement("div");
    document.body.append(row);
    drawn(row, box);
    expect(frameBox(readFrameAxes(document), row)).toEqual({
      height: 44,
      width: 280,
      x: 100,
      y: 50,
    });
  });
});
