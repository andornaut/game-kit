import { describe, expect, it } from "vitest";

import { cssHex, cssHexAlpha, hexColour, mixRgb, rgbBytes } from "./colour.ts";

const COLOURS = [0, 0x1, 0xff, 0x00ff00, 0x0a0b0c, 0x123456, 0xabcdef, 0xffffff];

describe("cssHex", () => {
  it("writes lowercase #rrggbb padded to six digits, without checking the colour", () => {
    expect(cssHex(0xabcdef)).toBe("#abcdef");
    expect(cssHex(0x10)).toBe("#000010");
    expect(cssHex(0)).toBe("#000000");
    expect(cssHex(0x1000000)).toBe("#1000000");
    expect(cssHex(-1)).toBe("#0000-1");
    expect(cssHex(1.5)).toBe("#0001.8");
  });
});

describe("cssHexAlpha", () => {
  it("appends the alpha as two hex digits, rounded from alpha x 255", () => {
    expect(cssHexAlpha(0.65, 0x102030)).toBe("#102030a6");
    expect(cssHexAlpha(0, 0x102030)).toBe("#10203000");
    expect(cssHexAlpha(0.002, 0x102030)).toBe("#10203001");
    expect(cssHexAlpha(1, 0x10)).toBe("#000010ff");
  });
});

describe("rgbBytes", () => {
  it("extracts encoded channels in RGB order", () => {
    expect(rgbBytes(hexColour("#a319f0"))).toEqual([0xa3, 0x19, 0xf0]);
    expect(rgbBytes(0)).toEqual([0, 0, 0]);
    expect(rgbBytes(0xffffff)).toEqual([255, 255, 255]);
  });
});

describe("hexColour", () => {
  it("reads what cssHex writes, with or without the leading # and in either case", () => {
    for (const colour of COLOURS) {
      const hex = cssHex(colour);
      expect(hexColour(hex)).toBe(colour);
      expect(hexColour(hex.slice(1))).toBe(colour);
      expect(hexColour(hex.toUpperCase())).toBe(colour);
    }
  });

  it("removes only one leading # and gives parseInt's result for malformed text", () => {
    for (const text of ["##123456", "", "#", "zz"]) {
      expect(hexColour(text)).toBeNaN();
    }
    expect(hexColour("#12zz")).toBe(0x12);
    expect(hexColour("12#3456")).toBe(0x12);
    expect(hexColour("#abcdef01")).toBe(0xabcdef01);
  });
});

// Mixes each channel from its two hex digits, with no bit operations.
function mixHexText(a: string, b: string, t: number): string {
  const [p, q] = [a, b].map((c) => [1, 3, 5].map((i) => Number.parseInt(c.slice(i, i + 2), 16)));
  return `#${p!
    .map((c, i) =>
      Math.round(c + (q![i]! - c) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

describe("mixRgb", () => {
  it("gives from at 0, to at 1 and each channel's rounded blend between", () => {
    expect(mixRgb(0x123456, 0xabcdef, 0)).toBe(0x123456);
    expect(mixRgb(0x123456, 0xabcdef, 1)).toBe(0xabcdef);
    expect(mixRgb(0x102030, 0x304050, 0.25)).toBe(0x182838);
    expect(mixRgb(0x000000, 0xffffff, 0.5)).toBe(0x808080);
  });

  it("carries a channel past 8 bits into its neighbour for a fraction outside 0 to 1", () => {
    expect(mixRgb(0x0000ff, 0x000000, -0.5)).toBe(0x00017f);
  });

  it("matches a mix of each channel's hex digits for fractions from 0 to 1", () => {
    for (const from of COLOURS) {
      for (const to of COLOURS) {
        for (const fraction of [0, 0.1, 0.16, 1 / 3, 0.45, 0.5, 0.65, 0.999, 1]) {
          const [a, b] = [cssHex(from), cssHex(to)];
          expect(cssHex(mixRgb(from, to, fraction))).toBe(mixHexText(a, b, fraction));
        }
      }
    }
  });
});
