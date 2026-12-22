import type { Rect } from "../../../../rect.ts";
import { MODAL_FRAME, type ModalWidthFamilies } from "../../../../ui/layout/modalFrame.ts";
import { watchRefits } from "../controls/actionGroup.ts";
import type { DomModalFrameContext, ModalFrameParts, ModalFrameView } from "./modalFrame.ts";

// A self-fitting card on a modal frame: the frame laid out at the content rect the game reports
// at each fit, at its width family, again on each refit event (such as the window's resize, the
// game's view scale change), each time the document's fonts finish loading and after a change in
// or over the card (watchRefits), keeping the last layout when the room is too small.

export interface ModalCardContext {
  // The game's content rect in the frame's units at this fit, or undefined while the card cannot
  // be placed, such as before its view shows.
  readonly content: () => Rect | undefined;
  readonly families: ModalWidthFamilies;
  readonly family: string;
  // The rest of the card's context, such as its close geometry, margin, padding and backdrop.
  readonly frame?: Omit<DomModalFrameContext, "content" | "families" | "family" | "variant">;
  // The frame's parts at this fit: the close control, footer, title placement, start content.
  readonly parts?: () => ModalFrameParts;
  // The events that refit the card, such as { target: window, type: "resize" }.
  readonly refit?: readonly { readonly target: EventTarget; readonly type: string }[];
  // Called with the RangeError of a fit that does not fit; the card keeps its last layout. Without
  // it the error goes to console.error, once until a fit succeeds or the message changes.
  readonly onMiss?: (error: RangeError) => void;
}

export type ModalCardLayout = ReturnType<ModalFrameView["layout"]>;

export interface ModalCardView {
  // Lays the card out now and returns its layout, the last one that fit when this one does not,
  // or undefined before any fits.
  fit(): ModalCardLayout | undefined;
  // Changes the width family and fits again.
  setFamily(family: string): ModalCardLayout | undefined;
  // The body height in units the card could take at the last fit: the content rect less the
  // margins, the header and the footer. Undefined before any fits.
  bodyRoom(): number | undefined;
  // Removes the refit listeners and observers. The frame stays the game's.
  dispose(): void;
}

export function mountModalCard(context: ModalCardContext, frame: ModalFrameView): ModalCardView {
  let family = context.family;
  let last:
    { readonly context: DomModalFrameContext; readonly layout: ModalCardLayout } | undefined;
  let disposed = false;
  // The message of the miss last logged, so refits of one miss log it once.
  let logged: string | undefined;
  const lay = (frameContext: DomModalFrameContext) => frame.layout(frameContext, context.parts?.());
  const fit = (): ModalCardLayout | undefined => {
    if (disposed) {
      return last?.layout;
    }
    const content = context.content();
    if (content === undefined) {
      return last?.layout;
    }
    const frameContext: DomModalFrameContext = {
      ...context.frame,
      content,
      families: context.families,
      family,
      variant: "card",
    };
    try {
      last = { context: frameContext, layout: lay(frameContext) };
      logged = undefined;
    } catch (error) {
      if (!(error instanceof RangeError)) {
        throw error;
      }
      // A measured miss may have written the new widths: place the last fit again.
      if (last !== undefined) {
        try {
          last = { context: last.context, layout: lay(last.context) };
        } catch {
          // The parts changed too; the frame keeps whatever it last placed.
        }
      }
      if (context.onMiss === undefined) {
        if (error.message !== logged) {
          logged = error.message;
          console.error("Modal card: layout miss", error);
        }
      } else {
        context.onMiss(error);
      }
    }
    return last?.layout;
  };
  const onRefit = () => {
    fit();
  };
  for (const { target, type } of context.refit ?? []) {
    target.addEventListener(type, onRefit);
  }
  const stopRefits = watchRefits(fit, frame.card);
  return {
    bodyRoom() {
      if (last === undefined) {
        return undefined;
      }
      const { body, card } = last.layout.units;
      const margin = last.context.margin ?? MODAL_FRAME.margin;
      return last.context.content.height - 2 * margin - card.height + body.height;
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const { target, type } of context.refit ?? []) {
        target.removeEventListener(type, onRefit);
      }
      stopRefits();
    },
    fit,
    setFamily(next) {
      family = next;
      return fit();
    },
  };
}
