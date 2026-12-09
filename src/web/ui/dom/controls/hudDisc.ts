import type { Rect } from "../../../../rect.ts";
import {
  checkHudDiscHitArea,
  checkHudDiscSize,
  type HudDiscHitArea,
  hudDiscHitOutline,
  hudDiscIconOffset,
  type HudDiscSize,
  type IconBearings,
  NO_BEARINGS,
  pressedStripTiming,
} from "../../../../ui/actions/hudDisc.ts";
import { writeLayoutProperties } from "../layoutProperties.ts";
import { REFUSAL_ATTRIBUTES } from "../refusalCue.ts";
import { cutFrame } from "../sheetFrames.ts";
import { type ButtonOptions, type ButtonView, createButton } from "./button.ts";

export type { HudDiscHitArea } from "../../../../ui/actions/hudDisc.ts";

// The HTML HUD disc (hudDisc.css): one standard button (button.ts) whose box is the round face, at
// its size token in base px times --ui-unit. Place it, alone or with neighbours, as an action of
// an action group (actionGroup.ts), which owns its press area and spacing, or where the game puts
// it, its press area then its box and any hit area (setHudDiscHitArea). The face takes the
// theme's button slots (uiTheme.css) and controls.css's one focus fill, and optionally the game's
// art under the icon; state changes only the face fill or image and the icon colour, never the
// disc's geometry. The icon box holds the game's SVG or art, its ink centred on the face. With
// pressedStrip the pressed face plays the game's sprite strip once, then holds its last frame.

export const HUD_DISC_CLASS = "ui-hud-disc";
export const HUD_DISC_FACE_CLASS = "ui-hud-disc-face";
export const HUD_DISC_ICON_CLASS = "ui-hud-disc-icon";
export const HUD_DISC_ART_CLASS = "ui-hud-disc-art";
export const HUD_DISC_SIZE_ATTRIBUTE = "data-ui-hud-disc-size";
export const HUD_DISC_PRESSED_STRIP_ATTRIBUTE = "data-ui-hud-disc-pressed-strip";
// Marks a disc bindHudDiscHeld holds: hudDisc.css takes the browser's pans and zooms off it.
export const HUD_DISC_HELD_ATTRIBUTE = "data-ui-hud-disc-held";

export interface HudDiscOptions extends Omit<ButtonOptions, "appearance" | "content"> {
  // The accessible name: player text.
  readonly name: string;
  // The game's decorative SVG or art for the icon box; it fills the box. Draw an SVG in
  // currentColor so state colours tint it.
  readonly icon?: Element;
  readonly bearings?: IconBearings;
  // The game's decorative face art, drawn under the icon and filling the face.
  readonly art?: Element;
  // Whether the pressed face plays --ui-hud-disc-pressed-strip (hudDisc.css). CSS cannot tell a
  // set variable from an unset one, so this marks the discs whose pressed face animates.
  readonly pressedStrip?: boolean;
  // The size token's name in sizes.
  readonly size: string;
  readonly sizes: Readonly<Record<string, HudDiscSize>>;
  readonly className?: string;
}

export interface HudDiscView {
  // The native button, whose box is the face: an action group's action.
  readonly element: HTMLButtonElement;
  readonly face: HTMLElement;
  // The current size token, for the action group's face size.
  size(): HudDiscSize;
  setSize(size: string): void;
  setIcon(icon: Element | undefined, bearings?: IconBearings): void;
  setName(name: string): void;
  refresh(): void;
  setPressed(pressed: boolean): void;
  holdAction: ButtonView["holdAction"];
  foregroundAction: ButtonView["foregroundAction"];
  dispose(): void;
}

function resolveSize(sizes: HudDiscOptions["sizes"], size: string): HudDiscSize {
  if (!Object.hasOwn(sizes, size)) {
    throw new RangeError(`Unknown HUD disc size: ${size}`);
  }
  const token = sizes[size]!;
  checkHudDiscSize(token);
  return token;
}

