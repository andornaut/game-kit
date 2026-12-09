// 0xrrggbb colours as CSS text and back.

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
