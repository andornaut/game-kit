import type { ModalInputGate, ModalInputScope } from "../../../../input/index.ts";
import { type ActionRoot, actionRootOf } from "../controls/actionRoot.ts";
import { guardClicks, listenOutsideTaps } from "../domPress.ts";
import { focusDefault, focusTarget } from "../focusModality.ts";
import type { ModalFrameOpen, ModalFrameSession } from "./modalFrame.ts";

// The frame a session opens: its elements, whether it is laid out as a page, and what runs as
// the session closes.
export interface SessionFrame {
  readonly backdrop: HTMLElement;
  readonly card: HTMLElement;
  readonly onClose: () => void;
  readonly page: boolean;
  readonly root: HTMLElement;
}

// Whether the focus can go back to element: connected, focusable and not hidden or inert.
function usable(element: Element | null | undefined): element is HTMLElement {
  return (
    element !== null &&
    element !== undefined &&
    element.isConnected &&
    "focus" in element &&
    element.closest("[hidden], [inert]") === null
  );
}

// One session: a frame opened with a layer goes on it once eligible, enabled and painted, and
// leaves it while not; a page or a frame opened without one stays off the modal layer.
export function openModalFrameSession(
  frame: SessionFrame,
  openOptions: ModalFrameOpen,
): ModalFrameSession {
  const { backdrop, card, root } = frame;
  const document = root.ownerDocument;
  const { clickGuard, input, layer, live, outsideTap, pinned, reveal } = openOptions;
  const modal = layer !== undefined;
  if (modal && frame.page) {
    throw new RangeError("A page is not modal");
  }
  if (
    !modal &&
    (openOptions.close !== undefined ||
      live !== undefined ||
      outsideTap !== undefined ||
      pinned !== undefined)
  ) {
    throw new RangeError(
      "A frame without a modal layer takes no dismissal, live elements, outside taps or stack options",
    );
  }
  if (outsideTap !== undefined && (openOptions.close === undefined || input === undefined)) {
    throw new RangeError("Outside taps need the frame's close and an input gate");
  }
  const opener = document.activeElement;
  const hideBackdrop = !modal && !backdrop.hidden;
  if (hideBackdrop) {
    backdrop.hidden = true;
  }
  if (!card.hasAttribute("tabindex")) {
    card.tabIndex = -1;
  }
  let alive = true;
  let shown = true;
  let inert = false;
  let enabled = true;
  let painted = reveal === undefined;
  let revision = 0;
  let wasAccepted = false;
  let focused = false;
  // While a new scope is about to open: it opens on top, so the card owns input meanwhile.
  let opening = false;
  let scope: ModalInputScope | undefined;
  let closeLayer: (() => void) | undefined;
  // The live elements the session made inert, never one the game made inert.
  const marked = new Set<HTMLElement>();
  const eligible = () => alive && shown && !inert;
  // Ends the pending press, hold and press paint of the action root owning the card and each
  // live element. The root and its hold dispatcher end them on window blur and pagehide.
  const cancelPresses = () => {
    const roots = new Set<ActionRoot>();
    for (const element of [card, ...(live ?? [])]) {
      const owner = actionRootOf(element);
      if (owner !== undefined) {
        roots.add(owner);
      }
    }
    for (const owner of roots) {
      owner.cancel();
    }
  };
  const markLive = (accepted: boolean) => {
    for (const element of live ?? []) {
      if (accepted) {
        if (marked.delete(element)) {
          element.inert = false;
        }
      } else if (!element.inert) {
        marked.add(element);
        element.inert = true;
      }
    }
  };
  const owns = () => eligible() && (opening || (scope ?? input)?.accepts() !== false);
  const accepts = () => owns() && enabled && painted;
  const leaveLayer = () => {
    const leave = closeLayer;
    closeLayer = undefined;
    leave?.();
  };
  const sync = () => {
    if (!alive) {
      return;
    }
    const accepted = accepts();
    if (!(eligible() && enabled && painted)) {
      leaveLayer();
    }
    root.hidden = !shown;
    card.inert = !accepted;
    markLive(accepted);
    if (accepted) {
      card.removeAttribute("aria-hidden");
    } else {
      card.setAttribute("aria-hidden", "true");
      const active = document.activeElement;
      if (
        active !== null &&
        active !== card &&
        [card, ...(live ?? [])].some((element) => element.contains(active))
      ) {
        (active as HTMLElement).blur();
      }
    }
    if (layer !== undefined && accepted && closeLayer === undefined) {
      closeLayer = layer.open(
        {
          backdrop,
          isolation: "dialog",
          ...(openOptions.close === undefined ? {} : { close: openOptions.close }),
          ...(openOptions.focus === undefined ? {} : { focus: openOptions.focus }),
          ...(live === undefined ? {} : { live }),
          ...(pinned === undefined ? {} : { pinned }),
          ...(openOptions.restore === undefined ? {} : { restore: openOptions.restore }),
        },
        card,
      );
    } else if (!modal && accepted && !wasAccepted) {
      focused = focusDefault(openOptions.focus ?? card) || focused;
    }
    wasAccepted = accepted;
  };
  const gate = {
    accepts,
    capture() {
      const accepted = accepts();
      const started = revision;
      const captured = (scope ?? input)?.capture() ?? (() => true);
      return () => accepted && started === revision && captured() && accepts();
    },
  };
  // Opens the scope once sync has put the card on the layer and moved the focus into it, so the
  // gate's listeners read the focus in the card.
  const openScope = (gate: ModalInputGate) => {
    opening = true;
    try {
      sync();
    } finally {
      opening = false;
    }
    scope = pinned === true ? gate.open({ pinned }) : gate.open();
  };
  const stops: (() => void)[] = [];
  const change = () => {
    revision += 1;
    cancelPresses();
    if (!eligible()) {
      const closing = scope;
      scope = undefined;
      closing?.close();
    } else if (scope === undefined && input !== undefined) {
      openScope(input);
    }
    sync();
  };
  // A throw below, such as the layer refusing the card, leaves no listener or scope behind.
  try {
    if (outsideTap !== undefined) {
      stops.push(
        listenOutsideTaps(
          {
            gate,
            ...(outsideTap.tapGuard === undefined ? {} : { tapGuard: outsideTap.tapGuard }),
          },
          outsideTap.tapMaxDistance,
          openOptions.close!,
          backdrop,
        ),
      );
    }
    if (clickGuard !== undefined) {
      for (const element of [card, ...(live ?? [])]) {
        stops.push(
          guardClicks(
            {
              gate,
              ...(clickGuard.tapGuard === undefined ? {} : { tapGuard: clickGuard.tapGuard }),
            },
            element,
          ),
        );
      }
    }
    if (reveal !== undefined) {
      const page = document.defaultView;
      let frame: number | undefined;
      void reveal.revealed.then((revealed) => {
        if (!alive || !revealed) {
          return;
        }
        const paint = () => {
          if (alive) {
            painted = true;
            sync();
            openOptions.onPaint?.();
          }
        };
        if (typeof page?.requestAnimationFrame === "function") {
          frame = page.requestAnimationFrame(paint);
        } else {
          paint();
        }
      });
      stops.push(() => {
        if (frame !== undefined) {
          page?.cancelAnimationFrame(frame);
        }
        reveal.cancel();
      });
    }
    // Synchronizes at once, and after every change of the gate's stack, which also ends a press.
    if (input === undefined) {
      sync();
    } else {
      openScope(input);
      let subscribed = false;
      stops.push(
        input.subscribe(() => {
          if (subscribed && alive) {
            cancelPresses();
          }
          sync();
        }),
      );
      subscribed = true;
    }
  } catch (error) {
    alive = false;
    stops.forEach((stop) => stop());
    const closing = scope;
    scope = undefined;
    closing?.close();
    leaveLayer();
    card.inert = false;
    card.removeAttribute("aria-hidden");
    markLive(true);
    if (hideBackdrop) {
      backdrop.hidden = false;
    }
    throw error;
  }
  return {
    accepts,
    capture: gate.capture,
    close() {
      if (!alive) {
        return;
      }
      cancelPresses();
      alive = false;
      frame.onClose();
      stops.forEach((stop) => stop());
      // The scope closes first, so a frame below accepts again before the layer restores the
      // focus into it.
      const closing = scope;
      scope = undefined;
      closing?.close();
      leaveLayer();
      root.hidden = false;
      card.inert = false;
      card.removeAttribute("aria-hidden");
      markLive(true);
      if (hideBackdrop) {
        backdrop.hidden = false;
      }
      if (modal || !focused) {
        return;
      }
      // Live chrome the player moved the focus to keeps it.
      const active = document.activeElement;
      if (active !== null && active !== document.body && !card.contains(active)) {
        return;
      }
      if (usable(opener)) {
        focusTarget(opener);
        return;
      }
      const fallback = openOptions.restore?.();
      if (usable(fallback)) {
        focusTarget(fallback);
      }
    },
    get scope() {
      return scope;
    },
    setEnabled(next) {
      if (alive && enabled !== next) {
        enabled = next;
        change();
      }
    },
    setInert(next) {
      if (alive && inert !== next) {
        inert = next;
        change();
      }
    },
    setShown(next) {
      if (alive && shown !== next) {
        shown = next;
        change();
      }
    },
  };
}
