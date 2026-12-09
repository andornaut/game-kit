import { describe, expect, it } from "vitest";

import { cssHex, cssHexAlpha, hexColour } from "./colour.ts";

// Verbatim game copies, the oracles.
// Archie src/ui/palette.ts colourFromHex and cssHex.
function archieColourFromHex(hex: string): number {
  return Number.parseInt(hex.replace(/^#/, ""), 16);
}
function archieCssHex(colour: number): string {
  return `#${colour.toString(16).padStart(6, "0")}`;
}
// Ada src/art/destructionArt.ts hexColor.
function adaHexColor(hex: string): number {
  return Number.parseInt(hex.replace("#", ""), 16);
}
// Chibi src/scenes/scenePalette.ts paletteColour's parse.
const chibiParse = (hex: string) => Number.parseInt(hex.slice(1), 16);
// Ada src/ui/notice.ts backgroundAt, with its ink string as a parameter.
const adaBackgroundAt = (ink: string, alpha: number): string =>
  `${ink}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0")}`;

const COLOURS = [0, 0x1, 0xff, 0x00ff00, 0x0a0b0c, 0x123456, 0xabcdef, 0xffffff];

describe("cssHex", () => {
  it("matches the game copies", () => {
    for (const colour of [...COLOURS, 0x1000000, -1, 1.5]) {
      expect(cssHex(colour)).toBe(archieCssHex(colour));
    }
    expect(cssHex(0xabcdef)).toBe("#abcdef");
    expect(cssHex(0x10)).toBe("#000010");
  });
});

describe("cssHexAlpha", () => {
  it("matches Ada's alpha form after the colour", () => {
    for (const colour of COLOURS) {
      for (const alpha of [0, 0.002, 0.25, 0.5, 0.65, 0.999, 1]) {
        expect(cssHexAlpha(alpha, colour)).toBe(adaBackgroundAt(archieCssHex(colour), alpha));
      }
    }
    expect(cssHexAlpha(0.65, 0x102030)).toBe("#102030a6");
  });
});

describe("hexColour", () => {
  it("matches the game copies with and without a leading #", () => {
    for (const colour of COLOURS) {
      const hex = archieCssHex(colour);
      expect(hexColour(hex)).toBe(archieColourFromHex(hex));
      expect(hexColour(hex)).toBe(adaHexColor(hex));
      expect(hexColour(hex)).toBe(chibiParse(hex));
      expect(hexColour(hex.slice(1))).toBe(colour);
      expect(hexColour(hex.toUpperCase())).toBe(colour);
    }
  });

  it("removes only one leading #, as Archie does", () => {
    for (const text of ["##123456", "12#3456", "", "#", "zz", "#12zz", "#abcdef01"]) {
      expect(Object.is(hexColour(text), archieColourFromHex(text))).toBe(true);
    }
    expect(hexColour("##123456")).toBeNaN();
    expect(hexColour("#12zz")).toBe(0x12);
  });
});
