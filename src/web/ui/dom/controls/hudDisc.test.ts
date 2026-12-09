// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { hudDiscHitOutline } from "../../../../ui/actions/hudDisc.ts";
import { focusRingDepth, focusRingShadow } from "../../../../ui/uiTheme.ts";
import { createActionGroup } from "./actionGroup.ts";
import { createButton } from "./button.ts";
import {
  bindHudDiscHeld,
  createHudDisc,
  cutPressedStrip,
  HUD_DISC_ART_CLASS,
  HUD_DISC_CLASS,
  HUD_DISC_FACE_CLASS,
  HUD_DISC_HELD_ATTRIBUTE,
  HUD_DISC_ICON_CLASS,
  HUD_DISC_PRESSED_STRIP_ATTRIBUTE,
  setHudDiscFaces,
  setHudDiscHitArea,
} from "./hudDisc.ts";

const rule = { holdMs: 500, slopPx: 5 };
const sizes = { large: { face: 33, icon: 20 }, small: { face: 24, icon: 16 } };
const value = (element: HTMLElement, name: string) => element.style.getPropertyValue(name);

const css = readFileSync(join(import.meta.dirname, "hudDisc.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

// Whitespace collapsed and trimmed inside parentheses, as the ring helpers write it.
const flat = (text: string) =>
  text.replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");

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
// The face's fill layer rules, not the button's press area.
const FACE_LAYER = /\.ui-hud-disc-face\)::before\s*\{([^}]*)\}/g;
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

  it("changes only fills and images by state, rings only focus, with no colour literals or fixed lengths", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|hsl)a?\(/i);
    // The one outline is forced colours' focus ring.
    expect(css.match(/\boutline\s*:[^;]*;/g)?.map(flat)).toEqual([
      "outline: none;",
      `outline: ${focusRingDepth()} solid Highlight;`,
    ]);
    // The shadow lists are the fill layer's own fill and rim, spread over the band inside the
    // edge, and the focus ring's bands on the button's ::after, outside the edge and, under the
    // inset attribute, inside it.
    expect(css.match(/\bbox-shadow\s*:[^;]*;/g)?.map(flat)).toEqual([
      flat(SHADOWS),
      `box-shadow: ${focusRingShadow("Highlight")};`,
      "box-shadow: none;",
      `box-shadow: ${focusRingShadow("Highlight").replaceAll("0 0 0 calc", "inset 0 0 0 calc")};`,
      "box-shadow: none;",
    ]);
    expect(css).toMatch(
      /:where\(button\.ui-hud-disc:focus-visible\)::after \{[^}]*border-radius: 50%;/,
    );
    // Unit conversions, the edge's default and the inset ring's floor are the only lengths.
    expect(
      css
        .replace(/\*\s+-?1px\b/g, "")
        .replaceAll("var(--ui-focus-ring-edge, 0px)", "")
        .replaceAll("max(0px, ", ""),
    ).not.toMatch(/\d(px|rem|em)\b/);
    // The pressed strip's own rules are checked below.
    for (const state of rules(css.replace(KEYFRAMES, "")).filter(
      ({ selector }) =>
        /:focus-visible|\[data-ui-pressed\]|:disabled/.test(selector) &&
        !selector.includes(STRIP) &&
        // The focus ring's rules are checked above.
        !/^:where\((\[data-ui-focus-ring-inset\] )?button\.ui-hud-disc:focus-visible\)(::after)?$/.test(
          selector.trim(),
        ),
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
    for (const state of ["", "selected-", "pressed-", "disabled-"]) {
      expect(css).toContain(`var(--ui-hud-disc-${state}fill, transparent)`);
      expect(css).toContain(`var(--ui-hud-disc-${state}ink, currentColor)`);
    }
    // A focus fill or ink left unset keeps the idle one: focus shows as the focus ring.
    expect(css).toContain("var(--ui-hud-disc-focus-fill, var(--ui-hud-disc-fill, transparent))");
    expect(css).toContain("var(--ui-hud-disc-focus-ink, var(--ui-hud-disc-ink, currentColor))");
    // Only focus and disabled recolour the ring and rim: a press or selection is never a ring.
    for (const state of ["", "focus-", "disabled-"]) {
      expect(css).toMatch(new RegExp(`var\\(\\s*--ui-hud-disc-${state}ring-colour`));
      expect(css).toMatch(new RegExp(`var\\(\\s*--ui-hud-disc-${state}rim-colour`));
    }
    expect(css).not.toMatch(/--ui-hud-disc-(selected|pressed)-(ring|rim)-colour/);
    for (const state of ["selected", "pressed"]) {
      const rule = new RegExp(
        `\\[data-ui-${state}\\] > \\.ui-hud-disc-face\\)::before\\s*\\{([^}]*)\\}`,
      );
      expect(rule.exec(css)?.[1]?.trim()).toBe(
        `--ui-hud-disc-layer-fill: var(--ui-hud-disc-${state}-fill, transparent);`,
      );
    }
    // The ring is one width in every state, part of the fill layer under the art and icon.
    expect(css.match(/--ui-hud-disc-ring,/g)).toHaveLength(1);
    expect(css).toContain("background-color: var(--ui-hud-disc-layer-fill);");
    for (const state of ["selected-", "pressed-", "disabled-"]) {
      expect(css).toContain(
        `--ui-hud-disc-layer-fill: var(--ui-hud-disc-${state}fill, transparent);`,
      );
    }
    // Focus comes first, so selection, press and disabled show over it.
    const order = ["focus-visible", "data-ui-selected", "data-ui-pressed", ":disabled"].map(
      (state) =>
        css.search(
          new RegExp(`button\\.ui-hud-disc[^{]*${state}[^{]*> \\.ui-hud-disc-face\\)::before`),
        ),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((at) => at > 0)).toBe(true);
    // A disc's face can fade without fading the focus ring, which its button holds.
    expect(css).toContain("opacity: var(--ui-hud-disc-opacity, 1);");
    for (const state of ["focus-", "disabled-"]) {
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
    const layers = [...css.matchAll(FACE_LAYER)].map((match) => match[1]!);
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
    const [base] = [...css.matchAll(FACE_LAYER)].map((match) => match[1]!);
    const band = [
      "--ui-hud-disc-layer-band: calc(",
      "(var(--ui-hud-disc-ring-inset, 0) - var(--ui-hud-disc-rim-inset, 0))",
      "* var(--ui-unit, 1) * 1px );",
    ].join(" ");
    expect(base!.replace(/\s+/g, " ")).toContain(band);
    expect(css.match(/--ui-hud-disc-rim,/g)).toHaveLength(1);
    expect(css.match(/--ui-hud-disc-rim-inset\b/g)).toHaveLength(1);
  });

  // A held disc's button and press area take no browser pan or zoom, after the disc's
  // manipulation default, so the browser never cancels a touch that holds it.
  it("takes pans and zooms off a held disc's button and press area", () => {
    const held = rules(css).filter(({ selector }) => selector.includes("[data-ui-hud-disc-held]"));
    expect(held.map(({ selector }) => selector)).toEqual([
      ":where(button.ui-hud-disc[data-ui-hud-disc-held]), " +
        ":where(button.ui-hud-disc[data-ui-hud-disc-held])::before",
    ]);
    expect(held[0]!.body.replace(/\s+/g, " ").trim()).toBe("touch-action: none;");
    expect(css.indexOf("[data-ui-hud-disc-held]")).toBeGreaterThan(
      css.indexOf("touch-action: manipulation;"),
    );
  });

  // Only a disc outside an action group takes the hit area, on its button's ::before: an empty,
  // unpainted box each side's extension past the face, in base px at --ui-unit, 0 by default,
  // clipped only by setHudDiscHitArea's outline.
  it("extends a disc's press area past its face by the hit area, outside an action group", () => {
    const hit = rules(css).filter(({ selector }) =>
      /^:where\(\.ui-hud-disc\b[^>]*\)::before$/.test(selector),
    );
    expect(hit.map(({ selector }) => selector)).toEqual([
      ":where(.ui-hud-disc:not(.ui-action))::before",
    ]);
    const body = hit[0]!.body.replace(/\s+/g, " ").trim();
    expect(properties(body)).toEqual([
      "content",
      "position",
      "top",
      "right",
      "bottom",
      "left",
      "clip-path",
    ]);
    expect(body).toContain("clip-path: var(--ui-hud-disc-hit-outline, none);");
    expect(body).toContain('content: "";');
    expect(body).toContain("position: absolute;");
    for (const side of ["top", "right", "bottom", "left"]) {
      expect(body).toContain(
        `${side}: calc(var(--ui-hud-disc-hit-${side}, 0) * var(--ui-unit, 1) * -1px);`,
      );
      expect(css.match(new RegExp(`--ui-hud-disc-hit-${side}\\b`, "g"))).toHaveLength(1);
    }
  });
});

