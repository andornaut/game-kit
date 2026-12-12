// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createButton } from "./button.ts";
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
    // Base px lengths resolve at --ui-unit.
    expect(css.replaceAll("var(--ui-unit, 1) * 1px", "")).not.toMatch(/\d(px|rem|em)\b/);
    expect(css).not.toMatch(/box-shadow|outline:(?!\s*none)/);
  });

  it("fills the pressed face with theme or system colours", () => {
    const pressed = /\.ui-close-button\[data-ui-pressed\] > \.ui-close-face\) \{([^}]*)\}/.exec(
      css,
    );
    expect(pressed?.[1]?.replace(/\s+/g, " ")).toContain(
      "background-color: var(--ui-colour-button-pressed-face, var(--ui-button-focus-fill, Highlight));",
    );
    expect(pressed?.[1]).toContain(
      "var(--ui-colour-button-pressed-text, var(--ui-button-focus-text, HighlightText))",
    );
    const forced = css.slice(css.indexOf("@media (forced-colors: active)"));
    expect(forced).not.toContain(":focus-visible");
    expect(forced).toMatch(
      /\[data-ui-pressed\] > \.ui-close-face\) \{\s*background-color: ButtonText;\s*color: ButtonFace;/,
    );
    expect(forced).toContain("GrayText");
  });

  it("draws a resting disc of the game's size behind the face, recoloured under focus but not a press", () => {
    const rule = (selector: string) =>
      new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`).exec(
        css,
      )?.[1] ?? "";
    expect(rule(":where(.ui-close-button)")).toContain("isolation: isolate;");
    const disc = rule(":where(.ui-close-button > .ui-close-face)::before");
    expect(disc).toContain("z-index: -1;");
    expect(disc).toContain("width: calc(var(--ui-close-disc, 0) * var(--ui-unit, 1) * 1px);");
    expect(disc).toContain("height: calc(var(--ui-close-disc, 0) * var(--ui-unit, 1) * 1px);");
    expect(disc).toContain("border-radius: 50%;");
    expect(disc).toContain("--ui-close-disc-fill: var(--ui-close-disc-colour, transparent);");
    expect(disc).toContain("background-color: var(--ui-close-disc-fill);");
    expect(
      rule(
        ":where(.ui-close-button:focus-visible:not([data-ui-pressed]) > .ui-close-face)::before",
      ),
    ).toContain(
      "--ui-close-disc-fill: var(--ui-close-disc-focus-colour, var(--ui-close-disc-colour, transparent));",
    );
    const forced = css.slice(css.indexOf("@media (forced-colors: active)"));
    expect(forced).toMatch(/\.ui-close-face\)::before \{\s*background-color: ButtonFace;/);
  });
});

describe("icon opacity on keyboard focus", () => {
  afterEach(() => {
    document.head.replaceChildren();
    document.body.replaceChildren();
  });

  it("keeps both the close glyph and other icons opaque", () => {
    for (const name of ["../uiTheme.css", "controls.css", "closeButton.css"]) {
      const style = document.createElement("style");
      style.textContent = readFileSync(join(import.meta.dirname, name), "utf8");
      document.head.append(style);
    }
    const slot = (view: { face: HTMLElement }) =>
      view.face.querySelector<HTMLElement>(':scope > [aria-hidden="true"]')!;
    const icon = createButton(document, {
      appearance: { face: { className: "" } },
      content: { icon: document.createElement("span"), kind: "icon", name: "Pause" },
      getAction: () => null,
      rule,
    });
    const close = createCloseButton(document, { getAction: () => null, name: "Close", rule });
    const root = document.createElement("div");
    root.append(icon.element, close.element);
    document.body.append(root);
    icon.element.focus();
    expect(["", "1"]).toContain(getComputedStyle(slot(icon)).opacity);
    close.element.focus();
    expect(close.element.matches(":focus-visible")).toBe(true);
    expect(["", "1"]).toContain(getComputedStyle(slot(close)).opacity);
  });
});