function place(
  element: HTMLElement,
  name: string,
  size: HudDiscSize,
  bearings: IconBearings,
): void {
  const offset = hudDiscIconOffset(size, bearings);
  writeLayoutProperties(
    {
      "--ui-hud-disc-face": size.face,
      "--ui-hud-disc-icon": size.icon,
      "--ui-hud-disc-icon-x": offset.x,
      "--ui-hud-disc-icon-y": offset.y,
    },
    element,
  );
  element.setAttribute(HUD_DISC_SIZE_ATTRIBUTE, name);
}

const HIT_PROPERTIES = {
  bottom: "--ui-hud-disc-hit-bottom",
  left: "--ui-hud-disc-hit-left",
  right: "--ui-hud-disc-hit-right",
  top: "--ui-hud-disc-hit-top",
} as const;
// The press area's clip-path (hudDisc.css), for a round or cut area.
const HIT_OUTLINE = "--ui-hud-disc-hit-outline";

// The hit area each disc has, which its setSize sets again at the new size.
const hitAreas = new WeakMap<HTMLElement, HudDiscHitArea>();

// Writes area at size on element: each side's reach, and the outline from the press area's
// top-left corner, in base px at --ui-unit. Throws as checkHudDiscHitArea, before any change.
function writeHitArea(element: HTMLElement, size: HudDiscSize, area: HudDiscHitArea): void {
  const outline = hudDiscHitOutline(size, area);
  const sides = Object.keys(HIT_PROPERTIES) as (keyof typeof HIT_PROPERTIES)[];
  const length = (value: number) => `calc(var(--ui-unit, 1) * ${Number(value.toFixed(4))}px)`;
  const corner = { x: area.left + size.face / 2, y: area.top + size.face / 2 };
  writeLayoutProperties(
    {
      ...Object.fromEntries(sides.map((side) => [HIT_PROPERTIES[side], area[side]])),
      ...(outline === undefined
        ? {}
        : {
            [HIT_OUTLINE]: `polygon(${outline
              .map(({ x, y }) => `${length(corner.x + x)} ${length(corner.y + y)}`)
              .join(", ")})`,
          }),
    },
    element,
  );
  if (outline === undefined) {
    element.style.removeProperty(HIT_OUTLINE);
  }
}

// Creates a disc at options.size. Throws RangeError on an unknown or invalid size, bearings that
// leave no ink or an empty name, and on a pressedStrip that is not a boolean.
export function createHudDisc(document: Document, options: HudDiscOptions): HudDiscView {
  const { art, className, name, pressedStrip, size, sizes, ...button } = options;
  if (pressedStrip !== undefined && typeof pressedStrip !== "boolean") {
    throw new RangeError("pressedStrip must be a boolean");
  }
  let token = resolveSize(sizes, size);
  let bearings = options.bearings ?? NO_BEARINGS;
  hudDiscIconOffset(token, bearings);
  let icon = options.icon;
  let current = name;
  const content = () => ({
    kind: "icon" as const,
    name: current,
    ...(icon === undefined ? {} : { icon }),
  });
  const view = createButton(document, {
    ...button,
    appearance: {
      className: `${className ?? ""} ${HUD_DISC_CLASS}`.trim(),
      contentClassName: HUD_DISC_ICON_CLASS,
      face: { className: HUD_DISC_FACE_CLASS },
      layout: "caller",
    },
    content: content(),
  });
  view.face.setAttribute(REFUSAL_ATTRIBUTES.label, "");
  if (art !== undefined) {
    art.classList.add(HUD_DISC_ART_CLASS);
    art.setAttribute("aria-hidden", "true");
    view.face.prepend(art);
  }
  if (pressedStrip === true) {
    view.element.setAttribute(HUD_DISC_PRESSED_STRIP_ATTRIBUTE, "");
  }
  place(view.element, size, token, bearings);
  return {
    dispose: () => view.dispose(),
    element: view.element,
    face: view.face,
    foregroundAction: view.foregroundAction,
    holdAction: () => view.holdAction(),
    refresh: () => view.refresh(),
    setIcon(next, nextBearings = NO_BEARINGS) {
      hudDiscIconOffset(token, nextBearings);
      icon = next;
      bearings = nextBearings;
      view.setContent(content());
      place(view.element, view.element.getAttribute(HUD_DISC_SIZE_ATTRIBUTE)!, token, bearings);
    },
    setName(next) {
      const previous = current;
      current = next;
      try {
        view.setContent(content());
      } catch (error) {
        current = previous;
        throw error;
      }
    },
    setPressed: (pressed) => view.setPressed(pressed),
    setSize(next) {
      const nextToken = resolveSize(sizes, next);
      hudDiscIconOffset(nextToken, bearings);
      const area = hitAreas.get(view.element);
      if (area !== undefined) {
        checkHudDiscHitArea(nextToken, area);
      }
      token = nextToken;
      place(view.element, next, token, bearings);
      if (area !== undefined) {
        writeHitArea(view.element, token, area);
      }
    },
    size: () => token,
  };
}

