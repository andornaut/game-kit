import { describe, expect, it } from "vitest";

import { capTop } from "./fontFace.ts";

// Liberation Sans's metrics, as Ada and Chibi give them.
const FACE = { ascent: 1854 / 2048, capHeight: 1409 / 2048, descent: 434 / 2048 };

describe("capTop", () => {
  it("adds the half-leading to the ascent above the cap height", () => {
    const type = { lineHeight: 24, size: 16 };
    const halfLeading = (24 - (2288 / 2048) * 16) / 2;
    expect(capTop(FACE, type)).toBeCloseTo(halfLeading + (445 / 2048) * 16, 12);
  });

  it("is the ascent above the cap height in a line exactly the content area", () => {
    const size = 2048;
    expect(capTop(FACE, { lineHeight: 1854 + 434, size })).toBe(445 * (size / 2048));
  });

  it("goes negative when the line is shorter than the content area", () => {
    expect(capTop(FACE, { lineHeight: 10, size: 20 })).toBeLessThan(0);
  });
});
