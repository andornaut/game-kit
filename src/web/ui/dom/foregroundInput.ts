import {
  admitsShortcutEvent,
  admitsShortcutTarget,
  capturePressGuard,
  type PressGuard,
  type ShortcutEventOptions,
  type ShortcutTargetEvent,
  type ShortcutTargetOptions,
  TEXT_ENTRY_RULES,
} from "../../../input/index.ts";
import {
  foregroundDirection,
  foregroundKeyAction,
  scrollsFocused,
  stepFocus,
} from "../../../ui/focusKeys.ts";
import type { HoldAction } from "../../input/dom/index.ts";
import {
  FOCUSABLE_SELECTOR,
  focusTarget,
  recordInputModality,
  trackInputModality,
} from "./focusModality.ts";

export type ForegroundAction = Readonly<
  Pick<HoldAction, "element" | "available" | "activate" | "beginPressFeedback">
> & {
  // Supply a stable logical identity when resolve recreates the activation closure.
  readonly identity?: unknown;
  // A native button already wired to the same action through its guarded click handler.
  readonly native?: true;
};

export interface ForegroundSurface {
  readonly root: HTMLElement;
  // Layer order is page, modal, recovery, crash. Later registrations win within a layer.
  readonly layer?: "page" | "modal" | "recovery" | "crash";
  readonly guard?: PressGuard;
  // Override visibility-based participation, for example while an isolated modal is invalid.
  readonly active?: () => boolean;
  // A foreground surface can block input while its actions are unready.
  readonly ready?: () => boolean;
  // Let Escape go below an actionless, ready and unblocked surface. Other keys stay scoped.
  readonly escape?: "pass-through";
  readonly targets?: () => readonly HTMLElement[];
  // Elements outside root that belong to the surface, such as a modal card's live elements.
  readonly live?: readonly HTMLElement[];
  // Explicitly preserves a caller control's native or target-owned key handling.
  readonly preserveKey?: (event: KeyboardEvent) => boolean;
  // Modal Tab trap in its existing order. Pages leave Tab to the browser.
  readonly tabTargets?: () => readonly HTMLElement[];
  // Resolve admitted actions from focused controls or pointer targets at dispatch.
  readonly resolve?: (target: EventTarget) => ForegroundAction | null | undefined;
  // When supplied, exclusively resolves key actions. Pointer actions still use resolve.
  readonly resolveKey?: ForegroundSurface["resolve"];
  // Only supply a dialogue's existing Skip action.
  readonly skip?: () => ForegroundAction | null | undefined;
  readonly dismiss?: () => ForegroundAction | null | undefined;
}

type ForegroundSemanticKey = Readonly<Pick<KeyboardEvent, "code" | "key" | "shiftKey">>;

export interface ForegroundInputOptions {
  // Replaces logical press aliases while keeping native Enter and Space and the navigation map.
  // A classified semantic press can use Shift. Other modifiers and input guards still apply.
  readonly classifySemanticKey?: (key: ForegroundSemanticKey) => "press" | undefined;
  // Read the game's currently available Pause/Menu entry only when there is no foreground.
  readonly gameEscape?: () => (() => void) | undefined;
}

export interface ForegroundInput {
  // Remove the registration on close. The router keeps ownership of an in-flight press.
  // Never calls the surface's callbacks during register: the surface joins at the next microtask
  // or the next key or pointer event, whichever comes first.
  register(surface: ForegroundSurface): () => void;
  dispose(): void;
}

export interface ForegroundInputBinding extends ForegroundInput {
  // Notify the router after a scope or readiness change outside register/unregister.
  refresh(): void;
}

// The least time a keyboard activation shows its press cue, the standard press dip a pointer press
// shows, so a quick key or an action that moves the focus still shows it.
export const KEY_PRESS_CUE_MS = 100;

