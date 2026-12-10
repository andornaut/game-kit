import type { ModalInputGate } from "../../../../input/index.ts";
import type { RequiredLoading } from "../../../../load/index.ts";
import type { ModalClose } from "../../../../ui/layout/modalFrame.ts";
import type { ActionRoot, RootCloseButtonOptions } from "../../../ui/dom/controls/actionRoot.ts";
import type { ButtonAppearance } from "../../../ui/dom/controls/button.ts";
import { type ModalCardContext, mountModalCard } from "../../../ui/dom/dialogs/modalCard.ts";
import {
  createModalFrame,
  type ModalFooterContext,
  type ModalFrameOpen,
  type ModalFrameOptions,
  type ModalFrameParts,
  type ModalFrameSession,
  type ModalFrameView,
} from "../../../ui/dom/dialogs/modalFrame.ts";
import type { ModalLayer } from "../../../ui/dom/dialogs/modalLayer.ts";
import { UPDATE_OFFER_TEXT, type UpdateOfferText } from "../../index.ts";
import { interceptPageBack } from "../pageBackNavigation.ts";
import type { UpdateOfferSnapshot, UpdateOfferState } from "./updateOffer.ts";

// The update offer follower (followUpdateOffer) owns the in-session offer's lifecycle over a
// card the game supplies: an offer opens the card and it closes when the offer goes. While it
// shows, play is paused through the caller's pause hook. With dim, the game's dim starts as the
// card opens, and the card stays hidden and without input until it is ready. Update now closes the
// card as the switch starts (save, activate, reload), which the player cannot cancel; a failed
// switch the state keeps for a retry ("retry") opens the card again with the failure title and its
// controls enabled. Closing releases the dim, then the pause.
//
// An offer made while the game's required loading runs is held until that loading finishes
// (game-coordinator Updates policy: if the game is still loading, the offer shows once loading
// finishes). A held offer shows no card, pauses and dims nothing, takes no Back and cancels
// nothing. Once loading is ready the offer then current opens, so an offer withdrawn while held
// never shows and a replaced one shows as its replacement. Required loading that starts again
// closes an open card and keeps the offer, which opens again once loading finishes.
//
// Back always belongs to the offer, with no opt-out: the follower is a back interceptor of the page
// (interceptPageBack), which the page's Back owner asks before the game's route, so no game back
// listener sees a Back it takes, whenever the game registered that listener. From the card's open
// to its close, each Back cancels the offer and goes no further, while the card waits for its dim
// (the reveal is cancelled with it) and while its input is held. While Update now switches, with
// the card closed, Back is swallowed and the offer stays. A held offer takes no Back, so the game's
// loading screen keeps its own Back. The follower's dismiss cancels on the same terms.
//
// The update offer card (mountUpdateOfferCard) is the shared card on the follower (game-coordinator
// Updates policy): a modal card titled Update available with no body, secondary Cancel on the
// left, primary Update now on the right and the close X last, over whatever screen shows. Cancel,
// the X, Escape, P, back and, with outsideTap, a backdrop tap cancel the offer, and the card
// closes, restores the focus and releases the pause. Update now passes the caller's save to the
// state and the card closes the same way while the build switches. It opens pinned by default, so
// it stays the top card over any card the game opens while it shows.

// ui.css hides a layer that carries it, keeping its layout (imageReady's PENDING_ATTRIBUTE).
const PENDING = "data-ui-pending";

// The game's dim under the open card, such as addModalShade or mountModalBackdrop over its world.
export interface UpdateOfferDim {
  // Settles once the dim is painted; a rejection counts as painted.
  readonly ready: PromiseLike<unknown>;
  // Removes the dim, called after the card closes and before the pause's release.
  release(): void;
}

// The card's reveal over the game's dim, the shape of ModalFrameOpen's reveal: revealed settles
// true once the dim is ready, or false once cancel() runs first.
export interface UpdateOfferReveal {
  readonly revealed: Promise<boolean>;
  cancel(): void;
}

