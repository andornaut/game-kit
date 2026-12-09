import type { ModalInputGate } from "../../../../input/index.ts";
import type { ModalClose } from "../../../../ui/layout/modalFrame.ts";
import type { ActionRoot, RootCloseButtonOptions } from "../../../ui/dom/controls/actionRoot.ts";
import type { ButtonAppearance } from "../../../ui/dom/controls/button.ts";
import { type ModalCardContext, mountModalCard } from "../../../ui/dom/dialogs/modalCard.ts";
import {
  createModalFrame,
  type ModalFrameOpen,
  type ModalFrameOptions,
  type ModalFrameSession,
  type ModalFrameView,
} from "../../../ui/dom/dialogs/modalFrame.ts";
import type { ModalLayer } from "../../../ui/dom/dialogs/modalLayer.ts";
import { UPDATE_OFFER_TEXT, type UpdateOfferText } from "../../index.ts";
import type { UpdateOfferSnapshot, UpdateOfferState } from "./updateOffer.ts";

// The in-session update offer card (game-coordinator Updates policy): a modal card titled Update
// available with no body, secondary Cancel on the left, primary Update now on the right and the
// close X last, over whatever screen shows. It follows an UpdateOfferState: an offer opens it, and
// it closes when the offer goes. While it shows, play is paused through the caller's pause hook;
// Cancel, the X, Escape, P, back and, with outsideTap, a backdrop tap dismiss the offer, and the
// card closes, restores the focus and releases the pause. Update now passes the caller's save to
// the state. While Update now switches builds the card stays visible without input; a failure the
// state keeps for a retry ("retry") shows the failure title. With dim, the game's canvas dim
// starts as the card opens, and the card stays hidden and without input until it is ready.

// ui.css hides a layer that carries it, keeping its layout (imageReady's PENDING_ATTRIBUTE).
const PENDING = "data-ui-pending";

// The game's dim under the open card, such as addModalShade or mountModalBackdrop over its world.
export interface UpdateOfferDim {
  // Settles once the dim is painted; a rejection counts as painted.
  readonly ready: PromiseLike<unknown>;
  // Removes the dim, called after the card closes and before the pause's release.
  release(): void;
}

export interface UpdateOfferCardContext {
  // The game's action root, which builds Cancel, Update now and the close control. host is inside
  // its element.
  readonly actions: ActionRoot;
  // Where the frame mounts: a child layer of the modal layer's root, inside the action root.
  readonly host: HTMLElement;
  readonly layer: ModalLayer;
  // The card's placement (mountModalCard), with the close control's geometry.
  readonly card: Omit<ModalCardContext, "frame" | "parts"> & {
    readonly frame: NonNullable<ModalCardContext["frame"]> & { readonly close: ModalClose };
  };
  // Pauses play as the card opens, keeping any pause already in effect, and returns the release,
  // called after the card closes.
  readonly pause: () => () => void;
  // Settles the game's saves before the switch: UpdateOfferState.accept's save.
  readonly save: () => void | PromiseLike<void>;
  // The game's skins: the buttons' appearance (the card sets each role), the close control's
  // classes, glyph and shape, and the frame's classes.
  readonly appearance?: {
    readonly button?: Omit<ButtonAppearance, "role">;
    readonly close?: Pick<
      RootCloseButtonOptions,
      "className" | "faceClassName" | "glyph" | "shape"
    >;
    readonly frame?: Pick<
      ModalFrameOptions,
      "backdropCover" | "cardClassName" | "skinClassName" | "titleClassName"
    >;
  };
  // Starts the game's dim under the card as it opens. The card stays hidden (data-ui-pending) and
  // takes no input until the dim is ready, then shows and takes input after the next paint.
  // Undefined shows the card at once, over the frame backdrop's --ui-modal-backdrop.
  readonly dim?: () => UpdateOfferDim;
  // The frame's id. Default "update-offer".
  readonly id?: string;
  // The game's modal input gate, which the open card takes a scope on.
  readonly input?: ModalInputGate;
  // A backdrop tap dismisses the offer. Requires input.
  readonly outsideTap?: ModalFrameOpen["outsideTap"];
  // The control that takes the focus when the opener is gone (ModalFrameOpen restore).
  readonly restore?: () => HTMLElement | null | undefined;
  // The card's words. Default UPDATE_OFFER_TEXT.
  readonly text?: UpdateOfferText;
}

export interface UpdateOfferCardView {
  readonly frame: ModalFrameView;
  // Fits the open card again, such as after the game's content rect changes.
  fit(): void;
  isOpen(): boolean;
  // Closes an open card, releasing its pause, and removes the card. The offer state stays the
  // game's.
  dispose(): void;
}

