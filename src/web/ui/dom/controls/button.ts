import type { HoldRule } from "../../../../input/index.ts";
import type { ButtonMetrics, ButtonRole } from "../../../../ui/actions/buttonLayout.ts";
import {
  type ControlAvailability,
  type ControlPresentation,
  controlPresentation,
} from "../../../../ui/controlPresentation.ts";
import type { HoldAction } from "../../../input/dom/index.ts";
import type { ForegroundAction } from "../foregroundInput.ts";
import { createNativeButton } from "../nativeButton.ts";
import { type RefusalCue, refuse, refusing } from "../refusalCue.ts";
import {
  type ButtonFrameContext,
  type ButtonGroupContext,
  setButtonFrame,
  setButtonRole,
  setButtonSize,
} from "./buttonLayout.ts";

// How a refused control plays its refusal: the kit cue, which a further refusal leaves playing, or
// the game's own refuse, in the kit refuse's argument order, which owns its replay and stopping.
// reducedMotion() is read at each refusal. Control is the refused control's element: a button's, or
// a slider row's.
export type ButtonRefusal<Control extends HTMLElement = HTMLButtonElement> =
  | {
      readonly cue: RefusalCue;
      readonly reducedMotion: () => boolean;
      readonly refuse?: never;
    }
  | {
      readonly refuse: (reducedMotion: boolean, control: Control) => void;
      readonly reducedMotion: () => boolean;
      readonly cue?: never;
    };

// Plays refusal on control: the game's refuse, or the kit cue unless it already plays there.
export function refuseButton<Control extends HTMLElement>(
  refusal: ButtonRefusal<Control>,
  control: Control,
): void {
  if (refusal.refuse !== undefined) {
    refusal.refuse(refusal.reducedMotion(), control);
  } else if (!refusing(control)) {
    refuse(refusal.cue, refusal.reducedMotion(), control);
  }
}

export type ButtonContent =
  | { readonly kind: "text"; readonly label: string }
  | { readonly kind: "icon"; readonly name: string; readonly icon?: Element }
  // Caller-owned noninteractive nodes that supply the native name. Mark decorative nodes as such.
  | { readonly kind: "compound"; readonly children: readonly (Element | Text)[] };

export interface ButtonAppearance {
  readonly className?: string;
  readonly face?: { readonly className?: string };
  readonly contentClassName?: string;
  readonly role?: ButtonRole;
  readonly layout?:
    | "caller"
    | {
        readonly size?: {
          readonly tokens: Readonly<Record<string, ButtonMetrics>>;
          readonly selection: string | ButtonGroupContext;
        };
        readonly frame?: ButtonFrameContext;
      };
}

export interface ButtonState {
  // A refused button stays focusable and in the Tab order with no description, and refuses
  // Enter, Space and pointer presses through refusal.
  readonly availability?:
    | ControlAvailability
    | { readonly kind: "disabled" }
    | { readonly kind: "pointer-refusal" }
    | { readonly kind: "refused" };
  readonly selected?: boolean;
  readonly toggled?: boolean;
}

type ButtonAction = Pick<HoldAction, "activate" | "hold" | "identity">;

export interface ButtonOptions {
  readonly content: ButtonContent;
  readonly appearance?: ButtonAppearance;
  readonly rule: HoldRule;
  // Runs in native click capture. A false result consumes the click before activation or refusal.
  readonly admitNativeClick?: (event: MouseEvent, element: HTMLButtonElement) => boolean;
  // Let the existing input routers paint only a press they admitted for this action.
  readonly pressFeedback?: "owned";
  // Read the current semantic action at dispatch. Change identity when repurposing the button.
  readonly getAction: (element: HTMLButtonElement) => ButtonAction | null;
  // The initial read receives the detached button. Refresh after later state changes.
  readonly getState?: (element: HTMLButtonElement) => ButtonState;
  readonly reason?: HTMLElement;
  readonly onUnavailable?: (reason: string) => void;
  // Only a pointer-owned action or a native pointer click may give this feedback.
  readonly onPointerRefusal?: () => void;
  // Plays on each press of a refused button under a current action. Without it the press does
  // nothing.
  readonly refusal?: ButtonRefusal;
}

export interface ButtonView {
  readonly element: HTMLButtonElement;
  readonly face: HTMLElement;
  setContent(content: ButtonContent): void;
  refresh(): void;
  setPressed(pressed: boolean): void;
  // Return this from the caller's existing root resolver. Null excludes the button.
  holdAction(): HoldAction | null;
  foregroundAction(): ForegroundAction | null;
  dispose(): void;
}