// The game's card, which the follower opens, retitles and closes. Its controls call the follower's
// dismiss and accept.
export interface UpdateOfferCard {
  // Whether the open card takes input now, such as its modal session's accepts().
  accepts(): boolean;
  // Hides the card and ends its input, when the offer goes and as Update now starts switching. The
  // follower then cancels a pending reveal, releases the dim and releases the pause.
  close(): void;
  // Shows the card titled title, with every control enabled, after the pause and the dim start:
  // for an offer, and for a failed switch the state keeps for a retry (the failure title). With
  // reveal, the card stays hidden and takes no input until revealed settles true; one settled
  // false (closed first) never shows it.
  open(title: string, reveal: UpdateOfferReveal | undefined): void;
  // Called after open and after each change while the card is open, so its controls read acts()
  // again.
  refresh?(): void;
  // The open card's new title: the offer's title again once a new offer replaces a failed one.
  setTitle(title: string): void;
}

export interface UpdateOfferFollowContext {
  // The host of the game's page back navigation: createPageBackNavigation's host, the window. The
  // follower intercepts its Back (interceptPageBack) from follow until dispose, ahead of the game's
  // onBack and every PAGE_BACK_EVENT listener, whenever the game registered them. While the card
  // is open, each Back cancels the offer and reaches nothing else; while Update now switches, with
  // the card closed, it reaches nothing.
  readonly back: EventTarget;
  // Builds the game's card once, before the follower follows the offer, given the follower its
  // controls call.
  readonly card: (follower: UpdateOfferFollower) => UpdateOfferCard;
  // Starts the game's dim under the card as it opens, after the pause. The card stays hidden and
  // takes no input until the dim is ready. Undefined opens the card without a reveal.
  readonly dim?: () => UpdateOfferDim;
  // The game's required loading (createRequiredLoading), whose ready state means the player can see
  // and press the card. Required, with no opt-out: while its state is anything but ready, an offer
  // is held (no card, pause, dim or Back) and an open card closes, keeping the offer; once ready,
  // the offer then current opens. Observe the boot's required resources on it before an offer can
  // arrive, since a registry with none is ready.
  readonly loading: Pick<RequiredLoading, "state" | "subscribe">;
  // Pauses play as the card opens, keeping any pause already in effect, and returns the release,
  // called after the card closes. It runs before the card's open, with the focus still on the
  // opener, so it may record the opener or show the card's host.
  readonly pause: () => () => void;
  // Settles the game's saves before the switch: UpdateOfferState.accept's save.
  readonly save: () => void | PromiseLike<void>;
  // The titles. Default UPDATE_OFFER_TEXT's.
  readonly text?: Pick<UpdateOfferText, "failure" | "title">;
}

export interface UpdateOfferFollower {
  // Update now: passes the context's save to the offer state while acts().
  accept(): void;
  // Whether the card's controls act now: the card is open and takes input. The card is closed
  // while Update now switches.
  acts(): boolean;
  // Cancels the offer while the card is open, whether or not it takes input yet (a pending
  // reveal, input the game holds): Cancel, the close control, Escape, P, outside tap. Back reaches
  // the offer on the same terms through the context's back. Nothing while the offer is held.
  dismiss(): void;
  // Stops following and closes an open card, releasing its dim and pause. The card and the offer
  // state stay the game's.
  dispose(): void;
  isOpen(): boolean;
}

// The reveal that settles once dim is ready, or on cancel.
function revealOver(dim: UpdateOfferDim): UpdateOfferReveal {
  let pending = true;
  let settle: (revealed: boolean) => void = () => {};
  const revealed = new Promise<boolean>((resolve) => {
    settle = resolve;
  });
  const finish = (shown: boolean) => {
    if (pending) {
      pending = false;
      settle(shown);
    }
  };
  void Promise.resolve(dim.ready).then(
    () => finish(true),
    () => finish(true),
  );
  return { cancel: () => finish(false), revealed };
}

// Back and required loading have no opt-out: a context without either fails before anything is
// built.
function assertContext(context: Pick<UpdateOfferFollowContext, "back" | "loading">): void {
  const { back, loading } = context;
  if (typeof (back as Partial<EventTarget> | undefined)?.addEventListener !== "function") {
    throw new TypeError("The update offer needs the page back target");
  }
  if (typeof (loading as Partial<RequiredLoading> | undefined)?.subscribe !== "function") {
    throw new TypeError("The update offer needs the game's required loading");
  }
}

