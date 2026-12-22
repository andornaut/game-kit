import {
  type FocusKeyAction,
  focusKeyAction,
  scrollsFocused,
  stepFocus,
} from "../../../../ui/focusKeys.ts";
import {
  FOCUSABLE_SELECTOR,
  focusDefault,
  focusTarget,
  trackInputModality,
} from "../focusModality.ts";
import type { ForegroundInput, ForegroundSurface } from "../foregroundInput.ts";

// One modal layer shared by every card a game opens over its UI root. The top modal alone takes
// the keyboard: Tab and the arrows step the focus through its controls, then its live elements',
// wrapping and trapped in them, apart from Up and Down on a focused scroller, which scroll it;
// Enter and Space click the focused control once per press; Escape and P close a closeable card
// (ui/focusKeys). It marks the card aria-modal, makes the rest of the
// root inert apart from the card's layer and live elements by default. Dialog isolation keeps
// only its subtree, its live elements and the exact caller backdrop interactive. It focuses the default action on
// open and restores the focus on close. It moves the focus through focusTarget (focusModality),
// so the ring shows only after keyboard input, and tracks the document's input modality from its
// creation. It does not use <dialog>.showModal() or popover: the top layer renders outside a
// turned page frame. A supplied foreground router owns the keys and secondary pointer actions.
//
// The open cards form one stack. A card opens on top and takes the focus, unless pinned cards
// are open: it then goes directly beneath the lowest pinned card, which keeps the focus and the
// keys. Closing the top card returns the focus to the card beneath, or to the game when none is
// left. With drawOrder "stack" the stack alone sets the draw order of root's children; the focus
// never changes it. Each child of root holding an open card other than the top card's carries
// data-ui-modal-covered, so the game paints one dim, under the top card.

export interface ModalOptions {
  readonly foreground?: Pick<
    ForegroundSurface,
    "dismiss" | "guard" | "preserveKey" | "ready" | "resolve" | "skip" | "targets"
  >;
  // Dialog mode isolates its subtree; only the exact backdrop may take outside pointer input.
  // Backdrop requires dialog mode. The default layer mode retains its existing live regions.
  readonly isolation?: "layer" | "dialog";
  readonly backdrop?: HTMLElement;
  // Closes the card on Escape, P or back: the game's own close, which then calls the close
  // returned by open. Undefined for a card the player cannot close.
  readonly close?: () => void;
  // The control focused on open, or undefined for the card itself.
  readonly focus?: HTMLElement;
  // Elements under root, outside the card's layer, that stay live while the card is on top. They
  // take presses, and the card's keys reach them: Tab and the arrows step on from the card's
  // controls through each one's, in this order, and Enter and Space click the one focused. Inert
  // goes on the siblings along the path from root to each, so one may sit inside another layer.
  // With dialog isolation each must be a distinct element under root, outside the dialog and
  // not holding it, the backdrop, another live element or a card below; open copies the list.
  readonly live?: readonly HTMLElement[];
  // Where the focus goes on close when the element focused before open is gone, hidden or inert,
  // and no card is left beneath or the target is in the card beneath.
  readonly restore?: () => HTMLElement | null | undefined;
  // The card stays on top of the stack, such as the update offer card: a card opened while it is
  // open goes directly beneath it. Default false.
  readonly pinned?: boolean;
}

export interface ModalLayerOptions {
  // "stack" draws root's children in stack order: an opening card's child of root moves, where
  // it is not already in place, directly after the child holding the card beneath it, or directly
  // before the child holding the lowest pinned card when that comes first. "game", the default,
  // leaves root's children where the game puts them.
  readonly drawOrder?: "game" | "stack";
}

// The child of root that holds an open card other than the top card's: the game drops its dim
// there, so one dim shows, under the top card. modalFrame.css drops a frame backdrop's colour.
export const MODAL_COVERED_ATTRIBUTE = "data-ui-modal-covered";

