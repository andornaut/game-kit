import {
  colourProperty,
  FOCUS_FILL_ATTRIBUTE,
  focusRingDepth,
  focusRingShadow,
  type UiColourRole,
} from "../../../ui/uiTheme.ts";

// Keyboard focus draws the theme's focus ring around Retry, in the first band's colour where none
// is set: the focusRing slot, else textPrimary, else Highlight. A press never draws one.
const RING = focusRingShadow(
  `var(${colourProperty("focusRing")}, var(${colourProperty("textPrimary")}, Highlight))`,
);

// Paint native button states under Retry's inline reset and without stylesheets.
export function paintRetryFocus(
  button: HTMLButtonElement,
  paintPress: boolean,
): {
  clear(): void;
  dispose(): void;
  refresh(): void;
} {
  const document = button.ownerDocument;
  const view = document.defaultView;
  if (
    !view?.CSS?.supports?.("selector(:focus-visible)") ||
    !view.matchMedia ||
    !view.requestAnimationFrame
  ) {
    return { clear() {}, dispose() {}, refresh() {} };
  }
  const forced = view.matchMedia("(forced-colors: active)");
  if (!forced.addEventListener) {
    return { clear() {}, dispose() {}, refresh() {} };
  }
  let frame: number | undefined;
  let pressed = false;
  const { style } = button;
  let restore: (() => void) | undefined;
  const clear = () => {
    restore?.();
    restore = undefined;
    pressed = false;
  };
  const paint = () => {
    clear();
    const focused = document.activeElement === button && button.matches(":focus-visible");
    pressed = paintPress && !button.disabled && button.matches(":active");
    if (!focused && !pressed) {
      return;
    }
    if (forced.matches && !view.CSS.supports("forced-color-adjust", "none")) {
      return;
    }
    // A press shows over focus. Focus fills the face only under the focus fill attribute.
    const fill = pressed || button.closest(`[${FOCUS_FILL_ATTRIBUTE}]`) !== null;
    // The uiTheme focus and pressed slots, where a game sets them. Otherwise reuse the caller's
    // colour pair swapped, so the cue retains its text-to-face contrast.
    const [faceSlot, textSlot]: [UiColourRole, UiColourRole] = pressed
      ? ["buttonPressedFace", "buttonPressedText"]
      : ["buttonFocusFace", "buttonFocusText"];
    const slot = (role: UiColourRole, fallback: string) =>
      `var(${colourProperty(role)}, ${fallback})`;
    const shadow = style.boxShadow;
    // Forced colours: system colours in every painted state, since forced-color-adjust none keeps
    // the author's palette otherwise, with a press swapping them and focus as a Highlight outline.
    const properties: Record<string, string> = forced.matches
      ? {
          "background-color": pressed ? "ButtonText" : "ButtonFace",
          "border-color": "ButtonBorder",
          "box-shadow": "none",
          color: pressed ? "ButtonFace" : "ButtonText",
          "forced-color-adjust": "none",
          outline: focused ? `${focusRingDepth()} solid Highlight` : "none",
        }
      : {
          outline: "none",
          ...(focused
            ? { "box-shadow": shadow === "" || shadow === "none" ? RING : `${RING}, ${shadow}` }
            : {}),
          ...(fill
            ? {
                "background-color": slot(faceSlot, style.color),
                color: slot(textSlot, style.backgroundColor),
              }
            : {}),
          ...(pressed ? { "text-decoration": "underline" } : {}),
        };
    const previous = Object.keys(properties).map((name) => ({
      name,
      priority: style.getPropertyPriority(name),
      value: style.getPropertyValue(name),
    }));
    for (const [name, value] of Object.entries(properties)) {
      style.setProperty(name, value, "important");
    }
    restore = () => {
      for (const { name, priority, value } of previous) {
        // The inline all: revert still supplies any reset longhands after removal.
        if (value === "" || value === "revert") {
          style.removeProperty(name);
        } else {
          style.setProperty(name, value, priority);
        }
      }
    };
  };
  const schedule = (event?: Event) => {
    // Native focus-visible can change on a key or pointer event with stable DOM focus.
    if (
      frame === undefined &&
      (document.activeElement === button ||
        (paintPress && (pressed || event?.composedPath().includes(button))))
    ) {
      frame = view.requestAnimationFrame(() => {
        frame = undefined;
        paint();
      });
    }
  };
  const releaseEvents = ["pointerup", "pointercancel", "pointerout", "dragstart", "keyup"] as const;
  const blur = () => {
    if (frame !== undefined) {
      view.cancelAnimationFrame(frame);
      frame = undefined;
    }
    clear();
  };
  button.addEventListener("focus", schedule);
  button.addEventListener("blur", blur);
  view.addEventListener("keydown", schedule, true);
  view.addEventListener("pointerdown", schedule, true);
  view.addEventListener("focus", schedule);
  if (paintPress) {
    for (const type of releaseEvents) {
      view.addEventListener(type, schedule, true);
    }
    view.addEventListener("blur", blur);
  }
  forced.addEventListener("change", schedule);
  schedule();
  return {
    clear,
    dispose() {
      button.removeEventListener("focus", schedule);
      button.removeEventListener("blur", blur);
      view.removeEventListener("keydown", schedule, true);
      view.removeEventListener("pointerdown", schedule, true);
      view.removeEventListener("focus", schedule);
      if (paintPress) {
        for (const type of releaseEvents) {
          view.removeEventListener(type, schedule, true);
        }
        view.removeEventListener("blur", blur);
      }
      forced.removeEventListener("change", schedule);
      blur();
    },
    refresh: paint,
  };
}
