// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createActionGroup } from "./actionGroup.ts";
import {
  createHudDisc,
  HUD_DISC_ART_CLASS,
  HUD_DISC_CLASS,
  HUD_DISC_FACE_CLASS,
  HUD_DISC_ICON_CLASS,
  HUD_DISC_PRESSED_STRIP_ATTRIBUTE,
} from "./hudDisc.ts";

const rule = { holdMs: 500, slopPx: 5 };
const sizes = { large: { face: 33, icon: 20 }, small: { face: 24, icon: 16 } };
const value = (element: HTMLElement, name: string) => element.style.getPropertyValue(name);

const css = readFileSync(join(import.meta.dirname, "hudDisc.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

afterEach(() => {
  document.body.replaceChildren();
});

function svg() {
  return document.createElementNS("http://www.w3.org/2000/svg", "svg");
}

describe("createHudDisc", () => {
  it("is one named standard button with the face, art and icon box at whole units", () => {
    const activate = vi.fn();
    const icon = svg();
    const art = svg();
    const disc = createHudDisc(document, {
      art,
      bearings: { bottom: 3, left: 1, right: 2, top: 3 },
      className: "game-disc",
      getAction: () => ({ activate }),
      icon,
      name: "Rapid missile",
      rule,
      size: "large",
      sizes,
    });
    const { element, face } = disc;
    expect(element.tagName).toBe("BUTTON");
    expect(element.className).toContain(`game-disc ${HUD_DISC_CLASS}`);
    expect(element.getAttribute("aria-label")).toBe("Rapid missile");
    expect(face.classList.contains(HUD_DISC_FACE_CLASS)).toBe(true);
    expect(face.classList.contains("ui-control-button")).toBe(false);
    expect(face.hasAttribute("data-ui-refusal-label")).toBe(true);
    expect(face.firstElementChild).toBe(art);
    expect(art.classList.contains(HUD_DISC_ART_CLASS)).toBe(true);
    expect(art.getAttribute("aria-hidden")).toBe("true");
    const slot = face.querySelector<HTMLElement>(`.${HUD_DISC_ICON_CLASS}`)!;
    expect(slot.firstElementChild).toBe(icon);
    expect(slot.getAttribute("aria-hidden")).toBe("true");
    expect(value(element, "--ui-hud-disc-face")).toBe("33");
    expect(value(element, "--ui-hud-disc-icon")).toBe("20");
    expect(value(element, "--ui-hud-disc-icon-x")).toBe("7");
    expect(value(element, "--ui-hud-disc-icon-y")).toBe("6");
    expect(disc.size()).toEqual(sizes.large);
    document.body.append(element);
    element.click();
    expect(activate).toHaveBeenCalledOnce();
    disc.dispose();
  });

  it("changes size, icon and name without changing the button", () => {
    const disc = createHudDisc(document, {
      getAction: () => null,
      name: "Pause",
      rule,
      size: "large",
      sizes,
    });
    const { element } = disc;
    disc.setSize("small");
    expect(element.dataset.uiHudDiscSize).toBe("small");
    expect(value(element, "--ui-hud-disc-face")).toBe("24");
    expect(value(element, "--ui-hud-disc-icon-x")).toBe("4");
    const icon = svg();
    disc.setIcon(icon, { bottom: 0, left: 2, right: 0, top: 0 });
    expect(value(element, "--ui-hud-disc-icon-x")).toBe("3");
    disc.setName("Menu");
    expect(element.getAttribute("aria-label")).toBe("Menu");
    expect(disc.element).toBe(element);
    expect(() => disc.setName(" ")).toThrow(RangeError);
    expect(element.getAttribute("aria-label")).toBe("Menu");
    expect(() => disc.setSize("huge")).toThrow(RangeError);
    expect(disc.size()).toEqual(sizes.small);
    expect(() => disc.setIcon(icon, { bottom: 0, left: 8, right: 8, top: 0 })).toThrow(RangeError);
    expect(value(element, "--ui-hud-disc-icon-x")).toBe("3");
  });

  it("marks only a disc made with pressedStrip for the pressed strip", () => {
    const options = { getAction: () => null, name: "Pause", rule, size: "large", sizes };
    const strip = createHudDisc(document, { ...options, pressedStrip: true });
    expect(strip.element.getAttribute(HUD_DISC_PRESSED_STRIP_ATTRIBUTE)).toBe("");
    strip.setPressed(true);
    strip.setSize("small");
    strip.setName("Menu");
    expect(strip.element.hasAttribute(HUD_DISC_PRESSED_STRIP_ATTRIBUTE)).toBe(true);
    // Without it, or with false, the disc's markup is what it was before the option.
    const before = createHudDisc(document, options).element.outerHTML;
    expect(before).not.toContain(HUD_DISC_PRESSED_STRIP_ATTRIBUTE);
    expect(createHudDisc(document, { ...options, pressedStrip: false }).element.outerHTML).toBe(
      before,
    );
    expect(() =>
      createHudDisc(document, { ...options, pressedStrip: "yes" as unknown as boolean }),
    ).toThrow(RangeError);
  });

  it("refuses an unknown or invalid size", () => {
    const options = { getAction: () => null, name: "Pause", rule, sizes };
    expect(() => createHudDisc(document, { ...options, size: "toString" })).toThrow(RangeError);
    expect(() =>
      createHudDisc(document, { ...options, size: "odd", sizes: { odd: { face: 1.5, icon: 1 } } }),
    ).toThrow(RangeError);
  });

  it("is an action group's action, its press area the group's", () => {
    const group = createActionGroup(document);
    const discs = ["a", "b"].map((name) =>
      createHudDisc(document, { getAction: () => null, name, rule, size: "large", sizes }),
    );
    group.element.append(...discs.map((disc) => disc.element));
    const arrangement = group.arrange(
      { gap: "small", pressOverlap: "nearest", width: 90 },
      discs.map((disc) => ({
        element: disc.element,
        role: "secondary" as const,
        size: { height: disc.size().face, width: disc.size().face },
      })),
    );
    const [a, b] = arrangement.actions.map((action) => {
      if (action.hidden) {
        throw new Error("hidden");
      }
      return action;
    });
    // HIT_RULE grows a 33 face by 9 a side; toward the neighbour the cut is at the centres.
    expect(a!.press.width).toBe(51);
    expect(b!.face.x).toBe(57);
    expect(b!.press.x).toBe(48);
    expect(value(discs[0]!.element, "--ui-action-outset-right")).toBe("9");
    expect(value(discs[1]!.element, "--ui-action-outset-left")).toBe("9");
  });
});

const RING_INSET = "calc(var(--ui-hud-disc-ring-inset, 0) * var(--ui-unit, 1) * 1px)";
const BAND = "var(--ui-hud-disc-layer-band)";
const SHADOWS = [
  "box-shadow:",
  `0 0 0 calc(${BAND} - var(--ui-hud-disc-rim, 0) * var(--ui-unit, 1) * 1px)`,
  "var(--ui-hud-disc-layer-fill),",
  `0 0 0 ${BAND} var(--ui-hud-disc-layer-rim);`,
].join(" ");

// The pressed strip's keyframes, and the rules that only a disc made with pressedStrip matches.
const KEYFRAMES = /@keyframes ui-hud-disc-pressed-strip\s*\{(?:[^{}]*\{[^}]*\})*\s*\}/;
const STRIP = "[data-ui-hud-disc-pressed-strip]";
const rules = (source: string) =>
  [...source.matchAll(/(?<=^|[{}])([^{}@]*)\{([^{}]*)\}/g)].map((match) => ({
    body: match[2]!,
    selector: match[1]!.replace(/\s+/g, " ").trim(),
  }));
const properties = (body: string) => [...body.matchAll(/([a-z-]+)\s*:/g)].map((match) => match[1]);

describe("hudDisc.css", () => {
  it("matches only through zero-specificity selectors", () => {
    const selectors = [...css.replace(KEYFRAMES, "").matchAll(/(^|\n)\s*([^@{}\s][^{}]*)\{/g)].map(
      (match) => match[2]!.trim(),
    );
    expect(selectors.length).toBeGreaterThan(5);
    for (const selector of selectors) {
      expect(selector, selector).toMatch(/^:where\(/);
    }
  });

  it("changes only fills and images by state, with no rings, colour literals or fixed lengths", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|hsl)a?\(/i);
    expect(css).not.toMatch(/\boutline\s*:/);
    // The one shadow list is the fill layer's own fill and rim, spread over the band inside the
    // edge.
    expect(
      css.match(/\bbox-shadow\s*:[^;]*;/g)?.map((shadow) => shadow.replace(/\s+/g, " ")),
    ).toEqual([SHADOWS]);
    expect(css.replace(/\* -?1px\b/g, "")).not.toMatch(/\d(px|rem|em)\b/);
    // The pressed strip's own rules are checked below.
    for (const state of rules(css.replace(KEYFRAMES, "")).filter(
      ({ selector }) =>
        /:focus-visible|\[data-ui-pressed\]|:disabled/.test(selector) && !selector.includes(STRIP),
    )) {
      for (const property of properties(state.body)) {
        expect([
          "--ui-hud-disc-layer-fill",
          "--ui-hud-disc-layer-rim",
          "background-color",
          "background-image",
          "border-color",
          "color",
        ]).toContain(property);
      }
    }
    expect(css).toContain("@media (forced-colors: active)");
  });

  // Only an enabled pressed disc made with pressedStrip matches the strip, which changes only the
  // face's image, its position and size, and the animation; reduced motion and forced colours stop
  // the animation, so the last frame shows at once or the system fill shows as before.
  it("plays the pressed strip once, then holds its last frame, only on a pressedStrip disc", () => {
    const pressed = [
      `:where( button.ui-hud-disc${STRIP}[data-ui-pressed]:not( :disabled, [aria-disabled="true"] )`,
      "> .ui-hud-disc-face )",
    ].join(" ");
    const strip = rules(css.replace(KEYFRAMES, "")).filter(({ selector }) =>
      selector.includes(STRIP),
    );
    expect(strip.map(({ selector }) => selector)).toEqual([
      pressed,
      `:where(button.ui-hud-disc${STRIP} > .ui-hud-disc-face)`,
      `:where(button.ui-hud-disc${STRIP} > .ui-hud-disc-face)`,
    ]);
    const [play, reduced, forced] = strip.map(({ body }) => body.replace(/\s+/g, " ").trim());
    expect(play).toBe(
      [
        "background-image: var( --ui-hud-disc-pressed-strip,",
        "var(--ui-hud-disc-pressed-image, var(--ui-hud-disc-image, none)) );",
        "background-position: 100% center;",
        "background-size: calc(var(--ui-hud-disc-pressed-frames, 1) * 100%) 100%;",
        "animation: ui-hud-disc-pressed-strip var(--ui-hud-disc-pressed-duration, 0s)",
        "steps(var(--ui-hud-disc-pressed-frames, 1), jump-none);",
      ].join(" "),
    );
    expect(reduced).toBe("animation: none;");
    expect(forced).toBe("animation: none;");
    const reducedAt = css.indexOf("@media (prefers-reduced-motion: reduce)");
    const forcedAt = css.indexOf("@media (forced-colors: active)");
    // Each stop follows the rule it overrides at the same zero specificity.
    expect(reducedAt).toBeGreaterThan(css.indexOf("steps(var(--ui-hud-disc-pressed-frames"));
    expect(css.slice(reducedAt, forcedAt).split(STRIP)).toHaveLength(2);
    expect(css.slice(forcedAt).split(STRIP)).toHaveLength(2);
    // From the first frame to the last, which the rule's own position then holds.
    expect(css.match(KEYFRAMES)![0].replace(/\s+/g, " ")).toBe(
      [
        "@keyframes ui-hud-disc-pressed-strip {",
        "from { background-position-x: 0%; }",
        "to { background-position-x: 100%; } }",
      ].join(" "),
    );
  });

  it("draws the game's fill, ring, rim and ink per state, which forced colours set aside", () => {
    for (const state of ["", "selected-", "focus-", "pressed-", "disabled-"]) {
      expect(css).toContain(`var(--ui-hud-disc-${state}fill, transparent)`);
      expect(css).toContain(`var(--ui-hud-disc-${state}ink, currentColor)`);
      expect(css).toMatch(new RegExp(`var\\(\\s*--ui-hud-disc-${state}ring-colour`));
      expect(css).toMatch(new RegExp(`var\\(\\s*--ui-hud-disc-${state}rim-colour`));
    }
    // The ring is one width in every state, part of the fill layer under the art and icon.
    expect(css.match(/--ui-hud-disc-ring,/g)).toHaveLength(1);
    expect(css).toContain("background-color: var(--ui-hud-disc-layer-fill);");
    for (const state of ["selected-", "focus-", "pressed-", "disabled-"]) {
      expect(css).toContain(
        `--ui-hud-disc-layer-fill: var(--ui-hud-disc-${state}fill, transparent);`,
      );
      // A state's rim colour left unset keeps the idle one.
      expect(css.replace(/\s+/g, " ")).toContain(
        `--ui-hud-disc-layer-rim: var( --ui-hud-disc-${state}rim-colour, var(--ui-hud-disc-rim-colour, transparent) );`,
      );
    }
    const forced = css.slice(css.indexOf("@media (forced-colors: active)"));
    expect(forced).toMatch(/\.ui-hud-disc-face\)::before\s*\{\s*display: none;/);
    expect(forced).toMatch(/\.ui-hud-disc-icon\)\s*\{\s*color: currentColor;/);
  });

  // The ring sits its inset inside the edge in every state, 0 by default, and the fill covers the
  // band between: only the fill layer's box moves, never the disc's.
  it("insets the ring by one token, in every state, with the fill under the band", () => {
    const layers = [...css.matchAll(/::before\s*\{([^}]*)\}/g)].map((match) => match[1]!);
    const [base, ...states] = layers;
    expect(base).toContain(`inset: ${RING_INSET};`);
    expect(base!.replace(/\s+/g, " ")).toContain(SHADOWS);
    for (const state of states) {
      expect(state).not.toMatch(/\b(inset|box-shadow|border-width|border)\s*:/);
      expect(state).not.toMatch(/--ui-hud-disc-layer-band\s*:/);
    }
    expect(css.match(/--ui-hud-disc-ring-inset\b/g)).toHaveLength(2);
  });

  // The rim takes the band's outer rim width from the disc's edge, the rim inset inside the edge;
  // the fill takes the rest of the band. With no rim tokens, the band is the ring inset and all
  // fill, as before.
  it("draws the rim at the disc's edge, one width and inset in every state", () => {
    const [base] = [...css.matchAll(/::before\s*\{([^}]*)\}/g)].map((match) => match[1]!);
    const band = [
      "--ui-hud-disc-layer-band: calc(",
      "(var(--ui-hud-disc-ring-inset, 0) - var(--ui-hud-disc-rim-inset, 0))",
      "* var(--ui-unit, 1) * 1px );",
    ].join(" ");
    expect(base!.replace(/\s+/g, " ")).toContain(band);
    expect(css.match(/--ui-hud-disc-rim,/g)).toHaveLength(1);
    expect(css.match(/--ui-hud-disc-rim-inset\b/g)).toHaveLength(1);
  });
});