export interface ModalLayer {
  // Closes the top card as Escape does, for the game's back handler. Returns whether a card was
  // open, even one the player cannot close, so back stays on it.
  back(): boolean;
  // Removes the layer's listeners and every inert mark it set.
  dispose(): void;
  // Opens dialog, inside one of root's child layers, on top. The returned close takes it off the
  // stack and restores the focus; calling it again does nothing.
  open(options: ModalOptions, dialog: HTMLElement): () => void;
}

// The layer createModalLayer returns: a ModalLayer whose open state the game reads and follows.
export interface ModalStack extends ModalLayer {
  // The open cards' dialogs, from the bottom of the stack to the top.
  dialogs(): readonly HTMLElement[];
  isOpen(): boolean;
  // Calls listener now and after every change of the stack, once the focus has moved. Returns the
  // unsubscribe.
  subscribe(listener: () => void): () => void;
}

interface OpenModal {
  readonly dialog: HTMLElement;
  // The element the focus returns to as the card closes on top. A card opened beneath a pinned
  // card takes the pinned card's, and one whose card beneath closes takes that card's.
  opener: Element | null;
  readonly options: ModalOptions;
  readonly strict: boolean;
  releaseInput?: (() => void) | undefined;
}

// The key's target where it holds the focus itself, which scrollsFocused checks for a scroller.
const focusedScroller = (event: Event): Element | null =>
  event.target instanceof Element && event.target === event.target.ownerDocument.activeElement
    ? event.target
    : null;

// A natively focusable element without a tabindex, such as a summary or an editing host, is
// reachable whatever its tabIndex reads.
const reachable = (element: HTMLElement) =>
  (!element.hasAttribute("tabindex") || element.tabIndex >= 0) &&
  !element.matches(":disabled") &&
  element.closest("[hidden], [inert], [data-ui-pending]") === null;

