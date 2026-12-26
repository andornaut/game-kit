import { writeAttribute } from "../domWrite.ts";
import { type ButtonOptions, type ButtonView, createButton } from "./button.ts";
import {
  createHudDisc,
  type HudDiscFaces,
  type HudDiscOptions,
  type HudDiscView,
  setHudDiscFaces,
} from "./hudDisc.ts";

// The screen's one entry control (Pause in game, Menu on the title, Exit where it closes the app)
// with one look per mode, as a HUD disc or a square icon button. The caller keeps the control's
// action, availability, placement and skin. A mode change shows that mode's accessible name and
// glyph, and a disc's faces. Every mode's glyph is added once into one decorative box and only the
// current one shows (navigationControl.css), so a mode change never replaces an element a press
// is on.

const NAVIGATION_MODES = ["exit", "menu", "pause"] as const;
export type NavigationMode = (typeof NAVIGATION_MODES)[number];

// The current mode, on the control's element.
export const NAVIGATION_MODE_ATTRIBUTE = "data-ui-navigation";
// The class of the box holding every mode's glyph.
export const NAVIGATION_GLYPHS_CLASS = "ui-navigation-glyphs";

// One mode's look: its accessible name (player text), its decorative glyph, such as an SVG in
// currentColor, and on a disc its faces.
export interface NavigationLook {
  readonly faces?: HudDiscFaces;
  readonly glyph?: Element;
  readonly name: string;
}

export type NavigationLooks = Readonly<Partial<Record<NavigationMode, NavigationLook>>>;

interface NavigationModes {
  readonly glyphs: HTMLElement;
  look(mode: NavigationMode): NavigationLook;
  show(mode: NavigationMode, element: HTMLElement): void;
}

function navigationModes(document: Document, looks: NavigationLooks): NavigationModes {
  const look = (mode: NavigationMode) => {
    const found = NAVIGATION_MODES.includes(mode) ? looks[mode] : undefined;
    if (found === undefined) {
      throw new RangeError(`No look for navigation mode ${String(mode)}`);
    }
    if (found.name.trim() === "") {
      throw new RangeError(`Navigation mode ${mode} needs a nonempty name`);
    }
    return found;
  };
  const glyphs = document.createElement("span");
  glyphs.className = NAVIGATION_GLYPHS_CLASS;
  glyphs.setAttribute("aria-hidden", "true");
  const glyphOf = new Map<NavigationMode, Element>();
  for (const mode of NAVIGATION_MODES) {
    const glyph = looks[mode]?.glyph;
    if (glyph !== undefined) {
      glyph.setAttribute("data-ui-navigation-glyph", mode);
      glyphs.append(glyph);
      glyphOf.set(mode, glyph);
    }
  }
  return {
    glyphs,
    look,
    show(mode, element) {
      const { name } = look(mode);
      // The icon content's name, set in place so the glyph box stays where it is.
      writeAttribute("aria-label", name, element);
      for (const [owner, glyph] of glyphOf) {
        glyph.toggleAttribute("hidden", owner !== mode);
      }
      writeAttribute(NAVIGATION_MODE_ATTRIBUTE, mode, element);
    },
  };
}

export interface NavigationControl {
  mode(): NavigationMode;
  // Shows mode's look. Throws RangeError on a mode without a look.
  setMode(mode: NavigationMode): void;
}

export interface NavigationDiscOptions extends Omit<HudDiscOptions, "icon" | "name"> {
  readonly looks: NavigationLooks;
  readonly mode: NavigationMode;
  // Read at each setMode, for a pressed strip (setHudDiscFaces).
  readonly reducedMotion: () => boolean;
}

export type NavigationDiscView = HudDiscView & NavigationControl;

// A HUD disc (createHudDisc) for the entry control. bearings apply to the glyph box. Throws as
// createHudDisc does, or RangeError on a mode without a look.
export function createNavigationDisc(
  document: Document,
  options: NavigationDiscOptions,
): NavigationDiscView {
  const { looks, mode: initial, reducedMotion, ...rest } = options;
  const modes = navigationModes(document, looks);
  const disc = createHudDisc(document, {
    ...rest,
    icon: modes.glyphs,
    name: modes.look(initial).name,
  });
  let current = initial;
  let clearFaces: (() => void) | undefined;
  let reduced: boolean | undefined;
  const setMode = (mode: NavigationMode) => {
    const { faces = {} } = modes.look(mode);
    modes.show(mode, disc.element);
    const nextReduced = reducedMotion();
    if (clearFaces !== undefined && mode === current && nextReduced === reduced) {
      return;
    }
    clearFaces?.();
    clearFaces = setHudDiscFaces({ reducedMotion: nextReduced }, faces, disc);
    current = mode;
    reduced = nextReduced;
  };
  setMode(initial);
  return {
    ...disc,
    dispose() {
      clearFaces?.();
      disc.dispose();
    },
    mode: () => current,
    setMode,
  };
}

export interface NavigationButtonOptions extends Omit<ButtonOptions, "content"> {
  readonly looks: NavigationLooks;
  readonly mode: NavigationMode;
}

export type NavigationButtonView = ButtonView & NavigationControl;

// A square icon button (createButton) for the entry control, in the caller's appearance and skin,
// the glyph box its icon. A look's faces are a disc's and do not apply. Throws as createButton
// does, or RangeError on a mode without a look.
export function createNavigationButton(
  document: Document,
  options: NavigationButtonOptions,
): NavigationButtonView {
  const { looks, mode: initial, ...rest } = options;
  const modes = navigationModes(document, looks);
  const view = createButton(document, {
    ...rest,
    content: { icon: modes.glyphs, kind: "icon", name: modes.look(initial).name },
  });
  let current = initial;
  const setMode = (mode: NavigationMode) => {
    modes.show(mode, view.element);
    current = mode;
  };
  setMode(initial);
  return { ...view, mode: () => current, setMode };
}