// Sets the press area of a disc placed outside an action group (hudDisc.css), replacing the area
// set before: each side's reach past the face, such as a touch Jump's toward the screen's corner,
// and optionally round and a cut away from a neighbour (HudDiscHitArea), such as a diagonal Jump
// and Use pair's. Layout, face and focus ring are unchanged, and a press there is on the disc's
// button, for the browser's hit test, bindHudDiscHeld and the action root's holds alike: the
// browser takes exactly hudDiscHitAreaContains's shape. The area follows the disc's setSize and
// --ui-unit. Returns a function that removes the area. Throws RangeError, before any change, as
// checkHudDiscHitArea at the disc's current size.
export function setHudDiscHitArea(area: HudDiscHitArea, disc: HudDiscView): () => void {
  const { element } = disc;
  writeHitArea(element, disc.size(), area);
  hitAreas.set(element, { ...area });
  return () => {
    hitAreas.delete(element);
    [...Object.values(HIT_PROPERTIES), HIT_OUTLINE].forEach((name) =>
      element.style.removeProperty(name),
    );
  };
}

// A pressed strip ready to show: its image URL, its frame count and how long its frames play.
export interface HudDiscPressedStrip {
  readonly durationMs: number;
  readonly frames: number;
  readonly url: string;
}

// A disc's art faces, each an image URL: rest (--ui-hud-disc-image) and its focus, pressed and
// disabled variants, and the pressed strip. A face left out shows the kit's for that state.
export interface HudDiscFaces {
  readonly disabled?: string;
  readonly focus?: string;
  readonly pressed?: string;
  readonly pressedStrip?: HudDiscPressedStrip;
  readonly rest?: string;
}

const FACE_PROPERTIES = {
  disabled: "--ui-hud-disc-disabled-image",
  focus: "--ui-hud-disc-focus-image",
  pressed: "--ui-hud-disc-pressed-image",
  rest: "--ui-hud-disc-image",
} as const;

const STRIP_PROPERTIES = [
  "--ui-hud-disc-pressed-duration",
  "--ui-hud-disc-pressed-frames",
  "--ui-hud-disc-pressed-strip",
] as const;

// The strip mark each disc had before setHudDiscFaces first changed it.
const createdStrips = new WeakMap<HTMLElement, boolean>();

const cssUrl = (url: string) => `url(${JSON.stringify(url)})`;

