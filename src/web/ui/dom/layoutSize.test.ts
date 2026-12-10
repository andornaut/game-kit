// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import { layoutRoom } from "./layoutSize.ts";

// The landscape phone's unit, 402 / 360.
const UNIT = 402 / 360;

// A box of the given computed style, laid out, with offsetWidth and clientWidth its whole px.
function box(
  style: Partial<Record<"borderLeftWidth" | "boxSizing" | "paddingLeft" | "width", string>>,
  whole: { client: number; offset: number },
): HTMLElement {
  const element = document.createElement("div");
  document.body.append(element);
  Object.defineProperty(element, "clientWidth", { value: whole.client });
  Object.defineProperty(element, "offsetWidth", { value: whole.offset });
  vi.spyOn(element, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  const read = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((target, pseudo) =>
    target === element
      ? ({
          borderBottomWidth: "0px",
          borderLeftWidth: "0px",
          borderRightWidth: "0px",
          borderTopWidth: "0px",
          boxSizing: "border-box",
          height: "40px",
          paddingBottom: "0px",
          paddingLeft: "0px",
          paddingRight: "0px",
          paddingTop: "0px",
          width: "0px",
          ...style,
        } as CSSStyleDeclaration)
      : read(target, pseudo),
  );
  return element;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("layoutRoom", () => {
  it("keeps the last unit of a box sized to whole units at a non-integer unit", () => {
    // 226 units are 252.367 CSS px, kept to 1/64 px; clientWidth's 252 would leave 225.
    const width = Math.floor(226 * UNIT * 64) / 64;
    const element = box({ width: `${width}px` }, { client: 252, offset: 252 });
    expect(Math.floor(element.clientWidth / UNIT)).toBe(225);
    expect(layoutRoom("content", UNIT, element)).toBe(226);
    expect(layoutRoom("content", 1, element)).toBe(252);
  });

  it("rounds a box short of a whole unit down", () => {
    const element = box({ width: `${226 * UNIT - 0.25}px` }, { client: 252, offset: 252 });
    expect(layoutRoom("content", UNIT, element)).toBe(225);
  });

  it("takes the padding off the content room and keeps it in the padding room", () => {
    const element = box(
      { paddingLeft: `${10 * UNIT}px`, width: `${236 * UNIT}px` },
      { client: 264, offset: 264 },
    );
    expect(layoutRoom("content", UNIT, element)).toBe(226);
    expect(layoutRoom("padding", UNIT, element)).toBe(236);
  });

  it("takes the borders and a classic scroll track off, but not a whole-px rounding", () => {
    const content = box(
      { borderLeftWidth: "2px", boxSizing: "content-box", width: "200.4px" },
      { client: 185, offset: 202 },
    );
    expect(layoutRoom("content", 1, content)).toBe(185);
    const rounded = box(
      { borderLeftWidth: "2.5px", boxSizing: "border-box", width: "202.5px" },
      { client: 200, offset: 203 },
    );
    expect(layoutRoom("content", 1, rounded)).toBe(200);
  });

  it("is zero without a layout box", () => {
    const element = box({ width: "200px" }, { client: 200, offset: 200 });
    vi.mocked(element.getClientRects).mockReturnValue([] as unknown as DOMRectList);
    expect(layoutRoom("content", 1, element)).toBe(0);
  });
});