function updateContent(content: ButtonContent, slot: HTMLElement, element: HTMLButtonElement) {
  if (content.kind !== "compound") {
    const name = content.kind === "text" ? content.label : content.name;
    if (name.trim() === "") {
      throw new RangeError("A standard button requires a nonempty accessible name");
    }
  }
  if (content.kind === "icon") {
    element.setAttribute("aria-label", content.name);
    slot.setAttribute("aria-hidden", "true");
    slot.classList.remove("ui-control-label");
    slot.replaceChildren(...(content.icon === undefined ? [] : [content.icon]));
    return;
  }
  if (content.kind === "text") {
    slot.textContent = content.label;
  } else {
    slot.replaceChildren(...content.children);
  }
  element.removeAttribute("aria-label");
  slot.removeAttribute("aria-hidden");
  slot.classList.toggle("ui-control-label", content.kind === "text");
}

// Content lives inside one native action. Keep form and continuous controls on their own paths.
// The caller owns placement, skin and the delegated root guard.
export function createButton(document: Document, options: ButtonOptions): ButtonView {
  const { appearance, rule } = options;
  const { holdMs, slopPx } = rule;
  if (!Number.isFinite(holdMs) || holdMs < 0 || Number.isNaN(slopPx) || slopPx < 0) {
    throw new RangeError("Hold duration must be finite and nonnegative; slop must be nonnegative");
  }
  const element = createNativeButton(document);
  element.className = appearance?.className ?? "";
  element.classList.add("ui-standard-button");
  const face = appearance?.face === undefined ? element : document.createElement("span");
  if (face !== element) {
    face.className = appearance?.face?.className ?? "";
    element.append(face);
  }
  face.classList.add("ui-button-face");
  const slot = document.createElement("span");
  slot.className = appearance?.contentClassName ?? "";
  face.append(slot);
  updateContent(options.content, slot, element);
  if (appearance?.layout !== "caller") {
    face.classList.add("ui-control-button");
    const { frame, size } = appearance?.layout ?? {};
    if (size !== undefined) {
      setButtonSize(size.tokens, size.selection, face);
    }
    if (frame !== undefined) {
      setButtonFrame(frame, face);
    }
  }
  if (appearance?.role !== undefined) {
    setButtonRole(appearance.role, element);
  }
  const ownedFeedback = options.pressFeedback === "owned";
  if (ownedFeedback) {
    element.setAttribute("data-ui-press-feedback", "owned");
  }
  let disposed = false;
  let manualPressed = false;
  let pressedIdentity: unknown;
  const presses = new Set<symbol>();
  const paintPressed = () =>
    element.toggleAttribute("data-ui-pressed", manualPressed || presses.size > 0);
  const clearOwnedPresses = () => {
    if (presses.size > 0) {
      presses.clear();
      pressedIdentity = undefined;
      paintPressed();
    }
  };
  let previousTabIndex: string | null | undefined;
  const syncTabIndex = (pointerRefusal: boolean) => {
    const tabIndex = element.getAttribute("tabindex");
    if (pointerRefusal) {
      if (previousTabIndex === undefined || tabIndex !== "-1") {
        previousTabIndex = tabIndex;
        element.tabIndex = -1;
      }
    } else if (previousTabIndex !== undefined) {
      if (tabIndex === "-1") {
        if (previousTabIndex === null) {
          element.removeAttribute("tabindex");
        } else {
          element.setAttribute("tabindex", previousTabIndex);
        }
      }
      previousTabIndex = undefined;
    }
  };
  const refresh = (): ControlPresentation & {
    readonly pointerRefusal: boolean;
    readonly refused: boolean;
  } => {
    const {
      availability = { kind: "available" },
      selected,
      toggled,
    } = options.getState?.(element) ?? {};
    const disabled = availability.kind === "disabled";
    const pointerRefusal = availability.kind === "pointer-refusal";
    const refused = availability.kind === "refused";
    const state: ControlPresentation =
      disabled || pointerRefusal || refused
        ? { executable: false, visible: true }
        : controlPresentation(availability);
    element.hidden = !state.visible;
    element.disabled = disabled;
    syncTabIndex(pointerRefusal);
    element.toggleAttribute("data-ui-selected", selected === true);
    if (toggled === undefined) {
      element.removeAttribute("aria-pressed");
    } else {
      element.setAttribute("aria-pressed", String(toggled));
    }
    if (pointerRefusal || refused || state.reason !== undefined) {
      element.setAttribute("aria-disabled", "true");
    } else {
      element.removeAttribute("aria-disabled");
    }
    if (state.reason === undefined) {
      element.removeAttribute("aria-description");
    } else {
      element.setAttribute("aria-description", state.reason);
    }
    const reason = options.reason;
    if (reason !== undefined) {
      const text = state.reason ?? "";
      if (reason.textContent !== text) {
        reason.textContent = text;
      }
      reason.hidden = state.reason === undefined;
    }
    if (!state.executable) {
      clearOwnedPresses();
    }
    return { ...state, pointerRefusal, refused };
  };
  const admitted = () =>
    !disposed &&
    element.isConnected &&
    !element.matches(":disabled") &&
    element.closest("[inert], [hidden]") === null &&
    !element.parentElement?.closest('[aria-disabled="true" i]');
  const identity = (action: ButtonAction) =>
    action.identity === undefined ? element : action.identity;
  const current = () => {
    const state = refresh();
    if (!admitted()) {
      clearOwnedPresses();
      return null;
    }
    const action = options.getAction(element);
    if (presses.size > 0 && (action === null || !Object.is(identity(action), pressedIdentity))) {
      clearOwnedPresses();
    }
    return disposed ? null : { ...state, action };
  };
  const sameAction = (expected: unknown) => {
    const state = disposed ? null : current();
    if (state === null || state.action === null || !Object.is(identity(state.action), expected)) {
      return null;
    }
    return state;
  };
  const beginPressFeedback = (expected: unknown) => {
    if (sameAction(expected)?.executable !== true) {
      return undefined;
    }
    const token = Symbol("owned button press");
    pressedIdentity = expected;
    presses.add(token);
    paintPressed();
    return () => {
      if (presses.delete(token)) {
        if (presses.size === 0) {
          pressedIdentity = undefined;
        }
        paintPressed();
      }
    };
  };
  type Current = NonNullable<ReturnType<typeof current>>;
  const canDispatch = (state: Current) =>
    state.executable ||
    (state.refused
      ? options.refusal !== undefined
      : state.pointerRefusal
        ? options.onPointerRefusal !== undefined
        : state.reason !== undefined && options.onUnavailable !== undefined);
  const dispatch = (hold: boolean, pointer: boolean, state: Current) => {
    if (state.refused) {
      if (state.action !== null && options.refusal !== undefined) {
        refuseButton(options.refusal, element);
      }
    } else if (state.pointerRefusal) {
      if (pointer && state.action !== null) {
        options.onPointerRefusal?.();
      }
    } else if (!state.executable && state.reason !== undefined) {
      options.onUnavailable?.(state.reason);
    } else if (state.executable && state.action !== null) {
      (hold ? (state.action.hold ?? state.action.activate) : state.action.activate)();
    }
  };
  const stopClick = (event: MouseEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const onClick = (event: MouseEvent) => {
    let state: ReturnType<typeof current>;
    try {
      state = current();
      const admit = options.admitNativeClick;
      if (state !== null && admit !== undefined) {
        const expected = state.action === null ? undefined : identity(state.action);
        if (!admit(event, element) || event.defaultPrevented || !admitted()) {
          stopClick(event);
          return;
        }
        // The caller can synchronously cancel or replace the action while admitting the click.
        state = current();
        const action = state?.action;
        if (!Object.is(action == null ? undefined : identity(action), expected)) {
          stopClick(event);
          return;
        }
      }
    } catch (error) {
      stopClick(event);
      throw error;
    }
    if (state?.executable !== true || state.action === null) {
      stopClick(event);
    }
    if (state !== null) {
      dispatch(false, event.detail > 0, state);
    }
  };
  refresh();
  element.addEventListener("click", onClick, true);
  return {
    dispose() {
      disposed = true;
      presses.clear();
      pressedIdentity = undefined;
      syncTabIndex(false);
      element.removeAttribute("data-ui-pressed");
      element.removeEventListener("click", onClick, true);
    },
    element,
    face,
    foregroundAction() {
      const state = disposed ? null : current();
      if (state?.executable !== true || state.action === null) {
        return null;
      }
      const expected = identity(state.action);
      return {
        activate: () => {
          const next = sameAction(expected);
          if (next?.executable) {
            dispatch(false, false, next);
          }
        },
        available: () => sameAction(expected)?.executable === true,
        ...(ownedFeedback ? { beginPressFeedback: () => beginPressFeedback(expected) } : {}),
        element,
        identity: expected,
        native: true,
      };
    },
    holdAction() {
      if (disposed) {
        return null;
      }
      const state = current();
      if (state === null || state.action === null || !canDispatch(state)) {
        return null;
      }
      const feedback =
        options.onUnavailable !== undefined ||
        options.onPointerRefusal !== undefined ||
        options.refusal !== undefined;
      const expected = identity(state.action);
      const invoke = (hold: boolean) => {
        const next = sameAction(expected);
        if (next !== null) {
          dispatch(hold, true, next);
        }
      };
      return {
        activate: () => invoke(false),
        available: () => {
          const next = sameAction(expected);
          return next !== null && canDispatch(next);
        },
        ...(ownedFeedback && state.executable
          ? { beginPressFeedback: () => beginPressFeedback(expected) }
          : {}),
        element,
        hold: () => invoke(true),
        identity: expected,
        ...(feedback ? { ownAriaDisabled: "refusal-feedback" as const } : {}),
        rule,
      };
    },
    refresh() {
      if (!disposed) {
        if (presses.size > 0) {
          current();
        } else {
          refresh();
        }
      }
    },
    setContent(content) {
      if (!disposed) {
        updateContent(content, slot, element);
      }
    },
    setPressed(pressed) {
      if (!disposed) {
        manualPressed = pressed;
        paintPressed();
      }
    },
  };
}