// Shows faces on disc, replacing the faces set before. With a pressed strip the disc plays it
// (HUD_DISC_PRESSED_STRIP_ATTRIBUTE), over durationMs, or at once under reducedMotion; without
// one it presses in its pressed face or fill. Returns a function that removes these faces and
// restores the strip mark the disc was made with. Throws RangeError on a strip of fewer than two
// frames or a duration that is not finite and nonnegative.
export function setHudDiscFaces(
  context: { readonly reducedMotion: boolean },
  faces: HudDiscFaces,
  disc: HudDiscView,
): () => void {
  const { element } = disc;
  const strip = faces.pressedStrip;
  if (
    strip !== undefined &&
    (!Number.isInteger(strip.frames) ||
      strip.frames < 2 ||
      !(Number.isFinite(strip.durationMs) && strip.durationMs >= 0))
  ) {
    throw new RangeError("A pressed strip needs at least two frames and a finite duration");
  }
  const marked = element.hasAttribute(HUD_DISC_PRESSED_STRIP_ATTRIBUTE);
  const created = createdStrips.get(element) ?? marked;
  createdStrips.set(element, created);
  for (const [face, name] of Object.entries(FACE_PROPERTIES)) {
    const url = faces[face as keyof typeof FACE_PROPERTIES];
    if (url === undefined) {
      element.style.removeProperty(name);
    } else {
      element.style.setProperty(name, cssUrl(url));
    }
  }
  if (strip === undefined) {
    STRIP_PROPERTIES.forEach((name) => element.style.removeProperty(name));
  } else {
    writeLayoutProperties(
      {
        "--ui-hud-disc-pressed-duration": `${context.reducedMotion ? 0 : strip.durationMs}ms`,
        "--ui-hud-disc-pressed-frames": strip.frames,
        "--ui-hud-disc-pressed-strip": cssUrl(strip.url),
      },
      element,
    );
  }
  element.toggleAttribute(HUD_DISC_PRESSED_STRIP_ATTRIBUTE, strip !== undefined);
  return () => {
    [...Object.values(FACE_PROPERTIES), ...STRIP_PROPERTIES].forEach((name) =>
      element.style.removeProperty(name),
    );
    element.toggleAttribute(HUD_DISC_PRESSED_STRIP_ATTRIBUTE, created);
  };
}

// One frame of a pressed strip: the rect of an already loaded image source and its authored
// duration in ms, such as an Aseprite tag's frames (runtime/art/aseprite sheetTags) with their
// texture frames' cut rects.
export interface PressedStripFrame {
  readonly durationMs: number;
  readonly rect: Rect;
  readonly source: CanvasImageSource;
}

// The frames side by side, in order, as one PNG blob: URL (sheetFrames cutFrame), which the
// caller revokes, with the strip's timing (pressedStripTiming). Rejects on frames of different
// sizes, timing pressedStripTiming refuses, or without a 2D canvas or encoder.
export async function cutPressedStrip(
  document: Document,
  frames: readonly PressedStripFrame[],
): Promise<HudDiscPressedStrip> {
  const timing = pressedStripTiming(frames.map(({ durationMs }) => durationMs));
  const { height, width } = frames[0]!.rect;
  if (frames.some(({ rect }) => rect.width !== width || rect.height !== height)) {
    throw new RangeError("A pressed strip's frames must share one size");
  }
  const canvas = document.createElement("canvas");
  canvas.width = width * frames.length;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("No 2D canvas to cut a pressed strip with");
  }
  frames.forEach(({ rect, source }, index) => {
    context.drawImage(source, rect.x, rect.y, width, height, index * width, 0, width, height);
  });
  const url = await cutFrame(document, canvas, { height, width: canvas.width, x: 0, y: 0 });
  return { ...timing, url };
}

// A pointer type a held disc may take (PointerEvent.pointerType).
export type HudDiscPointerType = "mouse" | "pen" | "touch";

const POINTER_TYPES: readonly HudDiscPointerType[] = ["mouse", "pen", "touch"];

export interface HudDiscHeldOptions {
  // Whether a new pointer may hold the disc now: the game's readiness, scene and modal guards.
  // Read at each pointerdown.
  readonly accepts?: () => boolean;
  // Called with true when the first pointer goes down on the disc and with false when the last
  // pointer holding it lifts or is cancelled, or on release() or dispose().
  readonly onHeld: (held: boolean) => void;
  // The pointer types that hold the disc, every one by default, such as ["pen", "touch"] where the
  // game takes mouse buttons itself. The primary pointer's media query never limits them.
  readonly pointerTypes?: readonly HudDiscPointerType[];
}

export interface HudDiscHeld {
  held(): boolean;
  // Lets go of every pointer at once, such as when the scene pauses or a modal opens.
  release(): void;
  dispose(): void;
}

