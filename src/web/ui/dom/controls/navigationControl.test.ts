// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { HUD_DISC_PRESSED_STRIP_ATTRIBUTE } from "./hudDisc.ts";
import {
  createNavigationButton,
  createNavigationDisc,
  NAVIGATION_GLYPHS_CLASS,
  NAVIGATION_MODE_ATTRIBUTE,
  type NavigationLooks,
} from "./navigationControl.ts";

const css = readFileSync(join(import.meta.dirname, "navigationControl.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

const rule = { holdMs: 500, slopPx: 5 };

afterEach(() => {
  document.body.replaceChildren();
});

function looks(): NavigationLooks {
  const glyph = (mode: string) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("data-mode", mode);
    return svg;
  };
  return {
    exit: { glyph: glyph("exit"), name: "Exit" },
    menu: { faces: { rest: "/ui/menu.png" }, glyph: glyph("menu"), name: "Menu" },
    pause: {
      faces: {
        pressedStrip: { durationMs: 180, frames: 3, url: "blob:pause" },
        rest: "/ui/pause.png",
      },
      glyph: glyph("pause"),
      name: "Pause",
    },
  };
}

const shownGlyphs = (element: HTMLElement) =>
  [...element.querySelectorAll<SVGElement>("svg")]
    .filter((svg) => !svg.hasAttribute("hidden"))
    .map((svg) => svg.getAttribute("data-mode"));

describe("createNavigationDisc", () => {
  it("shows each mode's name, glyph and faces, keeping every glyph element", () => {
    const disc = createNavigationDisc(document, {
      getAction: () => ({ activate: vi.fn() }),
      looks: looks(),
      mode: "menu",
      reducedMotion: () => true,
      rule,
      size: "large",
      sizes: { large: { face: 35, icon: 20 } },
    });
    const { element } = disc;
    const glyphs = [...element.querySelectorAll("svg")];
    expect(element.getAttribute("aria-label")).toBe("Menu");
    expect(element.getAttribute(NAVIGATION_MODE_ATTRIBUTE)).toBe("menu");
    expect(shownGlyphs(element)).toEqual(["menu"]);
    expect(element.style.getPropertyValue("--ui-hud-disc-image")).toBe('url("/ui/menu.png")');
    expect(element.hasAttribute(HUD_DISC_PRESSED_STRIP_ATTRIBUTE)).toBe(false);
    disc.setMode("pause");
    expect(disc.mode()).toBe("pause");
    expect(element.getAttribute("aria-label")).toBe("Pause");
    expect(shownGlyphs(element)).toEqual(["pause"]);
    expect(element.hasAttribute(HUD_DISC_PRESSED_STRIP_ATTRIBUTE)).toBe(true);
    expect(element.style.getPropertyValue("--ui-hud-disc-pressed-duration")).toBe("0ms");
    expect([...element.querySelectorAll("svg")]).toEqual(glyphs);
    disc.setMode("exit");
    expect(element.style.getPropertyValue("--ui-hud-disc-image")).toBe("");
    disc.dispose();
  });

  it("refuses a mode without a look", () => {
    const { exit, pause } = looks();
    const disc = createNavigationDisc(document, {
      getAction: () => null,
      looks: { exit: exit!, pause: pause! },
      mode: "pause",
      reducedMotion: () => false,
      rule,
      size: "large",
      sizes: { large: { face: 35, icon: 20 } },
    });
    expect(() => disc.setMode("menu")).toThrow(RangeError);
    disc.dispose();
  });
});

describe("createNavigationButton", () => {
  it("is a square icon button whose mode swaps its name and glyph in place", () => {
    const activate = vi.fn();
    const button = createNavigationButton(document, {
      appearance: { className: "game-top-button", layout: "caller", role: "navigation" },
      getAction: () => ({ activate }),
      looks: looks(),
      mode: "pause",
      rule,
    });
    document.body.append(button.element);
    expect(button.element.className).toContain("game-top-button");
    expect(button.element.getAttribute("aria-label")).toBe("Pause");
    expect(shownGlyphs(button.element)).toEqual(["pause"]);
    button.setMode("menu");
    expect(button.element.getAttribute("aria-label")).toBe("Menu");
    expect(button.element.getAttribute(NAVIGATION_MODE_ATTRIBUTE)).toBe("menu");
    expect(shownGlyphs(button.element)).toEqual(["menu"]);
    button.element.click();
    expect(activate).toHaveBeenCalledOnce();
    button.dispose();
  });
});

describe("navigationControl.css", () => {
  const rules = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].map((match) => ({
    body: match[2]!.replace(/\s+/g, " ").trim(),
    selector: match[1]!.replace(/\s+/g, " ").trim(),
  }));

  it("matches only through zero-specificity selectors", () => {
    expect(rules.length).toBeGreaterThan(0);
    for (const { selector } of rules) {
      expect(selector).toMatch(/^:where\(/);
    }
  });

  // The user agent's [hidden] rule matches HTML elements only, so an SVG glyph needs the Kit's,
  // after the sizing rule's display so it also wins for a hidden HTML glyph.
  it("sizes every glyph to the glyph box and hides the other modes' glyphs, SVG included", () => {
    expect(rules).toEqual([
      {
        body: "display: block; width: 100%; height: 100%;",
        selector: `:where(.${NAVIGATION_GLYPHS_CLASS}, .${NAVIGATION_GLYPHS_CLASS} > *)`,
      },
      { body: "display: none;", selector: `:where(.${NAVIGATION_GLYPHS_CLASS} > [hidden])` },
    ]);
  });
});
