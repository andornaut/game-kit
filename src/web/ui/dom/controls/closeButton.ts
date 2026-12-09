import { type ButtonOptions, type ButtonView, createButton } from "./button.ts";
import { createControlGlyph } from "./controlGlyph.ts";

// The modal close control (closeButton.css): one standard button (button.ts) named by the game,
// whose face holds the kit's smooth SVG X (controlGlyph close), or the game's own glyph, in the
// face's ink. Idle, the face is clear; keyboard focus and a press fill it from the theme's focus
// and pressed slots, with no outline or ring, and forced colours use the system pair. Its box is
// its face, which a modal frame places at the close geometry's face rect and keeps last in focus
// order.

export const CLOSE_BUTTON_CLASS = "ui-close-button";
export const CLOSE_FACE_CLASS = "ui-close-face";
export const CLOSE_SHAPE_ATTRIBUTE = "data-ui-close-shape";

export interface CloseButtonOptions extends Omit<ButtonOptions, "appearance" | "content"> {
  // The accessible name, such as Close or Back: player text.
  readonly name: string;
  // The game's glyph in place of the kit X, such as its art. Decorative: the name is the label.
  readonly glyph?: Element;
  // Classes added to the button and its face: the game's skin.
  readonly className?: string;
  readonly faceClassName?: string;
  // The face's outline for its focus and press fill. Default round.
  readonly shape?: "round" | "square";
}

// Throws RangeError on an empty name or an unknown shape, and as createButton does.
export function createCloseButton(document: Document, options: CloseButtonOptions): ButtonView {
  const { className, faceClassName, glyph, name, shape = "round", ...button } = options;
  if (shape !== "round" && shape !== "square") {
    throw new RangeError("Unknown close button shape");
  }
  const icon = glyph ?? createControlGlyph(document, "close");
  icon.setAttribute("aria-hidden", "true");
  const view = createButton(document, {
    pressFeedback: "owned",
    ...button,
    appearance: {
      className: `${className ?? ""} ${CLOSE_BUTTON_CLASS}`.trim(),
      face: { className: `${faceClassName ?? ""} ${CLOSE_FACE_CLASS}`.trim() },
      layout: "caller",
    },
    content: { icon, kind: "icon", name },
  });
  view.element.setAttribute(CLOSE_SHAPE_ATTRIBUTE, shape);
  return view;
}