// Builds the card in context.host, hidden, and follows offer until dispose(). An offer already
// visible opens it at once, so mount it once the game can show it, such as after boot.
export function mountUpdateOfferCard(
  context: UpdateOfferCardContext,
  offer: UpdateOfferState,
): UpdateOfferCardView {
  const { actions, appearance = {}, host, text = UPDATE_OFFER_TEXT } = context;
  const document = host.ownerDocument;
  const frame = createModalFrame(document, {
    ...appearance.frame,
    id: context.id ?? "update-offer",
    role: "alertdialog",
    title: text.title,
  });
  frame.element.hidden = true;
  let session: ModalFrameSession | undefined;
  let release: (() => void) | undefined;
  let snapshot: UpdateOfferSnapshot = offer.current();
  const dismiss = () => offer.dismiss();
  // Each control acts only while the card shows and takes input.
  const acting = (activate: () => void) => () =>
    session?.accepts() === true && snapshot.visible && !snapshot.accepting ? { activate } : null;
  const button = (role: "primary" | "secondary", label: string, activate: () => void) =>
    actions.button({
      appearance: { layout: "caller", ...appearance.button, role },
      content: { kind: "text", label },
      getAction: acting(activate),
    });
  const cancel = button("secondary", text.cancel, dismiss);
  const accept = button("primary", text.accept, () => offer.accept(context.save));
  const close = actions.closeButton({
    ...appearance.close,
    getAction: acting(dismiss),
    name: text.close,
  });
  frame.footer.element.append(cancel.element, accept.element);
  host.append(frame.element);
  const card = mountModalCard(
    {
      ...context.card,
      parts: () => {
        const [cancelSize, acceptSize] = frame.footer.measure([cancel.element, accept.element]);
        return {
          close: close.element,
          footer: {
            actions: [
              { element: cancel.element, role: "secondary", size: cancelSize! },
              { element: accept.element, role: "primary", size: acceptSize! },
            ],
          },
        };
      },
    },
    frame,
  );
  let title = text.title;
  const retitle = () => {
    const next = snapshot.acceptFailed ? text.failure : text.title;
    if (next !== title) {
      title = next;
      frame.setTitle(next);
      card.fit();
    }
  };
  let undim: (() => void) | undefined;
  // The card's reveal over the game's dim: hidden until the dim is ready, or until cancelled.
  const revealOver = (dim: UpdateOfferDim): NonNullable<ModalFrameOpen["reveal"]> => {
    frame.card.setAttribute(PENDING, "");
    let pending = true;
    let settle: (revealed: boolean) => void = () => {};
    const revealed = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    const finish = (shown: boolean) => {
      if (pending) {
        pending = false;
        frame.card.removeAttribute(PENDING);
        settle(shown);
      }
    };
    void Promise.resolve(dim.ready).then(
      () => finish(true),
      () => finish(true),
    );
    return { cancel: () => finish(false), revealed };
  };
  const shut = () => {
    const closing = session;
    session = undefined;
    closing?.close();
    frame.element.hidden = true;
    const undimming = undim;
    undim = undefined;
    undimming?.();
    const releasing = release;
    release = undefined;
    releasing?.();
  };
  const follow = (next: UpdateOfferSnapshot) => {
    snapshot = next;
    if (!next.visible) {
      shut();
      return;
    }
    if (session === undefined) {
      release = context.pause();
      const dim = context.dim?.();
      undim = dim === undefined ? undefined : () => dim.release();
      const reveal = dim === undefined ? undefined : revealOver(dim);
      frame.element.hidden = false;
      title = "";
      retitle();
      session = frame.open({
        close: dismiss,
        layer: context.layer,
        ...(context.input === undefined ? {} : { input: context.input }),
        ...(context.outsideTap === undefined ? {} : { outsideTap: context.outsideTap }),
        ...(context.restore === undefined ? {} : { restore: context.restore }),
        ...(reveal === undefined ? {} : { reveal }),
      });
    } else {
      retitle();
    }
    session.setEnabled(!next.accepting);
    for (const view of [cancel, accept, close]) {
      view.refresh();
    }
  };
  const stop = offer.subscribe(follow);
  let disposed = false;
  return {
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      stop();
      shut();
      card.dispose();
      for (const view of [cancel, accept, close]) {
        view.dispose();
      }
      frame.dispose();
      frame.element.remove();
    },
    fit() {
      if (session !== undefined) {
        card.fit();
      }
    },
    frame,
    isOpen: () => session !== undefined,
  };
}
