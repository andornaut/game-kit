// @vitest-environment happy-dom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  BUTTON_RESET_CLASS,
  colourProperty,
  FOCUS_FILL_ATTRIBUTE,
  FOCUS_RING_WIDTH,
  focusRingDepth,
  focusRingProperty,
  focusRingShadow,
  GAME_TEXT_ROLE_CLASS,
  TEXT_ROLES,
  textRoleClass,
  UI_COLOUR_ROLES,
} from "../../../ui/uiTheme.ts";
import {
  setFocusFill,
  setFocusRing,
  setGameTextRoles,
  setTextRole,
  setTextRoles,
  setUiColours,
  UI_THEME_ATTRIBUTE,
} from "./uiTheme.ts";

const css = readFileSync(join(import.meta.dirname, "uiTheme.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

describe("setUiColours", () => {
  it("writes the slots, marks the theme root and reports changes", () => {
    const root = document.createElement("div");
    expect(setUiColours({ buttonFace: 0x9690b4 }, root)).toBe(true);
    expect(root.hasAttribute(UI_THEME_ATTRIBUTE)).toBe(true);
    expect(root.style.getPropertyValue("--ui-colour-button-face")).toBe("#9690b4");
    expect(setUiColours({ buttonFace: "#9690B4" }, root)).toBe(false);
    expect(setUiColours({}, root)).toBe(false);
  });

  it("writes nothing on an invalid slot", () => {
    const root = document.createElement("div");
    expect(() => setUiColours({ accent: 1, buttonFace: "blue" }, root)).toThrow(RangeError);
    expect(root.getAttribute("style")).toBeNull();
    expect(root.hasAttribute(UI_THEME_ATTRIBUTE)).toBe(false);
  });
});

describe("setTextRoles", () => {
  it("writes each role's lengths unitless", () => {
    const root = document.createElement("div");
    expect(setTextRoles({ body: { lineHeight: 20, size: 16, weight: 400 } }, root)).toBe(true);
    expect(root.style.getPropertyValue("--ui-text-body-size")).toBe("16");
    expect(root.style.getPropertyValue("--ui-text-body-line-height")).toBe("20");
    expect(root.style.getPropertyValue("--ui-text-body-weight")).toBe("400");
  });
});

describe("game text roles", () => {
  it("writes a game role's lengths beside the kit's and refuses a kit role's name", () => {
    const root = document.createElement("div");
    const style = { lineHeight: 18, size: 14, weight: 700 };
    expect(setGameTextRoles({ dialogueName: style }, root)).toBe(true);
    expect(root.style.getPropertyValue("--ui-text-dialogue-name-size")).toBe("14");
    expect(setGameTextRoles({ dialogueName: style }, root)).toBe(false);
    expect(() => setGameTextRoles({ body: style }, root)).toThrow(RangeError);
  });

  it("gives an element one role, a kit class or a game role's references", () => {
    const element = document.createElement("p");
    element.className = "dialogue-line";
    setTextRole("dialogueLine", element);
    expect(element.className).toBe(`dialogue-line ${GAME_TEXT_ROLE_CLASS}`);
    expect(element.style.getPropertyValue("--ui-text-size")).toBe(
      "var(--ui-text-dialogue-line-size)",
    );
    setTextRole("heading", element);
    expect(element.className).toBe("dialogue-line ui-text-heading");
    expect(element.style.getPropertyValue("--ui-text-size")).toBe("");
    expect(() => setTextRole("Heading", element)).toThrow(RangeError);
    expect(element.className).toBe("dialogue-line ui-text-heading");
  });
});

describe("uiTheme.css", () => {
  it("reads every text and button colour slot and text role", () => {
    // Surface slots are read by the components that draw surfaces.
    const surfaces = new Set(["accent", "cardFace", "frame"]);
    for (const role of UI_COLOUR_ROLES.filter((name) => !surfaces.has(name))) {
      expect(css, role).toContain(`var(${colourProperty(role)}`);
    }
    for (const role of TEXT_ROLES) {
      expect(css).toContain(`.${textRoleClass(role)}`);
      for (const field of ["size", "line-height", "weight"]) {
        expect(css).toContain(`var(--ui-text-${role}-${field})`);
      }
    }
    expect(css).toContain(`.${BUTTON_RESET_CLASS}`);
    expect(css).toContain(`.${GAME_TEXT_ROLE_CLASS}`);
    for (const field of ["size", "line-height", "weight"]) {
      expect(css).toContain(`var(--ui-text-${field})`);
    }
  });

  it("matches only through zero-specificity selectors", () => {
    const selectors = [...css.matchAll(/(^|\n)\s*([^@{}\s][^{}]*)\{/g)].map((match) =>
      match[2]!.trim(),
    );
    expect(selectors.length).toBeGreaterThan(5);
    for (const selector of selectors) {
      expect(selector, selector).toMatch(/^:where\(/);
    }
  });

  it("uses only slot and system colours, gated on the theme root", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|hsl)a?\(/i);
    expect(css).not.toMatch(/\b(outline|box-shadow)\s*:/);
    for (const block of css.matchAll(/:where\(([^{]*)\)\s*\{[^}]*background-color/g)) {
      expect(block[1]).toContain(`[${UI_THEME_ATTRIBUTE}]`);
    }
    expect(css).toContain("@media (forced-colors: active)");
    for (const system of ["ButtonFace", "ButtonText", "Highlight", "HighlightText", "GrayText"]) {
      expect(css).toContain(system);
    }
  });

  it("feeds the focus slots to the one focus fill and never dips a disabled face", () => {
    expect(css).toContain("--ui-button-focus-fill: var(--ui-colour-button-focus-face, Highlight)");
    expect(css).not.toContain(":focus");
    const disabled = /:disabled[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(disabled).toContain("translate: none");
  });

  it("sets the focus ring's first band on the theme root", () => {
    const root = /:where\(\[data-ui-theme\]\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    const slots = `var(${colourProperty("focusRing")}, var(${colourProperty("textPrimary")}, Highlight))`;
    expect(root).toContain(`${focusRingProperty("colour", 1)}: ${slots};`);
    expect(root).toContain(`${focusRingProperty("width", 1)}: ${FOCUS_RING_WIDTH};`);
  });
});

describe("setFocusRing and setFocusFill", () => {
  it("writes every band, the rest at width 0, and reports changes", () => {
    const root = document.createElement("div");
    const bands = [
      { colour: 0x101010, width: 1 },
      { colour: "#ead4aa", width: 2 },
      { colour: 0x101010, width: 1 },
    ];
    expect(setFocusRing(bands, root)).toBe(true);
    expect(root.style.getPropertyValue("--ui-focus-ring-2-colour")).toBe("#ead4aa");
    expect(root.style.getPropertyValue("--ui-focus-ring-3-width")).toBe("1");
    expect(setFocusRing(bands, root)).toBe(false);
    expect(setFocusRing([{ colour: "#ffffff", width: 3 }], root)).toBe(true);
    expect(root.style.getPropertyValue("--ui-focus-ring-2-width")).toBe("0");
    expect(root.style.getPropertyValue("--ui-focus-ring-3-colour")).toBe("transparent");
    expect(() => setFocusRing([], root)).toThrow(RangeError);
    expect(() => setFocusRing([{ colour: "#ffffff", width: 0 }], root)).toThrow(RangeError);
    expect(root.style.getPropertyValue("--ui-focus-ring-1-width")).toBe("3");
  });

  it("turns the focus fill attribute on and off", () => {
    const root = document.createElement("div");
    expect(setFocusFill(true, root)).toBe(true);
    expect(root.hasAttribute(FOCUS_FILL_ATTRIBUTE)).toBe(true);
    expect(setFocusFill(true, root)).toBe(false);
    expect(setFocusFill(false, root)).toBe(true);
    expect(root.hasAttribute(FOCUS_FILL_ATTRIBUTE)).toBe(false);
  });
});

// Every kit stylesheet under web: an outline or ring means keyboard focus and nothing else. The
// ring is the shared band shadow on a focused host's ::after, starting outside the host's edge,
// and forced colours draw its whole depth as a Highlight outline. No pressed, active, held or
// selected rule draws an outline or ring, and the opt-in focus fill never shows over a press.
describe("kit focus rings", () => {
  const web = join(import.meta.dirname, "../..");
  const sheets = (readdirSync(web, { recursive: true }) as string[])
    .filter((path) => path.endsWith(".css"))
    .map((path) => ({
      css: readFileSync(join(web, path), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\s+/g, " ")
        .replace(/\(\s+/g, "(")
        .replace(/\s+\)/g, ")"),
      path,
    }));
  const rules = sheets.flatMap(({ css: text, path }) => {
    const forcedAt = text.indexOf("@media (forced-colors: active)");
    return [...text.matchAll(/([^{}]*)\{([^{}]*)\}/g)].map((match) => ({
      body: match[2] ?? "",
      forced: forcedAt >= 0 && match.index > forcedAt,
      path,
      selector: (match[1] ?? "").trim(),
    }));
  });
  const where = ({ path, selector }: { path: string; selector: string }) => `${path} ${selector}`;

  it("draws the ring only on a keyboard-focused host's ::after, outside its edge", () => {
    const rings = rules.filter(({ body }) => body.includes("--ui-focus-ring-1-width"));
    const shadows = rings.filter(({ body }) => body.includes("box-shadow: 0 0 0"));
    expect(new Set(shadows.map(({ path }) => path)).size).toBeGreaterThanOrEqual(3);
    for (const rule of shadows) {
      for (const part of rule.selector.split(/,\s*(?![^()]*\))/)) {
        expect(part, where(rule)).toMatch(/:focus-visible\)?(::after| > [^,]*::after)$/);
      }
      const colour = /var\(--ui-focus-ring-1-colour, (.*?)\), 0 0 0/.exec(rule.body)?.[1];
      // Highlight, or on the crash screen its own text colour after the theme's.
      expect([
        "Highlight",
        "var(--ui-colour-focus-ring, var(--ui-colour-text-primary, var(--crash-text)))",
      ]).toContain(colour);
      expect(rule.body, where(rule)).toContain(`box-shadow: ${focusRingShadow(colour!)};`);
      expect(rule.body, where(rule)).toContain("inset: calc(-1 * var(--ui-focus-ring-edge, 0px));");
      expect(rule.body, where(rule)).toMatch(/border-radius: (inherit|50%);/);
      expect(rule.body, where(rule)).toContain("pointer-events: none;");
    }
    // Forced colours: the whole depth as a Highlight outline on the same hosts.
    for (const { path } of shadows) {
      expect(
        rules.some(
          (rule) =>
            rule.path === path &&
            rule.forced &&
            rule.body.includes(`outline: ${focusRingDepth()} solid Highlight;`),
        ),
        path,
      ).toBe(true);
    }
    // Outlines elsewhere: the modal card's inset ring and forced colours' ring.
    for (const rule of rules.filter(({ body }) => /(^|;)\s*outline:(?!\s*none)/.test(body))) {
      expect(rule.selector, where(rule)).toMatch(/:focus-visible/);
      expect(rule.body, where(rule)).toContain("var(--ui-focus-ring-3-width, 0)");
    }
  });

  it("never outlines or rings a pressed, active, held or selected state", () => {
    const states = rules.filter(({ selector }) =>
      /data-ui-pressed|data-ui-selected|data-ui-held|:active|aria-pressed|aria-checked|data-ui-current/.test(
        selector,
      ),
    );
    expect(states.length).toBeGreaterThan(5);
    for (const rule of states) {
      expect(rule.body, where(rule)).not.toMatch(/(^|;)\s*outline:(?!\s*none)/);
      expect(rule.body, where(rule)).not.toMatch(/box-shadow:(?!\s*none)[^;]*\b0 0 0\b/);
      expect(rule.body, where(rule)).not.toMatch(
        /--ui-focus-ring|border(-[a-z]+)?-colou?r:\s*var\(--ui-hud/,
      );
    }
  });

  it("fills a focused face only under the focus fill attribute, never over a press", () => {
    const fills = rules.filter(
      ({ body, forced, selector }) =>
        !forced && /:focus-visible/.test(selector) && /(^|;)\s*background-color:/.test(body),
    );
    expect(fills.length).toBeGreaterThan(3);
    for (const rule of fills) {
      for (const part of rule.selector.split(/,\s*(?![^()]*\))/)) {
        expect(part, where(rule)).toContain(`[${FOCUS_FILL_ATTRIBUTE}]`);
        expect(part, where(rule)).toMatch(/:not\([^)]*(data-ui-pressed|:active)/);
      }
    }
    // Forced colours show focus only as the ring.
    for (const rule of rules.filter(({ forced }) => forced)) {
      if (/:focus-visible/.test(rule.selector)) {
        expect(rule.selector, where(rule)).toMatch(/::after/);
      }
    }
  });
});