const disc = (extra: { pressedStrip?: boolean } = {}) => {
  const view = createHudDisc(document, {
    getAction: () => ({ activate: vi.fn() }),
    name: "Pause",
    rule,
    size: "large",
    sizes,
    ...extra,
  });
  document.body.append(view.element);
  return view;
};

// The theme, the shared control rules and the disc's rules in the kit's import order. happy-dom
// matches no state selector inside :where(), so the disc's state fills are checked in Chromium
// (tests/e2e/keyboard-focus-style.ts).
describe("a HUD disc in a theme root", () => {
  afterEach(() => {
    document.head.replaceChildren();
  });

  it("takes no focus fill on the face and keeps its icon opaque where an icon button's dims", () => {
    for (const name of ["../uiTheme.css", "controls.css", "hudDisc.css"]) {
      const style = document.createElement("style");
      style.textContent = readFileSync(join(import.meta.dirname, name), "utf8");
      document.head.append(style);
    }
    const root = document.createElement("div");
    root.setAttribute("data-ui-theme", "");
    root.setAttribute("data-ui-focus-fill", "");
    root.style.setProperty("--ui-button-focus-fill", "rgb(1, 2, 3)");
    document.body.append(root);
    const button = createButton(document, {
      appearance: { face: {} },
      content: { icon: document.createElement("span"), kind: "icon", name: "Map" },
      getAction: () => null,
      rule,
    });
    const view = disc();
    root.append(button.element, view.element);
    const icon = (face: HTMLElement) =>
      getComputedStyle(face.querySelector<HTMLElement>(':scope > [aria-hidden="true"]')!).opacity;
    button.element.focus();
    expect(getComputedStyle(button.face).backgroundColor).toBe("rgb(1, 2, 3)");
    expect(icon(button.face)).toBe("0.65");
    view.element.focus();
    expect(view.element.matches(":focus-visible")).toBe(true);
    expect(getComputedStyle(view.face).backgroundColor).not.toBe("rgb(1, 2, 3)");
    expect(["", "1"]).toContain(icon(view.face));
  });
});