// A continuous HUD disc, such as a touch Jump or Use the player holds: held from the first pointer
// down on it to the last one up or cancelled, for touches, a pen or a primary mouse button. Any
// number of touches may hold it at once, beside touches on other controls, and each touch holds
// it until it lifts, wherever it moves: the binding marks the disc HUD_DISC_HELD_ATTRIBUTE, for
// which hudDisc.css sets touch-action: none on its button and press area, so the browser never
// cancels the touch to pan or zoom, and the touch keeps its implicit pointer capture on the
// button. The disc paints pressed while held. The native click a
// held press ends in is consumed, so a hold never also activates the disc's action; keyboard and
// accessibility clicks keep it. A disabled or unavailable disc takes no hold, nor does a pointer
// of a type left out of options.pointerTypes, whose press the disc leaves alone. A touch holds
// whatever the primary pointer is, such as on a laptop with a touch screen and a trackpad. This is
// separate from the discrete hold rule of bindHoldActions, which the disc's action keeps. Throws
// RangeError on pointerTypes that are empty or name an unknown type.
export function bindHudDiscHeld(options: HudDiscHeldOptions, disc: HudDiscView): HudDiscHeld {
  const types = new Set<string>(options.pointerTypes ?? POINTER_TYPES);
  if (
    types.size === 0 ||
    [...types].some((type) => !POINTER_TYPES.includes(type as HudDiscPointerType))
  ) {
    throw new RangeError(`pointerTypes must name one or more of ${POINTER_TYPES.join(", ")}`);
  }
  const { element } = disc;
  const document = element.ownerDocument;
  const view = document.defaultView;
  const pointers = new Set<number>();
  // Pointers whose release click is still to come.
  const ended = new Set<number>();
  let disposed = false;
  const change = (held: boolean) => {
    disc.setPressed(held);
    options.onHeld(held);
  };
  const usable = () =>
    !element.disabled &&
    element.getAttribute("aria-disabled") !== "true" &&
    element.closest("[inert]") === null;
  const onDown = (event: PointerEvent) => {
    if (
      disposed ||
      (options.pointerTypes !== undefined && !types.has(event.pointerType)) ||
      (event.pointerType === "mouse" && event.button !== 0) ||
      pointers.has(event.pointerId) ||
      !usable() ||
      options.accepts?.() === false
    ) {
      return;
    }
    // A held press neither scrolls, selects nor focuses.
    event.preventDefault();
    pointers.add(event.pointerId);
    if (pointers.size === 1) {
      change(true);
    }
  };
  const onUp = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) {
      return;
    }
    if (event.type === "pointerup") {
      ended.add(event.pointerId);
      view?.setTimeout(() => ended.delete(event.pointerId), 0);
    }
    if (pointers.size === 0) {
      change(false);
    }
  };
  // In document capture, ahead of the disc's own click handling.
  const onClick = (event: MouseEvent) => {
    const { pointerId } = event as MouseEvent & { readonly pointerId?: number };
    if (
      event.detail > 0 &&
      event.target instanceof Node &&
      element.contains(event.target) &&
      (pointerId === undefined ? ended.size > 0 : ended.has(pointerId))
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      ended.clear();
    }
  };
  const release = () => {
    if (pointers.size > 0) {
      pointers.clear();
      change(false);
    }
  };
  const onHide = () => {
    if (document.visibilityState === "hidden") {
      release();
    }
  };
  element.setAttribute(HUD_DISC_HELD_ATTRIBUTE, "");
  element.addEventListener("pointerdown", onDown);
  document.addEventListener("click", onClick, true);
  document.addEventListener("pointerup", onUp, true);
  document.addEventListener("pointercancel", onUp, true);
  document.addEventListener("visibilitychange", onHide);
  view?.addEventListener("blur", release);
  return {
    dispose() {
      if (disposed) {
        return;
      }
      release();
      disposed = true;
      element.removeAttribute(HUD_DISC_HELD_ATTRIBUTE);
      element.removeEventListener("pointerdown", onDown);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onUp, true);
      document.removeEventListener("visibilitychange", onHide);
      view?.removeEventListener("blur", release);
    },
    held: () => pointers.size > 0,
    release,
  };
}