// Builds the game's card (context.card) and follows offer until dispose(). An offer already
// visible opens it at once when context.loading is ready and is held until then. Back on
// context.back cancels the open offer (UpdateOfferFollowContext back).
export function followUpdateOffer(
  context: UpdateOfferFollowContext,
  offer: UpdateOfferState,
): UpdateOfferFollower {
  const { back, loading, text = UPDATE_OFFER_TEXT } = context;
  assertContext(context);
  let snapshot: UpdateOfferSnapshot = offer.current();
  let loaded = loading.state.kind === "ready";
  let open = false;
  let title = "";
  let release: (() => void) | undefined;
  let undim: (() => void) | undefined;
  let reveal: UpdateOfferReveal | undefined;
  let disposed = false;
  let stop = () => {};
  let unload = () => {};
  let unintercept = () => {};
  const acts = () => open && card.accepts();
  // Back is the open offer's whether or not the card takes input. While Update now switches, with
  // the card closed, it is taken here and the state ignores the dismissal. A held offer leaves it
  // to the game.
  const intercept = () => {
    if (!open && !snapshot.accepting) {
      return false;
    }
    offer.dismiss();
    return true;
  };
  const follower: UpdateOfferFollower = {
    accept() {
      if (acts()) {
        offer.accept(context.save);
      }
    },
    acts,
    dismiss() {
      if (open) {
        offer.dismiss();
      }
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      unintercept();
      unload();
      stop();
      shut();
    },
    isOpen: () => open,
  };
  const card = context.card(follower);
  const shut = () => {
    if (!open) {
      return;
    }
    open = false;
    card.close();
    const cancelling = reveal;
    reveal = undefined;
    cancelling?.cancel();
    const undimming = undim;
    undim = undefined;
    undimming?.();
    const releasing = release;
    release = undefined;
    releasing?.();
  };
  // Shows the current snapshot. Update now closes the card while the build switches; a failure
  // kept for a retry opens it. Required loading holds the offer.
  const show = () => {
    if (disposed) {
      return;
    }
    const next = snapshot;
    if (!next.visible || next.accepting || !loaded) {
      shut();
      return;
    }
    const nextTitle = next.acceptFailed ? text.failure : text.title;
    if (!open) {
      release = context.pause();
      const dim = context.dim?.();
      undim = dim === undefined ? undefined : () => dim.release();
      reveal = dim === undefined ? undefined : revealOver(dim);
      open = true;
      title = nextTitle;
      card.open(title, reveal);
      if (!open) {
        // The card's open closed it, such as by disposing the follower.
        return;
      }
    } else if (nextTitle !== title) {
      title = nextTitle;
      card.setTitle(title);
    }
    card.refresh?.();
  };
  const follow = (next: UpdateOfferSnapshot) => {
    if (!disposed) {
      snapshot = next;
      show();
    }
  };
  if (!disposed) {
    unintercept = interceptPageBack(back, intercept);
  }
  // The registry replays its current state at once, which changes nothing here.
  const unloading = loading.subscribe((state) => {
    const ready = state.kind === "ready";
    if (ready !== loaded) {
      loaded = ready;
      show();
    }
  });
  unload = unloading;
  if (disposed) {
    unloading();
  }
  const stopping = offer.subscribe(follow);
  stop = stopping;
  if (disposed) {
    stopping();
  }
  return follower;
}

// The card's geometry at each fit beyond its close control and footer actions, as mountModalCard's
// parts take it: the title's insets and ink offset, the body outset and the footer group's
// context, such as its gap and press margins.
export type UpdateOfferCardParts = Pick<ModalFrameParts, "bodyOutset" | "title"> & {
  readonly footer?: ModalFooterContext;
};