const PRIORITY = { crash: 3, modal: 1, page: 0, recovery: 2 };
const UNAVAILABLE = '[hidden], [inert], [data-ui-pending], [aria-disabled="true" i]';
const KEY_EVENTS = ["keydown", "keypress", "keyup"] as const;
const SECONDARY_SLOP_PX = 8;
const always = () => true;

// Event admission. Shift passes only with Tab unless a classified alias admits it.
const UNSHIFTED: ShortcutEventOptions = { shift: "tab" };
// Modifiers and composition only, for a key or press the router already owns.
const MODIFIERS: ShortcutEventOptions = {
  defaultPrevented: "admit",
  keyCode229: "admit",
  shift: "tab",
};
const NATIVE_PHASE: ShortcutEventOptions = { ...MODIFIERS, repeat: "reject" };
// A slider steps with the horizontal keys, the arrows and A, H, D and L by their physical position.
// Up and down keys move focus off it.
const sliderOwns = ({ code, key }: { readonly code?: string; readonly key?: string }) => {
  const direction = foregroundDirection(code ?? "") ?? foregroundDirection(key ?? "");
  return direction === "left" || direction === "right";
};

const notTab = ({ key }: ShortcutTargetEvent) => key !== "Tab";
// Controls that keep their own keys: editors for all but Tab, where the nearest element with a
// contenteditable attribute decides as in shortcut admission, sliders for horizontal keys, and summaries
// and links for their native confirmation.
const NATIVE_TARGETS: ShortcutTargetOptions = {
  contentEditable: "admit",
  rules: [
    ...TEXT_ENTRY_RULES.map((rule) => ({ ...rule, keys: notTab })),
    { keys: notTab, selector: '[role="textbox"]' },
    { keys: sliderOwns, selector: '[role="slider"]' },
    {
      keys: ({ key }) => key === "Enter" || key === " " || key === "Spacebar",
      selector: "summary, a[href]",
    },
  ],
};
// Text entry for a secondary press, with the same nearest-contenteditable decision.
const TEXT_ENTRY_TARGETS: ShortcutTargetOptions = { contentEditable: "admit" };

// The press paint of one admitted key: its release, and the timer that runs for KEY_PRESS_CUE_MS
// from the paint. A settling cue ends when the timer does.
interface KeyCue {
  readonly end: () => void;
  settling: boolean;
  timer: number | undefined;
}

interface OwnedKey {
  readonly surface?: ForegroundSurface;
  readonly check: () => boolean;
  readonly semanticAlias?: true;
  action?: ForegroundAction;
  cancelled?: true;
  // The press activated, or its native click is due: a release or invalidation settles its cue.
  committed?: true;
  native?: true;
  focus?: Element;
  cue?: KeyCue;
}

interface SecondaryPress {
  readonly down: PointerEvent;
  readonly action: ForegroundAction;
  readonly surface: ForegroundSurface;
  readonly check: () => boolean;
  cancelled: boolean;
  menuHandled: boolean;
}

interface SecondaryRelease {
  readonly up: PointerEvent;
  readonly target: Node | undefined;
  menuPending: boolean;
  auxPending: boolean;
}

function sameAction(captured: ForegroundAction, current: ForegroundAction | undefined): boolean {
  if (current?.element !== captured.element) {
    return false;
  }
  const identity = (action: ForegroundAction) =>
    action.identity === undefined ? action.activate : action.identity;
  return Object.is(identity(captured), identity(current));
}

