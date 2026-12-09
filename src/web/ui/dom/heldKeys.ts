import type { HeldKeys } from "../../../input/index.ts";
import { watchPageHideSignals } from "../../pwa/dom/visibility.ts";

// Binds held gameplay keys (input/heldKeys) to a page: key down and up on keys (the page's window
// by default), press on each key down that newly holds its key, and a clear wherever a held key
// can lose its key up. Focus moving to a target that owns keys releases those keys, and the
// window's blur, a hidden page, pagehide and each change the caller reports release every key.

export interface HeldKeysContext {
  readonly view: Window;
  // Where key down and up are read, such as the canvas host. Default: view.
  readonly keys?: EventTarget;
  // Called with each key down that newly holds its key (down() returns true): the first press,
  // for a page action that runs once per press, such as one that also leaves the key held.
  readonly press?: (event: KeyboardEvent) => void;
  // Reports changes that end held input, such as the modal input gate's stack; each clears every
  // key. Returns its removal.
  readonly subscribe?: (invalidate: () => void) => () => void;
}

// Returns the removal of every listener, which also clears the keys.
export function bindHeldKeys(context: HeldKeysContext, held: HeldKeys): () => void {
  const { press, view } = context;
  const keys = context.keys ?? view;
  const { document } = view;
  const down = (event: Event) => {
    if (held.down(event as KeyboardEvent)) {
      press?.(event as KeyboardEvent);
    }
  };
  const up = (event: Event) => held.up(event as KeyboardEvent);
  const focus = (event: FocusEvent) => held.focus(event.target);
  const clear = () => held.clear();
  keys.addEventListener("keydown", down);
  keys.addEventListener("keyup", up);
  document.addEventListener("focusin", focus, true);
  view.addEventListener("blur", clear);
  const stopHide = watchPageHideSignals(view, document, clear);
  const stopSubscription = context.subscribe?.(clear);
  return () => {
    keys.removeEventListener("keydown", down);
    keys.removeEventListener("keyup", up);
    document.removeEventListener("focusin", focus, true);
    view.removeEventListener("blur", clear);
    stopHide();
    stopSubscription?.();
    clear();
  };
}
