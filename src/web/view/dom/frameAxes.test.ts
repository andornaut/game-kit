// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FrameTurn } from "../../../view/pagePoint.ts";
import { FRAME_TURN_ATTRIBUTE } from "../index.ts";
import {
  followFrameInsets,
  frameBox,
  readDrawnFrameTurn,
  readFrameAxes,
  readFrameInsets,
} from "./frameAxes.ts";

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

describe("readDrawnFrameTurn", () => {
  it.each<FrameTurn>([0, 90, -90])("reads <body>'s drawn turn %i", (turn) => {
    turnBody(turn);
    expect(readDrawnFrameTurn(document)).toBe(turn);
  });

  it("takes a transform without a turn as unturned", () => {
    document.body.style.transform = "translateX(10px)";
    expect(readDrawnFrameTurn(document)).toBe(0);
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

describe("readFrameInsets", () => {
  afterEach(() => {
    document.documentElement.removeAttribute("style");
  });

  const insets = (values: Record<string, string>) => {
    for (const [edge, value] of Object.entries(values)) {
      document.documentElement.style.setProperty(`--inset-${edge}`, value);
    }
  };

  it("reads the frame's own edges' insets in CSS px", () => {
    insets({ bottom: "0px", left: "62px", right: "34.5px", top: "0px" });
    expect(readFrameInsets(document)).toEqual({ bottom: 0, left: 62, right: 34.5, top: 0 });
  });

  it("follows the insets through resizes and frame turns until stopped", async () => {
    insets({ bottom: "21px", left: "62px", right: "62px", top: "0px" });
    const listener = vi.fn();
    const stop = followFrameInsets(document, listener);
    expect(listener).toHaveBeenLastCalledWith({ bottom: 21, left: 62, right: 62, top: 0 });
    window.dispatchEvent(new Event("resize"));
    expect(listener).toHaveBeenCalledTimes(1);
    insets({ bottom: "0px", left: "62px", right: "34px" });
    window.dispatchEvent(new Event("resize"));
    expect(listener).toHaveBeenLastCalledWith({ bottom: 0, left: 62, right: 34, top: 0 });
    insets({ left: "21px", right: "0px", top: "62px" });
    document.documentElement.setAttribute(FRAME_TURN_ATTRIBUTE, "-90");
    await vi.waitFor(() =>
      expect(listener).toHaveBeenLastCalledWith({ bottom: 0, left: 21, right: 0, top: 62 }),
    );
    expect(listener).toHaveBeenCalledTimes(3);
    // A failing read keeps the last insets.
    document.documentElement.style.removeProperty("--inset-top");
    window.dispatchEvent(new Event("resize"));
    stop();
    stop();
    insets({ top: "5px" });
    window.dispatchEvent(new Event("resize"));
    expect(listener).toHaveBeenCalledTimes(3);
    document.documentElement.removeAttribute(FRAME_TURN_ATTRIBUTE);
  });

  it("throws where an inset is not a CSS px length", () => {
    insets({ bottom: "0px", left: "62px", right: "0px" });
    expect(() => readFrameInsets(document)).toThrow(/--inset-top is not a CSS px length/);
    insets({ top: "env(safe-area-inset-top, 0px)" });
    expect(() => readFrameInsets(document)).toThrow(/--inset-top/);
  });
});
