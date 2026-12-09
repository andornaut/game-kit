// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";

import { CONTROL_GLYPH_PATHS, type ControlGlyph, createControlGlyph } from "./controlGlyph.ts";

describe("createControlGlyph", () => {
  it.each(Object.keys(CONTROL_GLYPH_PATHS) as ControlGlyph[])(
    "draws %s in currentColor with no fixed size",
    (name) => {
      const glyph = createControlGlyph(document, name);
      expect(glyph.namespaceURI).toBe("http://www.w3.org/2000/svg");
      expect(glyph.getAttribute("viewBox")).toBe("0 0 16 16");
      expect(glyph.getAttribute("aria-hidden")).toBe("true");
      expect(glyph.getAttribute("stroke")).toBe("currentColor");
      expect(glyph.hasAttribute("width")).toBe(false);
      expect(glyph.hasAttribute("height")).toBe(false);
      const paths = [...glyph.querySelectorAll("path")];
      expect(paths.map((path) => path.getAttribute("d"))).toEqual(
        CONTROL_GLYPH_PATHS[name].map((shape) => shape.d),
      );
      for (const [i, shape] of CONTROL_GLYPH_PATHS[name].entries()) {
        expect(paths[i]?.getAttribute("fill")).toBe(shape.filled === true ? "currentColor" : null);
      }
    },
  );

  it("refuses an unknown glyph", () => {
    expect(() => createControlGlyph(document, "toString" as ControlGlyph)).toThrow(RangeError);
  });
});
