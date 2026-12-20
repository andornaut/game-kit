import {
  capturePressGuard,
  followOnePress,
  type OutsidePress,
  outsidePressMove,
  type PressGuard,
  pressGuardPassed,
} from "../../../input/index.ts";
import { readUnit } from "./viewUnits.ts";

// The press guard types, defined in input/pressGuard, stay part of this module's exports.
export type { PressGate, PressGuard } from "../../../input/index.ts";

// DOM presses under the modal input gate (input/modalInput): a press captures the gate on its
// pointerdown and its click checks that capture, so a gesture never crosses a modal-stack change.
// Only the first pointer down is followed until it lifts (input/onePress). A view that breaks into
// play can refuse presses until guardMs after it is first drawn (input/tapGuard). A click with no
// pointer behind it (Enter or Space, or element.click()) needs only the gate to accept it then.

interface FollowedPress {
  down(event: PointerEvent): void;
  move?(event: PointerEvent): void;
  // Called for the followed pointer's pointerup and pointercancel, and with followed false for
  // any other pointer's.
  up(event: PointerEvent, followed: boolean): void;
}

// Follows one pointer from a pointerdown on element, seen before any listener under it. Lifts are
// read on the whole document, so a pointer released elsewhere never holds the press.
function followFirstPointer(handlers: FollowedPress, element: HTMLElement): () => void {
  const document = element.ownerDocument;
  const down = new Set<number>();
  let owner: number | undefined;
  const step = (phase: "cancel" | "down" | "move" | "up", event: PointerEvent) => {
    const next = followOnePress(
      owner !== undefined && down.has(owner),
      phase,
      event.pointerId,
      owner,
    );
    owner = next.owner;
    return next.handle;
  };
  const onDown = (event: PointerEvent) => {
    down.add(event.pointerId);
    if (step("down", event)) {
      handlers.down(event);
    }
  };
  const onMove = (event: PointerEvent) => {
    if (handlers.move !== undefined && step("move", event)) {
      handlers.move(event);
    }
  };
  const onEnd = (event: PointerEvent) => {
    down.delete(event.pointerId);
    handlers.up(event, step(event.type === "pointercancel" ? "cancel" : "up", event));
  };
  element.addEventListener("pointerdown", onDown, true);
  document.addEventListener("pointermove", onMove, true);
  document.addEventListener("pointerup", onEnd, true);
  document.addEventListener("pointercancel", onEnd, true);
  return () => {
    element.removeEventListener("pointerdown", onDown, true);
    document.removeEventListener("pointermove", onMove, true);
    document.removeEventListener("pointerup", onEnd, true);
    document.removeEventListener("pointercancel", onEnd, true);
  };
}

// Touch compatibility events can land on a different root after a pointerup changes the modal.
// Keep the originating guard at document scope, including after its registration is removed.
interface TouchPress {
  readonly pointerId: number;
  readonly accepted: () => boolean;
  identifier?: number;
  release?: { readonly x: number; readonly y: number };
}

interface TouchGuardRegistration {
  readonly guard: PressGuard;
  readonly selfOnly: boolean;
}

const touchGuards = new WeakMap<Document, Map<HTMLElement, Set<TouchGuardRegistration>>>();

