// A vector font's vertical metrics and where they put its ink in a CSS line box.

// The font's hhea ascent and descent, which set a CSS line's content area, and its OS/2 cap
// height, each as a fraction of the font size (units per em divided out, such as 1854 / 2048).
export interface FontFaceMetrics {
  readonly ascent: number;
  readonly capHeight: number;
  readonly descent: number;
}

// A line of text's font size and CSS line height, in the caller's units.
export interface LineType {
  readonly lineHeight: number;
  readonly size: number;
}

// How far the top of the cap height sits below the top of a CSS line box of type in face: the
// half-leading, then the ascent above the cap height, in type's units and unrounded.
export function capTop(face: FontFaceMetrics, type: LineType): number {
  const { ascent, capHeight, descent } = face;
  const { lineHeight, size } = type;
  return (lineHeight - (ascent + descent) * size) / 2 + (ascent - capHeight) * size;
}
