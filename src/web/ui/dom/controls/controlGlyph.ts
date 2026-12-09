// Smooth SVG control glyphs: simple icons for close, exit, menu, pause and sound controls, drawn in
// a 16 unit box in currentColor with round caps and joins. The SVG has no fixed size, so the
// owning control's face sizes it, and it is decorative: the control supplies its accessible name.

export type ControlGlyph = "close" | "exit" | "menu" | "pause" | "sound-off" | "sound-on";

export const CONTROL_GLYPH_CLASS = "ui-control-glyph";

interface GlyphPath {
  readonly d: string;
  // A filled shape, such as the pause bars, instead of a stroke.
  readonly filled?: boolean;
}

const SPEAKER: GlyphPath = { d: "M2 6h2l3-3v10l-3-3H2z", filled: true };

// Each glyph's paths in its 16 unit box.
export const CONTROL_GLYPH_PATHS: Readonly<Record<ControlGlyph, readonly GlyphPath[]>> = {
  close: [{ d: "M3.5 3.5l9 9m0-9-9 9" }],
  exit: [{ d: "M6 3H2.5v10H6M6 8h7.5m-3-3 3 3-3 3" }],
  menu: [{ d: "M2.5 4h11m-11 4h11m-11 4h11" }],
  pause: [{ d: "M4 3h3v10H4zM9 3h3v10H9z", filled: true }],
  "sound-off": [SPEAKER, { d: "M10 6l4 4m0-4-4 4" }],
  "sound-on": [SPEAKER, { d: "M9 5.5q2.5 2.5 0 5m2-7.5q5 5 0 10" }],
};

const SVG = "http://www.w3.org/2000/svg";

// Throws RangeError on an unknown glyph.
export function createControlGlyph(document: Document, glyph: ControlGlyph): SVGSVGElement {
  if (!Object.hasOwn(CONTROL_GLYPH_PATHS, glyph)) {
    throw new RangeError("Unknown control glyph");
  }
  const svg = document.createElementNS(SVG, "svg");
  for (const [name, value] of [
    ["aria-hidden", "true"],
    ["class", CONTROL_GLYPH_CLASS],
    ["data-ui-control-glyph", glyph],
    ["fill", "none"],
    ["focusable", "false"],
    ["stroke", "currentColor"],
    ["stroke-linecap", "round"],
    ["stroke-linejoin", "round"],
    ["stroke-width", "1.5"],
    ["viewBox", "0 0 16 16"],
  ] as const) {
    svg.setAttribute(name, value);
  }
  for (const shape of CONTROL_GLYPH_PATHS[glyph]) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", shape.d);
    if (shape.filled === true) {
      path.setAttribute("fill", "currentColor");
      path.setAttribute("stroke", "none");
    }
    svg.append(path);
  }
  return svg;
}
