import { describe, expect, it } from "vitest";

import { cssHex, cssHexAlpha, hexColour, mixRgb, rgbBytes } from "./colour.ts";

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

describe("rgbBytes", () => {
  it("extracts encoded channels in RGB order", () => {
    expect(rgbBytes(hexColour("#a319f0"))).toEqual([0xa3, 0x19, 0xf0]);
    expect(rgbBytes(0)).toEqual([0, 0, 0]);
    expect(rgbBytes(0xffffff)).toEqual([255, 255, 255]);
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

// Verbatim game copies, the oracles.
// Ada src/art/destructionArt.ts mixColor.
function adaMixColor(from: number, to: number, amount: number): number {
  const channel = (shift: number) => {
    const a = (from >> shift) & 255;
    const b = (to >> shift) & 255;
    return Math.round(a + (b - a) * amount) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}
// Ada src/art/shipJets.ts layerColor, with the layer's colours as parameters.
function adaLayerColor(from: number, to: number, f: number): number {
  let color = 0;
  for (const shift of [16, 8, 0]) {
    const a = (from >> shift) & 255;
    const b = (to >> shift) & 255;
    color |= Math.round(a + (b - a) * f) << shift;
  }
  return color;
}
// Ada src/ui/statusPill.ts blendHex.
function adaBlendHex(from: string, to: string, amount: number): string {
  const a = Number.parseInt(from.slice(1), 16);
  const b = Number.parseInt(to.slice(1), 16);
  const channel = (shift: number) => {
    const x = (a >> shift) & 255;
    const y = (b >> shift) & 255;
    return Math.round(x + (y - x) * amount);
  };
  return `#${[16, 8, 0].map((shift) => channel(shift).toString(16).padStart(2, "0")).join("")}`;
}
// Ada art/tools/ship-model.ts mix.
function adaShipModelMix(a: string, b: string, t: number): string {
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
  const fractions = [0, 0.1, 0.16, 1 / 3, 0.45, 0.5, 0.65, 0.999, 1];

  it("matches Ada's numeric copies bit for bit, fractions outside 0 to 1 included", () => {
    for (const from of COLOURS) {
      for (const to of COLOURS) {
        for (const fraction of [...fractions, -0.5, 1.5]) {
          expect(mixRgb(from, to, fraction)).toBe(adaMixColor(from, to, fraction));
          expect(mixRgb(from, to, fraction)).toBe(adaLayerColor(from, to, fraction));
        }
      }
    }
  });

  it("matches Ada's #rrggbb copies through hexColour and cssHex", () => {
    for (const from of COLOURS) {
      for (const to of COLOURS) {
        for (const fraction of fractions) {
          const [a, b] = [cssHex(from), cssHex(to)];
          const mixed = cssHex(mixRgb(hexColour(a), hexColour(b), fraction));
          expect(mixed).toBe(adaBlendHex(a, b, fraction));
          expect(mixed).toBe(adaShipModelMix(a, b, fraction));
        }
      }
    }
    expect(mixRgb(0x000000, 0xffffff, 0.5)).toBe(0x808080);
  });
});
