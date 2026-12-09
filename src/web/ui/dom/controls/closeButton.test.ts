// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  CLOSE_BUTTON_CLASS,
  CLOSE_FACE_CLASS,
  CLOSE_SHAPE_ATTRIBUTE,
  createCloseButton,
} from "./closeButton.ts";
import { CONTROL_GLYPH_PATHS } from "./controlGlyph.ts";

const rule = { holdMs: 500, slopPx: 5 };

const css = readFileSync(join(import.meta.dirname, "closeButton.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

describe("createCloseButton", () => {
  it("is one named button whose face holds the kit X", () => {
    const activate = vi.fn();
    const close = createCloseButton(document, {
      className: "game-close",
      faceClassName: "game-close-face",
      getAction: () => ({ activate }),
      name: "Close",
      rule,
    });
    const { element, face } = close;
    expect(element.tagName).toBe("BUTTON");
    expect(element.getAttribute("aria-label")).toBe("Close");
    expect(element.className).toContain(`game-close ${CLOSE_BUTTON_CLASS}`);
    expect(element.getAttribute(CLOSE_SHAPE_ATTRIBUTE)).toBe("round");
    expect(element.getAttribute("data-ui-press-feedback")).toBe("owned");
    expect(face.className).toContain(`game-close-face ${CLOSE_FACE_CLASS}`);
    const glyph = face.querySelector("svg")!;
    expect(glyph.getAttribute("viewBox")).toBe("0 0 16 16");
    expect(glyph.getAttribute("aria-hidden")).toBe("true");
    const path = glyph.querySelector("path")!;
    expect(path.getAttribute("d")).toBe(CONTROL_GLYPH_PATHS.close[0]!.d);
    expect(glyph.getAttribute("stroke")).toBe("currentColor");
    expect(glyph.getAttribute("stroke-linecap")).toBe("round");
    expect(glyph.getAttribute("fill")).toBe("none");
    expect(element.textContent).toBe("");
    document.body.append(element);
    element.click();
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it("puts the game's glyph in place of the kit X, and takes a square face", () => {
    const art = document.createElement("img");
    const close = createCloseButton(document, {
      getAction: () => null,
      glyph: art,
      name: "Back",
      rule,
      shape: "square",
    });
    expect(close.face.querySelector("svg")).toBeNull();
    expect(close.face.contains(art)).toBe(true);
    expect(art.getAttribute("aria-hidden")).toBe("true");
    expect(close.element.getAttribute(CLOSE_SHAPE_ATTRIBUTE)).toBe("square");
  });

  it("refuses an empty name and an unknown shape", () => {
    expect(() => createCloseButton(document, { getAction: () => null, name: " ", rule })).toThrow(
      RangeError,
    );
    expect(() =>
      createCloseButton(document, {
        getAction: () => null,
        name: "Close",
        rule,
        shape: "oval" as never,
      }),
    ).toThrow(RangeError);
  });
});

describe("closeButton.css", () => {
  it("matches with zero specificity and holds no fixed lengths or rings", () => {
    for (const selector of css.match(/^\s*:?[^\s@}{;][^{};]*\{/gm) ?? []) {
      expect(selector.trim()).toMatch(/^:where\(/);
    }
    expect(css).not.toMatch(/\d(px|rem|em)\b/);
    expect(css).not.toMatch(/box-shadow|outline:(?!\s*none)/);
  });

  it("fills the face on focus and press, and uses system colours in forced colours", () => {
    expect(css).toMatch(
      /\.ui-close-button:focus-visible > \.ui-close-face\) \{[^}]*background-color: var\(--ui-colour-button-focus-face/,
    );
    const pressed = /\.ui-close-button\[data-ui-pressed\] > \.ui-close-face\) \{([^}]*)\}/.exec(
      css,
    );
    expect(pressed?.[1]).toContain("background-color: var(--ui-colour-button-pressed-face");
    const forced = css.slice(css.indexOf("@media (forced-colors: active)"));
    expect(forced).toContain("Highlight");
    expect(forced).toContain("HighlightText");
    expect(forced).toContain("GrayText");
    expect(forced).toContain("ButtonText");
  });
});