function registerTouchGuard(registration: TouchGuardRegistration, root: HTMLElement): () => void {
  const document = root.ownerDocument;
  let guards = touchGuards.get(document);
  if (guards === undefined) {
    const registered = new Map<HTMLElement, Set<TouchGuardRegistration>>();
    touchGuards.set(document, registered);
    guards = registered;
    let press: TouchPress | undefined;
    const clear = () => {
      press = undefined;
    };
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (event.pointerType === "touch" && !event.isPrimary) {
          return;
        }
        clear();
        if (event.pointerType !== "touch" || event.button !== 0) {
          return;
        }
        // All ancestor action roots admit native actions. Resolve ancestry at press time,
        // so a root registered while detached captures its actual parent after attachment.
        const checks: (() => boolean)[] = [];
        for (const target of event.composedPath()) {
          const element = target as HTMLElement;
          const candidates = registered.get(element);
          if (candidates === undefined) {
            continue;
          }
          for (const candidate of candidates) {
            // An outside tap guard owns only a press on the backdrop itself.
            if (candidate.selfOnly && event.target !== element) {
              continue;
            }
            const check = capturePressGuard(candidate.guard, event.timeStamp);
            checks.push(() => candidates.has(candidate) && element.isConnected && check());
          }
        }
        if (checks.length > 0) {
          press = {
            accepted: () => checks.every((check) => check()),
            pointerId: event.pointerId,
          };
        }
      },
      true,
    );
    document.addEventListener(
      "pointerup",
      (event) => {
        if (press?.pointerId === event.pointerId) {
          press.release = { x: Math.round(event.clientX), y: Math.round(event.clientY) };
        }
      },
      true,
    );
    document.addEventListener(
      "pointercancel",
      (event) => {
        if (press?.pointerId === event.pointerId) {
          clear();
        }
      },
      true,
    );
    document.addEventListener(
      "touchstart",
      (event) => {
        if (press !== undefined && event.touches.length === 1) {
          press.identifier = event.touches[0]!.identifier;
        }
      },
      true,
    );
    document.addEventListener(
      "touchend",
      (event) => {
        if (
          press !== undefined &&
          Array.from(event.changedTouches).some(
            (touch) => touch.identifier === press?.identifier,
          ) &&
          !press.accepted()
        ) {
          // Suppress the browser's compatibility sequence before it can move focus or click.
          event.preventDefault();
        }
      },
      { capture: true, passive: false },
    );
    document.addEventListener("touchcancel", clear, true);
    document.addEventListener("visibilitychange", clear);
    document.defaultView?.addEventListener("blur", clear);
    const compatibility = (
      event: MouseEvent & {
        readonly sourceCapabilities?: { readonly firesTouchEvents: boolean };
      },
    ) => {
      if (
        press?.release === undefined ||
        event.button !== 0 ||
        (event.type === "click" && event.detail === 0) ||
        !(
          event.sourceCapabilities?.firesTouchEvents === true ||
          ("pointerType" in event &&
            event.pointerType === "touch" &&
            "pointerId" in event &&
            event.pointerId === press.pointerId)
        ) ||
        Math.round(event.clientX) !== press.release.x ||
        Math.round(event.clientY) !== press.release.y
      ) {
        return;
      }
      if (!press.accepted()) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      if (event.type === "click") {
        clear();
      }
    };
    for (const type of ["mousedown", "mouseup", "click"] as const) {
      document.addEventListener(type, compatibility, true);
    }
  }
  const candidates = guards.get(root) ?? new Set<TouchGuardRegistration>();
  guards.set(root, candidates);
  // Each registration has its own lifetime, even when callers reuse the same guard object.
  candidates.add(registration);
  return () => {
    candidates.delete(registration);
    if (candidates.size === 0 && guards.get(root) === candidates) {
      guards.delete(root);
    }
  };
}

// Stops every click inside root that the guard refuses before any listener under root sees it.
// Returns a function that removes the listeners.
export function guardClicks(guard: PressGuard, root: HTMLElement): () => void {
  const stopTouch = registerTouchGuard({ guard, selfOnly: false }, root);
  const presses = new Map<number, () => boolean>();
  // The check of the press whose pointerup came last, which the click that follows completes.
  let released: (() => boolean) | undefined;
  const stopFollowing = followFirstPointer(
    {
      down(event) {
        presses.set(event.pointerId, capturePressGuard(guard, event.timeStamp));
      },
      up(event, followed) {
        released =
          followed && event.type === "pointerup" ? presses.get(event.pointerId) : undefined;
        presses.delete(event.pointerId);
      },
    },
    root,
  );
  const onClick = (event: MouseEvent) => {
    const accepted =
      event.detail === 0
        ? pressGuardPassed(guard, event.timeStamp) && guard.gate.accepts()
        : released?.() === true;
    released = undefined;
    if (!accepted) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  root.addEventListener("click", onClick, true);
  return () => {
    stopTouch();
    stopFollowing();
    root.removeEventListener("click", onClick, true);
  };
}

// Calls onTap for a tap on backdrop itself, the full-area element behind a card: a followed press
// that lands on it, never travels past tapMaxDistance base px (at the --ui-unit in effect on
// backdrop) and lifts there, with the gate captured at its pointerdown still holding. Returns a
// function that removes the listeners.
export function listenOutsideTaps(
  guard: PressGuard,
  tapMaxDistance: number,
  onTap: () => void,
  backdrop: HTMLElement,
): () => void {
  let press: { check: () => boolean; maxDistance: number; outside: OutsidePress } | undefined;
  const point = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });
  const travel = (event: PointerEvent) => {
    if (press !== undefined) {
      press.outside = outsidePressMove(press.maxDistance, point(event), press.outside);
    }
  };
  const stopTouch = registerTouchGuard({ guard, selfOnly: true }, backdrop);
  const stopFollowing = followFirstPointer(
    {
      down(event) {
        press =
          event.target === backdrop
            ? {
                check: capturePressGuard(guard, event.timeStamp),
                maxDistance: tapMaxDistance * readUnit(backdrop),
                outside: { start: point(event), tapping: true },
              }
            : undefined;
      },
      move: travel,
      up(event, followed) {
        if (!followed) {
          return;
        }
        travel(event);
        const tapped =
          event.type === "pointerup" &&
          event.target === backdrop &&
          press?.outside.tapping === true &&
          press.check();
        press = undefined;
        if (tapped) {
          onTap();
        }
      },
    },
    backdrop,
  );
  return () => {
    stopTouch();
    stopFollowing();
  };
}