// The controls Tab reaches in the dialog, in document order.
export function focusTargets(dialog: HTMLElement): HTMLElement[] {
  return [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(reachable);
}

// The controls the card's keys step through: the card's, then each live element's, the element
// itself first where it is one.
function modalTargets(modal: OpenModal): HTMLElement[] {
  return [
    ...focusTargets(modal.dialog),
    ...(modal.options.live ?? []).flatMap((element) => [
      ...(element.matches(FOCUSABLE_SELECTOR) && reachable(element) ? [element] : []),
      ...focusTargets(element),
    ]),
  ];
}

// Whether node is in the card or in one of its live elements.
function within(modal: OpenModal, node: Node | null): boolean {
  return [modal.dialog, ...(modal.options.live ?? [])].some((element) => element.contains(node));
}

function usable(element: Element | null): element is HTMLElement {
  return (
    element !== null &&
    element.isConnected &&
    "focus" in element &&
    element.closest("[hidden], [inert]") === null
  );
}

// The elements to make inert under root while the card in layer is on top with live elements:
// root's other children, and along the path from root to each live element, its ancestors'
// other children.
function inertTargets(
  root: HTMLElement,
  layer: Element | undefined,
  live: readonly Element[],
  pathsOnly: readonly Element[] = [],
): Set<Element> {
  const kept = new Set<Element>();
  const paths = new Set<Element>();
  for (const element of live) {
    if (element !== root && root.contains(element)) {
      kept.add(element);
      let parent = element.parentElement;
      while (parent !== null && parent !== root) {
        paths.add(parent);
        parent = parent.parentElement;
      }
    }
  }
  if (layer !== undefined) {
    kept.add(layer);
  }
  for (const element of pathsOnly) {
    if (element !== root && root.contains(element)) {
      let path: Element | null = element;
      while (path !== null && path !== root) {
        paths.add(path);
        path = path.parentElement;
      }
    }
  }
  const targets = new Set<Element>();
  const visit = (parent: Element) => {
    for (const child of parent.children) {
      if (kept.has(child)) {
        continue;
      }
      if (paths.has(child)) {
        visit(child);
      } else {
        targets.add(child);
      }
    }
  };
  visit(root);
  return targets;
}

// The modal layer over root, whose element children are the game's UI layers.
export function createModalLayer(
  root: HTMLElement,
  foregroundInput?: ForegroundInput,
  layerOptions: ModalLayerOptions = {},
): ModalStack {
  const document = root.ownerDocument;
  // From creation, so a key pressed before the first card opens counts; the layer's dispose
  // leaves it, since the tracking is the document's.
  trackInputModality(document);
  if (
    layerOptions.drawOrder !== undefined &&
    layerOptions.drawOrder !== "game" &&
    layerOptions.drawOrder !== "stack"
  ) {
    throw new RangeError("Unknown modal draw order");
  }
  const stack: OpenModal[] = [];
  const inerted = new Set<Element>();
  const covered = new Set<Element>();
  const listeners = new Set<() => void>();
  let disposed = false;
  let observer: MutationObserver | undefined;
  let observed: OpenModal | undefined;
  let applying = false;
  let refreshAgain = false;
  const top = () => stack.at(-1);
  const layerOf = (dialog: HTMLElement) =>
    [...root.children].find((child) => child.contains(dialog));
  const notify = () => {
    for (const listener of [...listeners]) {
      listener();
    }
  };
  // Marks the children of root holding a card beneath the top card's child.
  const markCovered = () => {
    const last = top();
    const topLayer = last === undefined ? undefined : layerOf(last.dialog);
    const targets = new Set<Element>();
    for (const modal of stack) {
      const layer = layerOf(modal.dialog);
      if (layer !== undefined && layer !== topLayer) {
        targets.add(layer);
      }
    }
    for (const element of covered) {
      if (!targets.has(element)) {
        covered.delete(element);
        element.removeAttribute(MODAL_COVERED_ATTRIBUTE);
      }
    }
    for (const element of targets) {
      if (!covered.has(element)) {
        covered.add(element);
        element.setAttribute(MODAL_COVERED_ATTRIBUTE, "");
      }
    }
  };
  // Draw order "stack": moves dialog's child of root, opening at index of the stack, after the
  // child holding the card beneath it and before the child holding the card above it (a pinned
  // card), where it is not already between them. A moved child keeps its focused element.
  const place = (index: number, dialog: HTMLElement) => {
    const layer = layerOf(dialog);
    if (layer === undefined) {
      return;
    }
    const beneath = stack[index - 1] === undefined ? undefined : layerOf(stack[index - 1]!.dialog);
    const above = stack[index] === undefined ? undefined : layerOf(stack[index]!.dialog);
    const follows = (first: Element | undefined, second: Element | undefined) =>
      first === undefined ||
      second === undefined ||
      first === second ||
      (first.compareDocumentPosition(second) & first.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const before = !follows(beneath, layer)
      ? beneath!.nextElementSibling
      : !follows(layer, above)
        ? above!
        : undefined;
    if (before === undefined || before === layer) {
      return;
    }
    const active = document.activeElement;
    root.insertBefore(layer, before);
    if (usable(active) && layer.contains(active) && document.activeElement !== active) {
      focusTarget(active);
    }
  };
  const owned = (allowRoot: boolean, element: unknown): element is HTMLElement =>
    element instanceof (document.defaultView?.HTMLElement ?? HTMLElement) &&
    element.ownerDocument === document &&
    root.isConnected &&
    element.isConnected &&
    root.contains(element) &&
    (allowRoot || element !== root);
  const obstructed = (element: Element) => {
    for (
      let ancestor: Element | null = element;
      ancestor !== null;
      ancestor = ancestor.parentElement
    ) {
      if (
        ancestor.hasAttribute("hidden") ||
        (ancestor.hasAttribute("inert") && !inerted.has(ancestor))
      ) {
        return true;
      }
    }
    return false;
  };
  // A strict card's live elements still under root and not hidden or made inert by the game.
  const liveOf = (modal: OpenModal) =>
    (modal.options.live ?? []).filter((element) => owned(false, element) && !obstructed(element));
  const strictWithin = (modal: OpenModal, node: Node | null) =>
    modal.dialog.contains(node) || liveOf(modal).some((element) => element.contains(node));
  const strictState = (modal: OpenModal) => {
    const { backdrop } = modal.options;
    return {
      backdrop:
        backdrop === undefined ||
        (owned(true, backdrop) &&
          !modal.dialog.contains(backdrop) &&
          !(modal.options.live ?? []).some((element) => element.contains(backdrop)) &&
          !obstructed(backdrop)),
      dialog: owned(false, modal.dialog) && !obstructed(modal.dialog),
    };
  };
  const validLive = (options: ModalOptions, dialog: HTMLElement): boolean => {
    const { live } = options;
    if (live === undefined) {
      return true;
    }
    if (!Array.isArray(live)) {
      return false;
    }
    const elements: unknown[] = [...(live as readonly unknown[])];
    return elements.every(
      (element, index) =>
        owned(false, element) &&
        !obstructed(element) &&
        !element.contains(dialog) &&
        !dialog.contains(element) &&
        (options.backdrop === undefined || !element.contains(options.backdrop)) &&
        !stack.some((modal) => element.contains(modal.dialog)) &&
        elements.every(
          (other, at) => at === index || !(other instanceof Node) || !element.contains(other),
        ),
    );
  };
  const prepare = (options: ModalOptions, dialog: HTMLElement): ModalOptions => {
    if (
      options.isolation !== undefined &&
      options.isolation !== "layer" &&
      options.isolation !== "dialog"
    ) {
      throw new RangeError("Unknown modal isolation mode");
    }
    if (options.isolation !== "dialog") {
      if (options.backdrop !== undefined) {
        throw new RangeError("Modal backdrop requires dialog isolation");
      }
      return options;
    }
    const snapshot = { ...options, isolation: "dialog" as const };
    // One cause per message; each check runs before any stack, focus or inert change.
    const refuse = (cause: string): never => {
      throw new RangeError(`Invalid dialog isolation: ${cause}`);
    };
    if (disposed) {
      refuse("the modal layer has been disposed");
    }
    if (!owned(false, dialog)) {
      refuse("the dialog must be a connected element under the layer's root");
    }
    if (obstructed(dialog)) {
      refuse("the dialog or an ancestor is hidden or inert");
    }
    if (stack.some((modal) => dialog.contains(modal.dialog))) {
      refuse("the dialog holds an open card");
    }
    if (!validLive(snapshot, dialog)) {
      refuse(
        "each live element must be a distinct, shown element under the root, " +
          "outside the dialog, the backdrop, the other live elements and the open cards",
      );
    }
    const { backdrop, focus } = snapshot;
    if (backdrop !== undefined) {
      if (!owned(true, backdrop)) {
        refuse("the backdrop must be a connected element in the layer's root");
      }
      if (dialog.contains(backdrop)) {
        refuse("the backdrop must be outside the dialog");
      }
      if (obstructed(backdrop)) {
        refuse("the backdrop or an ancestor is hidden or inert");
      }
    }
    if (focus !== undefined) {
      if (!owned(false, focus) || !dialog.contains(focus)) {
        refuse("the focus target must be a connected element inside the dialog");
      }
      if (obstructed(focus)) {
        refuse("the focus target or an ancestor is hidden or inert");
      }
    }
    return { ...snapshot, live: Object.freeze([...(snapshot.live ?? [])]) };
  };
  const syncObserver = () => {
    const modal = top();
    const next = !disposed && modal?.strict === true ? modal : undefined;
    if (next === observed) {
      return;
    }
    observer?.disconnect();
    observer = undefined;
    observed = next;
    if (next !== undefined) {
      observer = new (document.defaultView?.MutationObserver ?? MutationObserver)(() => {
        if (!disposed && observed === next && top() === next) {
          applyInert();
          if (
            !disposed &&
            observed === next &&
            top() === next &&
            !within(next, document.activeElement)
          ) {
            focusOpen(next);
          }
        }
      });
      observer.observe(root, { childList: true, subtree: true });
    }
  };
  // Marks what the top card needs inert and clears the marks it set that the card no longer
  // needs, never touching an element the game made inert.
  const applyInert = () => {
    if (applying) {
      refreshAgain = true;
      return;
    }
    applying = true;
    try {
      do {
        refreshAgain = false;
        const modal = top();
        const state = modal?.strict === true ? strictState(modal) : undefined;
        const targets =
          modal === undefined
            ? new Set<Element>()
            : state === undefined
              ? inertTargets(root, layerOf(modal.dialog), modal.options.live ?? [])
              : inertTargets(
                  root,
                  undefined,
                  state.backdrop && state.dialog ? [modal.dialog, ...liveOf(modal)] : [],
                  state.backdrop && modal.options.backdrop !== undefined
                    ? [modal.options.backdrop]
                    : [],
                );
        for (const element of inerted) {
          if (top() !== modal) {
            refreshAgain = true;
            break;
          }
          if (!targets.has(element)) {
            inerted.delete(element);
            element.removeAttribute("inert");
          }
        }
        if (!refreshAgain) {
          for (const element of targets) {
            if (top() !== modal) {
              refreshAgain = true;
              break;
            }
            if (!element.hasAttribute("inert")) {
              inerted.add(element);
              element.setAttribute("inert", "");
            }
          }
        }
      } while (refreshAgain);
      syncObserver();
    } finally {
      applying = false;
    }
  };
  // The card's default control on open and after the focus fell out of it (focusDefault): on a
  // touch device before any key the card itself takes the focus instead, so no control is
  // focused and the card still owns the keys. With recover, the card's focus taken back from
  // outside it (focusTarget).
  const focusOpen = (modal: OpenModal, recover = false) => {
    if (
      modal.strict &&
      (disposed || top() !== modal || !strictState(modal).dialog || !strictState(modal).backdrop)
    ) {
      return;
    }
    const focus = modal.options.focus;
    const target =
      modal.strict &&
      (focus === undefined ||
        !owned(false, focus) ||
        !modal.dialog.contains(focus) ||
        obstructed(focus))
        ? modal.dialog
        : (focus ?? modal.dialog);
    if (recover) {
      focusTarget(target);
    } else if (!focusDefault(target)) {
      focusTarget(modal.dialog);
    }
  };
  // Performs a key's action in the top card, and returns whether the key is the card's.
  const act = (modal: OpenModal, action: FocusKeyAction, repeat: boolean): boolean => {
    const active = document.activeElement;
    // A held press or close key: its first press acted, and the browser's repeat must not.
    if (repeat && (action === "press" || action === "close")) {
      return true;
    }
    if (action === "press") {
      const control =
        active instanceof
          (modal.strict ? (document.defaultView?.HTMLElement ?? HTMLElement) : HTMLElement) &&
        active !== modal.dialog &&
        within(modal, active);
      if (control) {
        active.click();
      }
      return control;
    }
    if (action === "close") {
      modal.options.close?.();
      return modal.options.close !== undefined;
    }
    const targets = modalTargets(modal);
    const target = stepFocus(
      targets,
      targets.find((element) => element === active),
      action,
    );
    if (target !== undefined) {
      focusTarget(target);
    }
    return true;
  };
  const refuse = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  // Without a router the layer leaves a key with Alt, Ctrl or Meta held, or one a listener before
  // it already handled (defaultPrevented), to the browser and the page, as the router does.
  const unowned = (event: KeyboardEvent) =>
    event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented;
  // Blur can leave focus on body without a focusin event. Contain known keys from neutral
  // document targets and recover navigation on keydown.
  const onNeutralKey = (event: KeyboardEvent): boolean => {
    const modal = top();
    const { body, documentElement } = document;
    const action = focusKeyAction(event.key, event.shiftKey, false);
    if (
      disposed ||
      modal?.strict !== true ||
      (event.target !== document && event.target !== body && event.target !== documentElement) ||
      action === undefined ||
      unowned(event)
    ) {
      return false;
    }
    refuse(event);
    const active = document.activeElement;
    if (
      event.type === "keydown" &&
      (action === "next" || action === "previous") &&
      (active === null || active === body || active === documentElement) &&
      !active?.shadowRoot?.activeElement &&
      event.composedPath()[0] === event.target
    ) {
      const state = strictState(modal);
      if (state.dialog && state.backdrop) {
        act(modal, action, event.repeat);
      }
    }
    return true;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const modal = top();
    if (modal?.strict) {
      onNeutralKey(event);
      return;
    }
    // Up and Down scroll a focused scroller, as the browser does.
    if (unowned(event) || scrollsFocused(event.key, focusedScroller(event))) {
      return;
    }
    const action = focusKeyAction(event.key, event.shiftKey, false);
    if (modal !== undefined && action !== undefined && act(modal, action, event.repeat)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  // A Space press activates a button on its keyup, which keydown's click already did.
  const onKeyUp = (event: KeyboardEvent) => {
    const modal = top();
    if (modal?.strict) {
      onNeutralKey(event);
      return;
    }
    if (
      event.key === " " &&
      !unowned(event) &&
      modal !== undefined &&
      within(modal, document.activeElement)
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const onFocusIn = (event: FocusEvent) => {
    const modal = top();
    if (modal !== undefined && !within(modal, event.target as Node | null)) {
      focusOpen(modal, true);
    }
  };
  const keyOwner = new WeakMap<Event, OpenModal>();
  // Refuse outside targets before descendant/delegated handlers, retaining caller handling for
  // admitted events. Earlier root/ancestor capture handlers and world press gates remain caller-owned.
  const onRootInput = (event: Event) => {
    const modal = top();
    if (modal?.strict !== true || disposed) {
      return;
    }
    const state = strictState(modal);
    const node = event.target as Node | null;
    const inside = state.backdrop && state.dialog && strictWithin(modal, node);
    const keyboard =
      event.type === "keydown" || event.type === "keypress" || event.type === "keyup";
    if (!inside && (keyboard || !state.backdrop || event.target !== modal.options.backdrop)) {
      // A body or html root captures neutral keys before they can bubble to document.
      if (foregroundInput !== undefined || !keyboard || !onNeutralKey(event as KeyboardEvent)) {
        refuse(event);
      }
    } else if (keyboard) {
      keyOwner.set(event, modal);
    }
  };
  const onRootKey = (event: KeyboardEvent) => {
    const modal = top();
    if (modal?.strict !== true || disposed) {
      if (keyOwner.has(event)) {
        refuse(event);
      }
      return;
    }
    const state = strictState(modal);
    if (
      keyOwner.get(event) !== modal ||
      !state.dialog ||
      !state.backdrop ||
      !strictWithin(modal, event.target as Node | null)
    ) {
      refuse(event);
      return;
    }
    const action = focusKeyAction(event.key, event.shiftKey, false);
    if (
      action === undefined ||
      unowned(event) ||
      scrollsFocused(event.key, focusedScroller(event))
    ) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "keydown") {
      act(modal, action, event.repeat);
    }
  };
  const inputTypes = [
    "pointerdown",
    "pointerup",
    "mousedown",
    "mouseup",
    "click",
    "keydown",
    "keypress",
    "keyup",
  ] as const;
  const keyTypes = ["keydown", "keypress", "keyup"] as const;
  for (const type of inputTypes) {
    root.addEventListener(type, onRootInput, true);
  }
  if (foregroundInput === undefined) {
    for (const type of keyTypes) {
      root.addEventListener(type, onRootKey);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    document.addEventListener("keypress", onNeutralKey);
  }
  document.addEventListener("focusin", onFocusIn);
  // After a top card closed: the focus goes to its opener where that is in the card beneath, or
  // with none beneath; else to the restore target on the same terms; else into the card beneath.
  const restoreFocus = (modal: OpenModal) => {
    const below = top();
    const { opener } = modal;
    if (usable(opener) && (below === undefined || within(below, opener))) {
      focusTarget(opener);
      return;
    }
    const fallback = modal.options.restore?.() ?? null;
    if ((modal.strict || below?.strict === true) && (disposed || top() !== below)) {
      return;
    }
    if (usable(fallback) && (below === undefined || within(below, fallback))) {
      focusTarget(fallback);
    } else if (below !== undefined) {
      focusOpen(below);
    }
  };
  return {
    back() {
      const modal = top();
      modal?.options.close?.();
      return modal !== undefined;
    },
    dialogs: () => stack.map((modal) => modal.dialog),
    dispose() {
      disposed = true;
      observer?.disconnect();
      observer = undefined;
      observed = undefined;
      for (const type of inputTypes) {
        root.removeEventListener(type, onRootInput, true);
      }
      for (const type of keyTypes) {
        root.removeEventListener(type, onRootKey);
      }
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("keypress", onNeutralKey);
      document.removeEventListener("focusin", onFocusIn);
      for (const modal of stack) {
        modal.releaseInput?.();
        modal.dialog.removeAttribute("aria-modal");
      }
      const wasOpen = stack.length > 0;
      stack.length = 0;
      applyInert();
      markCovered();
      if (wasOpen) {
        notify();
      }
      listeners.clear();
    },
    isOpen: () => stack.length > 0,
    open(options, dialog) {
      const accepted = prepare(options, dialog);
      // A card opens on top, or directly beneath the lowest pinned card.
      const lowestPin =
        accepted.pinned === true ? -1 : stack.findIndex((modal) => modal.options.pinned === true);
      const index = lowestPin < 0 ? stack.length : lowestPin;
      if (layerOptions.drawOrder === "stack") {
        place(index, dialog);
      }
      const covering = stack[index];
      const modal: OpenModal = {
        dialog,
        opener: covering === undefined ? document.activeElement : covering.opener,
        options: accepted,
        strict: accepted.isolation === "dialog",
      };
      const foreground = accepted.foreground;
      const close = accepted.close;
      stack.splice(index, 0, modal);
      if (covering !== undefined) {
        // The pinned card now closes into this card.
        covering.opener = null;
      }
      try {
        modal.releaseInput = foregroundInput?.register({
          ...foreground,
          active: () => top() === modal,
          dismiss:
            foreground?.dismiss ??
            (() =>
              close === undefined
                ? null
                : { activate: close, available: () => true, element: dialog }),
          layer: "modal",
          ready: () => {
            const state = modal.strict ? strictState(modal) : undefined;
            return (
              (state === undefined || (state.backdrop && state.dialog)) &&
              foreground?.ready?.() !== false
            );
          },
          ...(accepted.live === undefined || accepted.live.length === 0
            ? {}
            : { live: accepted.live }),
          root: dialog,
          tabTargets: () => modalTargets(modal),
        });
      } catch (error) {
        stack.splice(stack.indexOf(modal), 1);
        if (covering !== undefined) {
          covering.opener = modal.opener;
        }
        throw error;
      }
      dialog.setAttribute("aria-modal", "true");
      if (!dialog.hasAttribute("tabindex")) {
        dialog.tabIndex = -1;
      }
      applyInert();
      markCovered();
      if (top() === modal) {
        focusOpen(modal);
      }
      notify();
      return () => {
        const at = stack.indexOf(modal);
        if (at < 0) {
          return;
        }
        const wasTop = at === stack.length - 1;
        stack.splice(at, 1);
        const above = stack[at];
        if (above !== undefined && (above.opener === null || within(modal, above.opener))) {
          // The card above closes into this card's opener now.
          above.opener = modal.opener;
        }
        modal.releaseInput?.();
        dialog.removeAttribute("aria-modal");
        applyInert();
        markCovered();
        if (wasTop) {
          restoreFocus(modal);
        }
        notify();
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      listener();
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