describe("setHudDiscHitArea", () => {
  const HIT = ["top", "right", "bottom", "left"].map((side) => `--ui-hud-disc-hit-${side}`);
  const OUTLINE = "--ui-hud-disc-hit-outline";
  const hit = (view: { element: HTMLElement }) => HIT.map((name) => value(view.element, name));
  // The outline's corners, in base px from the press area's top-left corner.
  const corners = (view: { element: HTMLElement }) =>
    [...value(view.element, OUTLINE).matchAll(/calc\(var\(--ui-unit, 1\) \* (-?[\d.]+)px\)/g)].map(
      (match) => Number(match[1]),
    );

  it("writes each side's extension, replaces it and removes it, leaving the rest of the disc alone", () => {
    const jump = disc();
    const before = Array.from(jump.element.style).filter((name) => !HIT.includes(name));
    const { className } = jump.element;
    const clear = setHudDiscHitArea({ bottom: 40.5, left: 2, right: 60, top: 25 }, jump);
    expect(hit(jump)).toEqual(["25", "60", "40.5", "2"]);
    expect(value(jump.element, OUTLINE)).toBe("");
    const clearNext = setHudDiscHitArea({ bottom: 0, left: 0, right: 12, top: 0 }, jump);
    expect(hit(jump)).toEqual(["0", "12", "0", "0"]);
    clearNext();
    expect(hit(jump)).toEqual(["", "", "", ""]);
    clear();
    expect(Array.from(jump.element.style)).toEqual(before);
    expect(jump.element.className).toBe(className);
  });

  it("clips a cut or round area to its outline, from the press area's corner, at --ui-unit", () => {
    const jump = disc();
    const before = Array.from(jump.element.style);
    // The large face is 33: its centre 50.5 from the area's left and 46.5 from its top.
    const area = { awayFrom: { x: -40, y: -40 }, bottom: 10, left: 34, right: 20, top: 30 };
    setHudDiscHitArea(area, jump);
    expect(hit(jump)).toEqual(["30", "20", "10", "34"]);
    const expected = hudDiscHitOutline(sizes.large, area)!.flatMap(({ x, y }) => [
      Number((x + 50.5).toFixed(4)),
      Number((y + 46.5).toFixed(4)),
    ]);
    expect(value(jump.element, OUTLINE)).toMatch(/^polygon\(calc\(var\(--ui-unit, 1\) \* /);
    expect(corners(jump)).toEqual(expected);
    // The rectangle's top-left corner is cut off: five corners.
    expect(expected).toHaveLength(10);
    // Round, a polygon of many corners; a later rectangle drops the outline, and the remover clears
    // everything.
    setHudDiscHitArea({ ...area, round: true }, jump);
    expect(corners(jump).length / 2).toBeGreaterThan(50);
    const clear = setHudDiscHitArea({ bottom: 10, left: 34, right: 20, top: 30 }, jump);
    expect(value(jump.element, OUTLINE)).toBe("");
    setHudDiscHitArea(area, jump);
    clear();
    expect(Array.from(jump.element.style)).toEqual(before);
  });

  it("sets the outline again when the disc changes size, refusing a size whose face the cut crosses", () => {
    const jump = disc();
    const area = { awayFrom: { x: -36, y: 0 }, bottom: 10, left: 34, right: 20, top: 30 };
    setHudDiscHitArea(area, jump);
    const large = corners(jump);
    jump.setSize("small");
    const small = hudDiscHitOutline(sizes.small, area)!.flatMap(({ x, y }) => [
      Number((x + 34 + 12).toFixed(4)),
      Number((y + 30 + 12).toFixed(4)),
    ]);
    expect(corners(jump)).toEqual(small);
    expect(small).not.toEqual(large);
    // A neighbour 30 away clears the small 24 face but would cut the large 33 one, so the large
    // size is refused, unchanged.
    const near = { ...area, awayFrom: { x: -30, y: 0 } };
    setHudDiscHitArea(near, jump);
    const nearSmall = corners(jump);
    expect(() => jump.setSize("large")).toThrow(RangeError);
    expect(jump.element.getAttribute("data-ui-hud-disc-size")).toBe("small");
    expect(jump.size()).toBe(sizes.small);
    expect(corners(jump)).toEqual(nearSmall);
  });

  it("refuses a side that is not finite and nonnegative, or a cut across the face, before any change", () => {
    const use = disc();
    setHudDiscHitArea({ bottom: 1, left: 1, right: 1, top: 1 }, use);
    for (const length of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => setHudDiscHitArea({ bottom: 5, left: 5, right: 5, top: length }, use)).toThrow(
        RangeError,
      );
    }
    // The large face is 33: a neighbour 32 away would cut it.
    expect(() =>
      setHudDiscHitArea({ awayFrom: { x: 32, y: 0 }, bottom: 5, left: 5, right: 5, top: 5 }, use),
    ).toThrow(RangeError);
    expect(hit(use)).toEqual(["1", "1", "1", "1"]);
    expect(value(use.element, OUTLINE)).toBe("");
  });
});

describe("setHudDiscFaces", () => {
  it("shows the art faces and the pressed strip, and clears them", () => {
    const view = disc();
    const { element } = view;
    const clear = setHudDiscFaces(
      { reducedMotion: false },
      {
        disabled: "/ui/pause-disabled.png",
        focus: "/ui/pause-focus.png",
        pressedStrip: { durationMs: 180, frames: 3, url: "blob:strip" },
        rest: "/ui/pause.png",
      },
      view,
    );
    expect(value(element, "--ui-hud-disc-image")).toBe('url("/ui/pause.png")');
    expect(value(element, "--ui-hud-disc-focus-image")).toBe('url("/ui/pause-focus.png")');
    expect(value(element, "--ui-hud-disc-disabled-image")).toBe('url("/ui/pause-disabled.png")');
    expect(value(element, "--ui-hud-disc-pressed-image")).toBe("");
    expect(value(element, "--ui-hud-disc-pressed-strip")).toBe('url("blob:strip")');
    expect(value(element, "--ui-hud-disc-pressed-frames")).toBe("3");
    expect(value(element, "--ui-hud-disc-pressed-duration")).toBe("180ms");
    expect(element.hasAttribute(HUD_DISC_PRESSED_STRIP_ATTRIBUTE)).toBe(true);
    clear();
    expect(value(element, "--ui-hud-disc-image")).toBe("");
    expect(value(element, "--ui-hud-disc-pressed-strip")).toBe("");
    expect(element.hasAttribute(HUD_DISC_PRESSED_STRIP_ATTRIBUTE)).toBe(false);
  });

  it("plays the strip at once under reduced motion and keeps the creation mark on clear", () => {
    const view = disc({ pressedStrip: true });
    const strip = { durationMs: 180, frames: 3, url: "blob:strip" };
    setHudDiscFaces({ reducedMotion: true }, { pressedStrip: strip }, view);
    expect(value(view.element, "--ui-hud-disc-pressed-duration")).toBe("0ms");
    const clear = setHudDiscFaces({ reducedMotion: false }, { pressed: "/ui/down.png" }, view);
    expect(view.element.hasAttribute(HUD_DISC_PRESSED_STRIP_ATTRIBUTE)).toBe(false);
    expect(value(view.element, "--ui-hud-disc-pressed-duration")).toBe("");
    clear();
    expect(view.element.hasAttribute(HUD_DISC_PRESSED_STRIP_ATTRIBUTE)).toBe(true);
  });

  it.each([
    { durationMs: 180, frames: 1, url: "blob:strip" },
    { durationMs: Number.NaN, frames: 3, url: "blob:strip" },
  ])("refuses the strip %j", (pressedStrip) => {
    expect(() => setHudDiscFaces({ reducedMotion: false }, { pressedStrip }, disc())).toThrow(
      RangeError,
    );
  });
});

describe("cutPressedStrip", () => {
  it("draws the frames side by side and times the strip by its first frame", async () => {
    const context = { drawImage: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) =>
      callback(new Blob(["png"], { type: "image/png" })),
    );
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:strip");
    const source = document.createElement("img");
    const frame = (x: number, durationMs: number) => ({
      durationMs,
      rect: { height: 35, width: 35, x, y: 0 },
      source,
    });
    const strip = await cutPressedStrip(document, [frame(0, 60), frame(35, 60), frame(70, 200)]);
    expect(strip).toEqual({ durationMs: 180, frames: 3, url: "blob:strip" });
    expect(context.drawImage).toHaveBeenNthCalledWith(3, source, 70, 0, 35, 35, 70, 0, 35, 35);
    vi.restoreAllMocks();
  });

  it.each([
    ["one frame", [{ durationMs: 60, rect: { height: 35, width: 35, x: 0, y: 0 } }]],
    [
      "uneven frames",
      [
        { durationMs: 60, rect: { height: 35, width: 35, x: 0, y: 0 } },
        { durationMs: 80, rect: { height: 35, width: 35, x: 35, y: 0 } },
        { durationMs: 60, rect: { height: 35, width: 35, x: 70, y: 0 } },
      ],
    ],
    [
      "frames of two sizes",
      [
        { durationMs: 60, rect: { height: 35, width: 35, x: 0, y: 0 } },
        { durationMs: 60, rect: { height: 34, width: 35, x: 35, y: 0 } },
      ],
    ],
  ])("rejects %s", async (_, frames) => {
    const source = document.createElement("img");
    await expect(
      cutPressedStrip(
        document,
        frames.map((frame) => ({ ...frame, source })),
      ),
    ).rejects.toThrow(RangeError);
  });
});