function consume(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

function visible(element: HTMLElement, view: Window): boolean {
  if (!element.isConnected || element.closest("[hidden], [inert]") !== null) {
    return false;
  }
  const visibility = view.getComputedStyle(element).visibility;
  if (visibility === "hidden" || visibility === "collapse") {
    return false;
  }
  for (let node: HTMLElement | null = element; node !== null; node = node.parentElement) {
    const parent: HTMLElement | null = node.parentElement;
    if (
      (parent?.matches("details:not([open])") &&
        node !== parent.querySelector(":scope > summary")) ||
      view.getComputedStyle(node).display === "none"
    ) {
      return false;
    }
  }
  return true;
}

// One stable router per game document, installed before the game's window capture handlers.
export function bindForegroundInput(
  options: ForegroundInputOptions,
  document: Document,
): ForegroundInputBinding {
  const view = document.defaultView;
  if (view === null) {
    throw new Error("Foreground input requires a document window");
  }
  const surfaces = new Set<ForegroundSurface>();
  // Registered surfaces the router has not queried yet. The Kit never calls a surface's callbacks
  // during its registration, so a caller can register before it declares the state they read.
  const pending = new Set<ForegroundSurface>();
  const ownedKeys = new Map<string, OwnedKey>();
  const cues = new Set<KeyCue>();
  let disposed = false;
  let secondary: SecondaryPress | undefined;
  let released: SecondaryRelease | undefined;
  let releaseTimer: number | undefined;
  trackInputModality(document);

  const top = (passed?: ReadonlySet<ForegroundSurface>) => {
    let best: ForegroundSurface | undefined;
    let priority = -1;
    for (const surface of surfaces) {
      const rank = PRIORITY[surface.layer ?? "page"];
      if (
        rank >= priority &&
        !pending.has(surface) &&
        !passed?.has(surface) &&
        (surface.active?.() ?? visible(surface.root, view))
      ) {
        best = surface;
        priority = rank;
      }
    }
    return best;
  };
  const ready = (surface: ForegroundSurface) =>
    visible(surface.root, view) && surface.ready?.() !== false;
  const capture = (surface: ForegroundSurface, event: Event) =>
    surface.guard === undefined ? always : capturePressGuard(surface.guard, event.timeStamp);
  const inside = (surface: ForegroundSurface, node: unknown): node is Node =>
    node instanceof view.Node &&
    [surface.root, ...(surface.live ?? [])].some((element) => element.contains(node));
  const enabled = (element: HTMLElement) =>
    visible(element, view) &&
    !element.matches(":disabled") &&
    element.closest(UNAVAILABLE) === null;
  const action = (
    surface: ForegroundSurface,
    candidate: ForegroundAction | null | undefined,
    passed?: ReadonlySet<ForegroundSurface>,
  ) =>
    candidate != null &&
    inside(surface, candidate.element) &&
    enabled(candidate.element) &&
    candidate.available() &&
    top(passed) === surface &&
    ready(surface) &&
    inside(surface, candidate.element) &&
    enabled(candidate.element)
      ? candidate
      : undefined;
  const targetAction = (surface: ForegroundSurface, target: Node, resolve = surface.resolve) => {
    const candidate = resolve?.(target);
    return candidate != null && candidate.element.contains(target)
      ? action(surface, candidate)
      : undefined;
  };
  const keyAction = (surface: ForegroundSurface, target: Node) =>
    targetAction(surface, target, surface.resolveKey ?? surface.resolve);
  const native = (surface: ForegroundSurface | undefined, event: KeyboardEvent) => {
    const target = event.composedPath()[0];
    if (!(target instanceof view.Element)) {
      return false;
    }
    const dialog = target.closest("dialog[open]");
    if (dialog !== null && !dialog.contains(surface?.root ?? null)) {
      return true;
    }
    return !admitsShortcutTarget(NATIVE_TARGETS, { code: event.code, key: event.key, target });
  };
  const step = (surface: ForegroundSurface, direction: "next" | "previous", tab: boolean) => {
    const active = document.activeElement;
    const candidates = tab
      ? (surface.tabTargets?.() ?? [])
      : (surface.targets?.() ?? [
          ...surface.root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
          ...(surface.live ?? []).flatMap((element) => [
            ...(element.matches(FOCUSABLE_SELECTOR) ? [element] : []),
            ...element.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
          ]),
        ]);
    const targets = candidates.filter(
      (element) =>
        (tab || inside(surface, element)) &&
        (element.tabIndex >= 0 || element.matches("summary:not([tabindex])")) &&
        !element.matches(":disabled") &&
        element.closest("[data-ui-pending]") === null &&
        visible(element, view),
    );
    const next = stepFocus(
      targets,
      targets.find((target) => target === active),
      direction,
    );
    if (next !== undefined && top() === surface && ready(surface)) {
      focusTarget(next);
    }
  };
  const endCue = (cue: KeyCue) => {
    view.clearTimeout(cue.timer);
    cue.timer = undefined;
    if (cues.delete(cue)) {
      try {
        cue.end();
      } catch (error) {
        view.reportError(error);
      }
    }
  };
  const flushCues = () => {
    for (const cue of [...cues]) {
      endCue(cue);
    }
  };
  // Ends the paint at once: a press that never activated.
  const clearFeedback = (held: OwnedKey) => {
    const { cue } = held;
    delete held.cue;
    if (cue !== undefined) {
      endCue(cue);
    }
  };
  // Releases the paint, which an activated press keeps until it has shown for KEY_PRESS_CUE_MS.
  const releaseFeedback = (held: OwnedKey) => {
    const { cue } = held;
    if (held.committed !== true || cue?.timer === undefined) {
      clearFeedback(held);
      return;
    }
    delete held.cue;
    cue.settling = true;
  };
  const invalidateKey = (held: OwnedKey) => {
    held.cancelled = true;
    delete held.action;
    delete held.focus;
    delete held.native;
    releaseFeedback(held);
  };
  const beginFeedback = (
    held: OwnedKey,
    begin: NonNullable<ForegroundAction["beginPressFeedback"]>,
  ) => {
    try {
      const end = begin();
      if (end !== undefined) {
        const cue: KeyCue = { end, settling: false, timer: undefined };
        cue.timer = view.setTimeout(() => {
          cue.timer = undefined;
          if (cue.settling) {
            endCue(cue);
          }
        }, KEY_PRESS_CUE_MS);
        cues.add(cue);
        held.cue = cue;
      }
    } catch (error) {
      view.reportError(error);
    }
  };
  const currentKeyAction = (held: OwnedKey) => {
    const { action: captured, check, focus = captured?.element, surface } = held;
    if (
      captured === undefined ||
      surface === undefined ||
      focus === undefined ||
      focus !== document.activeElement ||
      top() !== surface ||
      !check() ||
      !captured.available()
    ) {
      return undefined;
    }
    const current = keyAction(surface, focus);
    return current?.native === captured.native &&
      sameAction(captured, current) &&
      held.action === captured &&
      focus === document.activeElement &&
      check()
      ? current
      : undefined;
  };
  const nativePhase = (held: OwnedKey, event: KeyboardEvent) =>
    held.native === true &&
    admitsShortcutEvent(NATIVE_PHASE, event) &&
    held.action?.element === event.composedPath()[0] &&
    currentKeyAction(held) !== undefined;

  const invalidateCovered = () => {
    if (secondary === undefined && ownedKeys.size === 0) {
      return;
    }
    const surface = top();
    if (secondary !== undefined && secondary.surface !== surface) {
      secondary.cancelled = true;
    }
    for (const key of ownedKeys.values()) {
      if (key.surface !== surface) {
        invalidateKey(key);
      }
    }
  };
  // Pending surfaces join the queries: a press held under one that covers it loses its action.
  const settle = () => {
    if (pending.size > 0) {
      pending.clear();
      invalidateCovered();
    }
  };

  const escape = (event: KeyboardEvent, id: string) => {
    const passed = new Set<ForegroundSurface>();
    const own = () => {
      ownedKeys.set(id, { check: always });
      recordInputModality(document, "keyboard");
      consume(event);
    };
    let surface = top(passed);
    while (surface !== undefined) {
      const check = capture(surface, event);
      if (event.repeat || !ready(surface) || !check()) {
        own();
        return;
      }
      const skip = action(surface, surface.skip?.(), passed);
      const admitted =
        top(passed) === surface
          ? (skip ?? action(surface, surface.dismiss?.(), passed))
          : undefined;
      if (
        admitted !== undefined ||
        surface.escape !== "pass-through" ||
        top(passed) !== surface ||
        !check()
      ) {
        own();
        if (admitted !== undefined && top(passed) === surface && check()) {
          admitted.activate();
        }
        return;
      }
      passed.add(surface);
      surface = top(passed);
    }
    const fallback = !event.repeat ? options.gameEscape?.() : undefined;
    if (fallback !== undefined) {
      own();
      fallback();
    }
  };

  const onKey = (event: KeyboardEvent) => {
    settle();
    const key = event.key === "Spacebar" ? " " : event.key.toLowerCase();
    const id = event.code && event.code !== "Unidentified" ? event.code : key;
    const held = ownedKeys.get(id);
    if (event.type !== "keydown") {
      if (held !== undefined) {
        if (event.type === "keyup") {
          // The release of a native Space press that is still showing its cue activates it.
          if (held.native === true && held.cue?.timer !== undefined && nativePhase(held, event)) {
            held.committed = true;
          }
          // Leave the key reachable while releasing paint so a reentrant invalidation can find it.
          releaseFeedback(held);
        }
        const native = nativePhase(held, event) && ownedKeys.get(id) === held;
        if (event.type === "keyup" && ownedKeys.get(id) === held) {
          ownedKeys.delete(id);
        }
        if (native && held.native !== undefined) {
          event.stopImmediatePropagation();
        } else {
          if (!event.repeat && (held.native || event.type === "keyup")) {
            invalidateKey(held);
          }
          consume(event);
        }
      }
      return;
    }
    const nativeConfirm = key === "enter" || key === " ";
    const tab = event.key === "Tab";
    const reserved =
      nativeConfirm || tab || event.key === "Escape" || event.key.startsWith("Arrow");
    const classify = options.classifySemanticKey;
    const semanticAlias =
      !reserved &&
      (event.repeat && held !== undefined
        ? held.semanticAlias === true
        : admitsShortcutEvent({}, event) && classify?.(event) === "press");
    const logical = foregroundKeyAction(event.key, event.shiftKey);
    const input = semanticAlias
      ? "press"
      : classify !== undefined && !nativeConfirm && logical === "press"
        ? undefined
        : logical;
    // A held focus-move key's repeats take the same route as a fresh press, so each one moves
    // the focus again. Activation and close keys act once per press.
    const move = input === "next" || input === "previous";
    if (event.repeat && held !== undefined && !move) {
      consume(event);
      return;
    }
    ownedKeys.delete(id);
    if (held !== undefined) {
      releaseFeedback(held);
    }
    if (input === undefined || !admitsShortcutEvent(semanticAlias ? {} : UNSHIFTED, event)) {
      return;
    }
    const surface = top();
    const target = event.composedPath()[0];
    // Up and Down scroll a focused scroller, as the browser does.
    if (
      native(surface, event) ||
      surface?.preserveKey?.(event) === true ||
      scrollsFocused(event.key, target instanceof view.Element ? target : null)
    ) {
      return;
    }
    if (input === "close") {
      escape(event, id);
      return;
    }
    if (surface === undefined) {
      return;
    }
    if (tab && surface.tabTargets === undefined) {
      return;
    }

    recordInputModality(document, "keyboard");
    event.stopImmediatePropagation();
    if (event.repeat && !move) {
      event.preventDefault();
      ownedKeys.set(id, { check: () => false });
      return;
    }
    const check = capture(surface, event);
    const press: OwnedKey = {
      check,
      ...(semanticAlias ? { semanticAlias: true } : {}),
      surface,
    };
    ownedKeys.set(id, press);
    if (!ready(surface) || !check()) {
      event.preventDefault();
      return;
    }
    if (input === "press") {
      const active = document.activeElement;
      const admitted =
        inside(surface, active) && inside(surface, target) ? keyAction(surface, active) : undefined;
      if (
        admitted?.native === true &&
        admitted.element instanceof view.HTMLButtonElement &&
        admitted.element === active &&
        active === document.activeElement &&
        admitted.element === target &&
        nativeConfirm &&
        check() &&
        !press.cancelled &&
        ownedKeys.get(id) === press
      ) {
        press.action = admitted;
        press.native = true;
        if (admitted.beginPressFeedback !== undefined) {
          beginFeedback(press, admitted.beginPressFeedback);
          if (!nativePhase(press, event) || ownedKeys.get(id) !== press) {
            event.preventDefault();
            invalidateKey(press);
          } else if (key === "enter") {
            // Enter's native click follows this keydown.
            press.committed = true;
          }
        }
        return;
      }
      event.preventDefault();
      if (
        admitted === undefined ||
        !check() ||
        ((semanticAlias || surface.resolveKey !== undefined) &&
          (press.cancelled || active !== document.activeElement || ownedKeys.get(id) !== press))
      ) {
        return;
      }
      if (admitted.beginPressFeedback === undefined) {
        admitted.activate();
        return;
      }
      if (active === null || active !== document.activeElement || ownedKeys.get(id) !== press) {
        return;
      }
      press.action = admitted;
      press.focus = active;
      beginFeedback(press, admitted.beginPressFeedback);
      const current = currentKeyAction(press);
      if (current === undefined || ownedKeys.get(id) !== press) {
        invalidateKey(press);
        return;
      }
      press.committed = true;
      try {
        current.activate();
      } finally {
        if (
          ownedKeys.get(id) === press &&
          press.action !== undefined &&
          currentKeyAction(press) === undefined
        ) {
          invalidateKey(press);
        }
      }
      return;
    }
    event.preventDefault();
    step(surface, input, tab);
  };

  const clearRelease = () => {
    view.clearTimeout(releaseTimer);
    releaseTimer = undefined;
    released = undefined;
  };
  const samePointer = (origin: PointerEvent, event: PointerEvent) =>
    origin.pointerId === event.pointerId && origin.pointerType === event.pointerType;
  const travelled = (origin: PointerEvent, event: MouseEvent) =>
    Math.hypot(event.clientX - origin.clientX, event.clientY - origin.clientY);
  const eventNode = (event: Event) => {
    const target = event.composedPath()[0];
    return target instanceof view.Node ? target : undefined;
  };
  const currentSecondary = (press: SecondaryPress, target: Node | undefined) => {
    const { action: captured, check, surface } = press;
    if (
      press.cancelled ||
      target === undefined ||
      !inside(surface, target) ||
      top() !== surface ||
      !ready(surface) ||
      !check() ||
      !captured.available()
    ) {
      return undefined;
    }
    const current = targetAction(surface, target);
    return sameAction(captured, current) && !press.cancelled && check() ? current : undefined;
  };
  const onPointerDown = (event: PointerEvent) => {
    settle();
    clearRelease();
    const secondaryButton =
      event.button === 2 && (event.pointerType === "mouse" || event.pointerType === "pen");
    if (secondaryButton || (secondary !== undefined && samePointer(secondary.down, event))) {
      secondary = undefined;
    }
    if (!secondaryButton || !event.isPrimary || !admitsShortcutEvent(UNSHIFTED, event)) {
      return;
    }
    const surface = top();
    const target = eventNode(event);
    if (
      surface === undefined ||
      !ready(surface) ||
      !inside(surface, target) ||
      !admitsShortcutTarget(TEXT_ENTRY_TARGETS, { target })
    ) {
      return;
    }
    const check = capture(surface, event);
    const admitted = check() ? targetAction(surface, target) : undefined;
    if (admitted !== undefined && check()) {
      secondary = {
        action: admitted,
        cancelled: false,
        check,
        down: event,
        menuHandled: false,
        surface,
      };
      recordInputModality(document, "pointer");
      event.stopImmediatePropagation();
    }
  };
  const onPointerMove = (event: PointerEvent) => {
    settle();
    const press = secondary;
    if (
      press !== undefined &&
      samePointer(press.down, event) &&
      (event.buttons !== 2 ||
        travelled(press.down, event) > SECONDARY_SLOP_PX ||
        top() !== press.surface ||
        !press.check())
    ) {
      press.cancelled = true;
    }
  };
  const onDragStart = () => {
    if (secondary !== undefined) {
      secondary.cancelled = true;
    }
  };
  const onPointerEnd = (event: PointerEvent) => {
    settle();
    const press = secondary;
    if (press === undefined || !samePointer(press.down, event)) {
      return;
    }
    if (event.type !== "pointerup") {
      secondary = undefined;
      return;
    }
    if (event.button !== 2) {
      secondary = undefined;
      return;
    }
    const target = eventNode(event);
    // Pen may implicitly capture the pointer. Use the physical hit for a trusted release.
    const hit = event.isTrusted ? document.elementFromPoint(event.clientX, event.clientY) : target;
    const admitted =
      !admitsShortcutEvent(UNSHIFTED, event) || travelled(press.down, event) > SECONDARY_SLOP_PX
        ? undefined
        : currentSecondary(press, hit ?? undefined);
    secondary = undefined;
    event.stopImmediatePropagation();
    released = {
      auxPending: true,
      menuPending: admitted !== undefined && !press.menuHandled,
      target,
      up: event,
    };
    releaseTimer = view.setTimeout(clearRelease, 0);
    if (admitted !== undefined) {
      event.preventDefault();
      admitted.activate();
    }
  };
  const matchesMouse = (origin: PointerEvent, event: MouseEvent, target: Node | undefined) =>
    travelled(origin, event) === 0 &&
    (event instanceof view.PointerEvent
      ? samePointer(origin, event)
      : target !== undefined && eventNode(event) === target);
  const onSecondaryMouse = (event: MouseEvent) => {
    settle();
    const press = secondary;
    if (event.button !== 2 || !admitsShortcutEvent(MODIFIERS, event)) {
      if (press !== undefined && event.type === "mousedown" && (event.buttons & 2) !== 0) {
        press.cancelled = true;
      }
      return;
    }
    if (press !== undefined && event.type === "mouseup") {
      // A chord can release button 2 without pointerup. Let the other button's own events through.
      secondary = undefined;
      return;
    }
    if (press !== undefined && (event.type === "mousedown" || event.type === "contextmenu")) {
      const target = eventNode(event);
      if (
        travelled(press.down, event) <= SECONDARY_SLOP_PX &&
        (event instanceof view.PointerEvent
          ? samePointer(press.down, event)
          : event.buttons === 2 && target !== undefined && press.action.element.contains(target))
      ) {
        if (event.type === "mousedown") {
          event.stopImmediatePropagation();
        } else if (
          !event.defaultPrevented &&
          event.cancelable &&
          !press.menuHandled &&
          currentSecondary(press, target) !== undefined
        ) {
          // Some browsers dispatch the menu before pointerup. Reserve it now and commit only on up.
          press.menuHandled = true;
          consume(event);
        } else if (!press.menuHandled) {
          press.cancelled = true;
        }
      }
      return;
    }
    const release = released;
    // Chromium gives synchronously generated mouse events the pointerup timestamp. The fallback
    // also requires the original event target when it has no pointer identity.
    if (
      release === undefined ||
      event.timeStamp !== release.up.timeStamp ||
      !matchesMouse(release.up, event, release.target)
    ) {
      return;
    }
    if (event.type === "contextmenu" && release.menuPending) {
      release.menuPending = false;
      consume(event);
    } else if (event.type === "auxclick" && release.auxPending) {
      release.auxPending = false;
      consume(event);
    } else if (event.type === "mouseup") {
      event.stopImmediatePropagation();
    }
  };
  const invalidateActions = () => {
    for (const key of ownedKeys.values()) {
      invalidateKey(key);
    }
  };
  // Window blur and disposal end every cue at once, a settling one included.
  const clear = () => {
    invalidateActions();
    ownedKeys.clear();
    flushCues();
    secondary = undefined;
    clearRelease();
  };
  const refresh = () => {
    for (const key of ownedKeys.values()) {
      if (
        key.action !== undefined &&
        (key.action.beginPressFeedback !== undefined || key.surface?.resolveKey !== undefined) &&
        (key.surface === undefined || !ready(key.surface) || currentKeyAction(key) === undefined)
      ) {
        invalidateKey(key);
      }
    }
  };
  const onFocusOut = (event: FocusEvent) => {
    for (const key of ownedKeys.values()) {
      if (
        key.action?.beginPressFeedback !== undefined &&
        (key.focus ?? key.action.element) === event.target
      ) {
        invalidateKey(key);
      }
    }
  };
  const onVisibility = () => {
    if (document.hidden) {
      for (const key of ownedKeys.values()) {
        if (key.action?.beginPressFeedback !== undefined) {
          invalidateKey(key);
        }
      }
      flushCues();
    }
  };
  const secondaryTypes = ["mousedown", "mouseup", "auxclick", "contextmenu"] as const;
  for (const type of KEY_EVENTS) {
    view.addEventListener(type, onKey, true);
  }
  for (const type of secondaryTypes) {
    view.addEventListener(type, onSecondaryMouse, true);
  }
  view.addEventListener("pointerdown", onPointerDown, true);
  view.addEventListener("pointermove", onPointerMove, true);
  view.addEventListener("pointerup", onPointerEnd, true);
  view.addEventListener("pointercancel", onPointerEnd, true);
  view.addEventListener("lostpointercapture", onPointerEnd, true);
  view.addEventListener("dragstart", onDragStart, true);
  view.addEventListener("focusin", invalidateActions, true);
  view.addEventListener("focusout", onFocusOut, true);
  view.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", onVisibility);

  return {
    dispose() {
      disposed = true;
      surfaces.clear();
      pending.clear();
      clear();
      for (const type of KEY_EVENTS) {
        view.removeEventListener(type, onKey, true);
      }
      for (const type of secondaryTypes) {
        view.removeEventListener(type, onSecondaryMouse, true);
      }
      view.removeEventListener("pointerdown", onPointerDown, true);
      view.removeEventListener("pointermove", onPointerMove, true);
      view.removeEventListener("pointerup", onPointerEnd, true);
      view.removeEventListener("pointercancel", onPointerEnd, true);
      view.removeEventListener("lostpointercapture", onPointerEnd, true);
      view.removeEventListener("dragstart", onDragStart, true);
      view.removeEventListener("focusin", invalidateActions, true);
      view.removeEventListener("focusout", onFocusOut, true);
      view.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", onVisibility);
    },
    refresh,
    register(surface) {
      if (disposed) {
        throw new RangeError("Foreground surface registered on a disposed router");
      }
      if (surface.root.ownerDocument !== document) {
        throw new RangeError("Foreground surface root belongs to another document's router");
      }
      if (surfaces.has(surface)) {
        throw new RangeError("Foreground surface is already registered");
      }
      surfaces.add(surface);
      pending.add(surface);
      // A promise job, not view.queueMicrotask, so a window without that member still joins.
      void Promise.resolve().then(settle);
      let registered = true;
      return () => {
        if (registered) {
          registered = false;
          // A surface removed before it joined still interrupts the presses it covered.
          if (pending.delete(surface)) {
            invalidateCovered();
          }
          surfaces.delete(surface);
          invalidateCovered();
        }
      };
    },
  };
}