export interface UpdateOfferCardContext {
  // The game's action root, which builds Cancel, Update now and the close control. host is inside
  // its element.
  readonly actions: ActionRoot;
  // Where the frame mounts: a child layer of the modal layer's root, inside the action root.
  readonly host: HTMLElement;
  readonly layer: ModalLayer;
  // The card's placement (mountModalCard), with the close control's geometry and, in parts, the
  // rest of its geometry at each fit.
  readonly card: Omit<ModalCardContext, "frame" | "parts"> & {
    readonly frame: NonNullable<ModalCardContext["frame"]> & { readonly close: ModalClose };
    readonly parts?: () => UpdateOfferCardParts;
  };
  // Pauses play as the card opens, keeping any pause already in effect, and returns the release,
  // called after the card closes. It runs before the card opens, with the focus still on the
  // opener; the card then takes the focus before its input scope opens (ModalFrameOpen input).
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
  // The host of the game's page back navigation, the window: the follower's back, whose Back
  // cancels the open offer, pending reveal included, ahead of every game back listener.
  readonly back: EventTarget;
  // The game's required loading: the follower's loading, which holds an offer until it is ready.
  readonly loading: Pick<RequiredLoading, "state" | "subscribe">;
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
  // The card stays on top of the modal layer's stack and its scope on top of input's: a card the
  // game opens while it shows goes directly beneath it (ModalFrameOpen pinned). Default true.
  readonly pinned?: boolean;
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

// Builds the card in context.host, hidden, and follows offer (followUpdateOffer) until dispose().
// An offer already visible opens it at once when context.loading is ready and is held until then.
export function mountUpdateOfferCard(
  context: UpdateOfferCardContext,
  offer: UpdateOfferState,
): UpdateOfferCardView {
  const { actions, appearance = {}, host, text = UPDATE_OFFER_TEXT } = context;
  assertContext(context);
  const document = host.ownerDocument;
  const frame = createModalFrame(document, {
    ...appearance.frame,
    id: context.id ?? "update-offer",
    role: "alertdialog",
    title: text.title,
  });
  frame.element.hidden = true;
  let session: ModalFrameSession | undefined;
  let follower: UpdateOfferFollower | undefined;
  const dismiss = () => offer.dismiss();
  // Each control acts only while the card shows and takes input.
  const acting = (activate: () => void) => () => (follower?.acts() === true ? { activate } : null);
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
  const views = [cancel, accept, close];
  frame.footer.element.append(cancel.element, accept.element);
  host.append(frame.element);
  const { parts: geometry, ...placement } = context.card;
  const card = mountModalCard(
    {
      ...placement,
      parts: () => {
        const { footer, ...rest } = geometry?.() ?? {};
        const [cancelSize, acceptSize] = frame.footer.measure([cancel.element, accept.element]);
        return {
          ...rest,
          close: close.element,
          footer: {
            actions: [
              { element: cancel.element, role: "secondary", size: cancelSize! },
              { element: accept.element, role: "primary", size: acceptSize! },
            ],
            ...(footer === undefined ? {} : { context: footer }),
          },
        };
      },
    },
    frame,
  );
  // The reveal whose data-ui-pending the card carries.
  let pending: UpdateOfferReveal | undefined;
  const unpend = (reveal: UpdateOfferReveal) => {
    if (pending === reveal) {
      pending = undefined;
      frame.card.removeAttribute(PENDING);
    }
  };
  const retitle = (title: string) => {
    frame.setTitle(title);
    card.fit();
  };
  const following = followUpdateOffer(
    {
      back: context.back,
      card: (created) => {
        follower = created;
        return {
          accepts: () => session?.accepts() === true,
          close() {
            const closing = session;
            session = undefined;
            closing?.close();
            frame.element.hidden = true;
          },
          open(title, reveal) {
            let shown = reveal;
            if (reveal !== undefined) {
              pending = reveal;
              frame.card.setAttribute(PENDING, "");
              void reveal.revealed.then(() => unpend(reveal));
              shown = {
                cancel() {
                  unpend(reveal);
                  reveal.cancel();
                },
                revealed: reveal.revealed,
              };
            }
            frame.element.hidden = false;
            retitle(title);
            session = frame.open({
              close: dismiss,
              layer: context.layer,
              ...(context.input === undefined ? {} : { input: context.input }),
              ...(context.outsideTap === undefined ? {} : { outsideTap: context.outsideTap }),
              pinned: context.pinned ?? true,
              ...(context.restore === undefined ? {} : { restore: context.restore }),
              ...(shown === undefined ? {} : { reveal: shown }),
            });
          },
          refresh() {
            for (const view of views) {
              view.refresh();
            }
          },
          setTitle: retitle,
        };
      },
      ...(context.dim === undefined ? {} : { dim: context.dim }),
      loading: context.loading,
      pause: context.pause,
      save: context.save,
      text,
    },
    offer,
  );
  let disposed = false;
  return {
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      following.dispose();
      card.dispose();
      for (const view of views) {
        view.dispose();
      }
      frame.dispose();
      frame.element.remove();
    },
    fit() {
      if (following.isOpen()) {
        card.fit();
      }
    },
    frame,
    isOpen: () => following.isOpen(),
  };
}