describe("bindHudDiscHeld", () => {
  const pointer = (type: string, target: EventTarget, pointerId: number, init = {}) => {
    const event = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId,
      pointerType: "touch",
      ...init,
    });
    target.dispatchEvent(event);
    return event;
  };

  it("holds from the first touch down to the last touch up, beside other touches", () => {
    const jump = disc();
    const onHeld = vi.fn();
    const held = bindHudDiscHeld({ onHeld }, jump);
    expect(pointer("pointerdown", jump.element, 1).defaultPrevented).toBe(true);
    expect(onHeld).toHaveBeenLastCalledWith(true);
    expect(jump.element.hasAttribute("data-ui-pressed")).toBe(true);
    pointer("pointerdown", jump.element, 2);
    // A touch elsewhere, such as on the move stick, changes nothing.
    pointer("pointerdown", document.body, 3);
    pointer("pointerup", document.body, 3);
    pointer("pointerup", document.body, 1);
    expect(held.held()).toBe(true);
    pointer("pointercancel", jump.element, 2);
    expect(held.held()).toBe(false);
    expect(onHeld.mock.calls).toEqual([[true], [false]]);
    expect(jump.element.hasAttribute("data-ui-pressed")).toBe(false);
    held.dispose();
  });

  it("marks the disc held for hudDisc.css's touch-action until disposed", () => {
    const jump = disc();
    const held = bindHudDiscHeld({ onHeld: vi.fn() }, jump);
    expect(jump.element.hasAttribute(HUD_DISC_HELD_ATTRIBUTE)).toBe(true);
    held.dispose();
    expect(jump.element.hasAttribute(HUD_DISC_HELD_ATTRIBUTE)).toBe(false);
  });

  it("consumes the release click but not a keyboard click", () => {
    const activate = vi.fn();
    const use = createHudDisc(document, {
      getAction: () => ({ activate }),
      name: "Use",
      rule,
      size: "large",
      sizes,
    });
    document.body.append(use.element);
    const held = bindHudDiscHeld({ onHeld: vi.fn() }, use);
    pointer("pointerdown", use.element, 4);
    pointer("pointerup", use.element, 4);
    const click = new PointerEvent("click", {
      bubbles: true,
      cancelable: true,
      detail: 1,
      pointerId: 4,
    });
    use.element.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(activate).not.toHaveBeenCalled();
    use.element.click();
    expect(activate).toHaveBeenCalledOnce();
    held.dispose();
    use.dispose();
  });

  // The media queries for the primary pointer never limit a hold: a touch holds where the primary
  // pointer is fine (happy-dom matches no (pointer: coarse)).
  it("holds for the pointer types it takes, whatever the primary pointer", () => {
    expect(matchMedia("(pointer: coarse)").matches).toBe(false);
    const jump = disc();
    const onHeld = vi.fn();
    const held = bindHudDiscHeld({ onHeld, pointerTypes: ["pen", "touch"] }, jump);
    const mouse = pointer("pointerdown", jump.element, 1, { button: 0, pointerType: "mouse" });
    expect(mouse.defaultPrevented).toBe(false);
    expect(held.held()).toBe(false);
    pointer("pointerdown", jump.element, 2, { pointerType: "pen" });
    pointer("pointerdown", jump.element, 3);
    pointer("pointerup", jump.element, 2, { pointerType: "pen" });
    expect(held.held()).toBe(true);
    // The mouse's release lets nothing go.
    pointer("pointerup", jump.element, 1, { button: 0, pointerType: "mouse" });
    expect(held.held()).toBe(true);
    pointer("pointerup", jump.element, 3);
    expect(onHeld.mock.calls).toEqual([[true], [false]]);
    held.dispose();
    // By default the mouse's primary button holds as well.
    const all = bindHudDiscHeld({ onHeld }, jump);
    pointer("pointerdown", jump.element, 1, { button: 0, pointerType: "mouse" });
    expect(all.held()).toBe(true);
    all.dispose();
  });

  it.each([[[]], [["touch", "finger"]]])("refuses pointerTypes %j", (pointerTypes) => {
    expect(() =>
      bindHudDiscHeld(
        { onHeld: vi.fn(), pointerTypes: pointerTypes as unknown as readonly "touch"[] },
        disc(),
      ),
    ).toThrow(RangeError);
  });

  it("takes no hold while refused by the guard or unavailable, and lets go on release", () => {
    const jump = disc();
    let accepts = false;
    const onHeld = vi.fn();
    const held = bindHudDiscHeld({ accepts: () => accepts, onHeld }, jump);
    pointer("pointerdown", jump.element, 1);
    expect(onHeld).not.toHaveBeenCalled();
    accepts = true;
    pointer("pointerdown", jump.element, 1, { button: 2, pointerType: "mouse" });
    expect(onHeld).not.toHaveBeenCalled();
    pointer("pointerdown", jump.element, 1);
    held.release();
    expect(onHeld.mock.calls).toEqual([[true], [false]]);
    pointer("pointerup", jump.element, 1);
    expect(onHeld).toHaveBeenCalledTimes(2);
    pointer("pointerdown", jump.element, 5);
    held.dispose();
    expect(onHeld.mock.calls).toEqual([[true], [false], [true], [false]]);
    pointer("pointerdown", jump.element, 6);
    expect(onHeld).toHaveBeenCalledTimes(4);
  });
});
