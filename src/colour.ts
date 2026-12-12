// 0xrrggbb colours as CSS text and back, and their sRGB channel blend.

// A 0xrrggbb colour as CSS #rrggbb, lowercase. The colour is not checked: an integer above
// 0xffffff gives more than six digits, and a negative or fractional one gives its toString(16).
export function cssHex(colour: number): string {
  return `#${colour.toString(16).padStart(6, "0")}`;
}

// cssHex(colour) followed by alpha (0 to 1) as two hex digits, Math.round(alpha x 255), for
// CSS #rrggbbaa. The alpha is not checked either.
export function cssHexAlpha(alpha: number, colour: number): string {
  return `${cssHex(colour)}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0")}`;
}

// "#rrggbb" or "rrggbb" as 0xrrggbb: Number.parseInt of text without one leading #, base 16.
// Malformed text gives parseInt's result: NaN, or the value of its leading hex digits.
export function hexColour(text: string): number {
  return Number.parseInt(text.replace(/^#/, ""), 16);
}

// Encoded sRGB byte channels of an integer from 0x000000 through 0xffffff, in RGB order.
export function rgbBytes(colour: number): readonly [number, number, number] {
  return [(colour >>> 16) & 255, (colour >>> 8) & 255, colour & 255];
}

// The 0xrrggbb colour fraction of the way from from to to, each 8-bit channel
// Math.round(a + (b - a) x fraction) in its place, with no colour space conversion. A fraction
// outside 0 to 1 can carry a channel past 8 bits into its neighbour.
export function mixRgb(from: number, to: number, fraction: number): number {
  const channel = (shift: number) => {
    const a = (from >> shift) & 255;
    const b = (to >> shift) & 255;
    return Math.round(a + (b - a) * fraction) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}
