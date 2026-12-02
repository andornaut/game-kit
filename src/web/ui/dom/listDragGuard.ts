import { type OutsidePress, outsidePressMove } from "../../../input/index.ts";
import { readUnit } from "./viewUnits.ts";

export interface ListDragGuardOptions {
  // A primary press that travels past this many base px, at the list's --ui-unit when it goes
  // down, is a drag.
  readonly tapMaxDistance: number;
  // How long after a drag's release a click without a pointer ID can still be its click.
  readonly legacyMs: number;
}

interface Witness {
  readonly pointerId: number;
  readonly releasedMs: number;
  // The release's target and the element under its point. A legacy click must contain one.
  readonly hits: readonly Node[];
}

// Rejects the click a drag inside list produces, wherever the drag started: a disabled or
// refused row, or a row the browser then clicks through a common ancestor. A click carrying a
// pointer ID matches the drag's pointer. A click without one, from a browser or script that
// predates pointer IDs, matches within legacyMs of the release on an element containing the
// release point. Any new pointer down, blur, page hide or disposal ends the witness. Detail-zero
// keyboard and accessibility clicks, other pointers' clicks, holds and taps pass. Pointer events
// keep their defaults, so scrolling is unchanged. Returns a function that removes the listeners.
export function bindListDragGuard(options: ListDragGuardOptions, list: HTMLElement): () => void {
  const { legacyMs, tapMaxDistance } = options;
  if (!Number.isFinite(legacyMs) || legacyMs < 0) {
    throw new RangeError("legacyMs must be finite and nonnegative");
  }
  if (Number.isNaN(tapMaxDistance) || tapMaxDistance < 0) {
    throw new RangeError("tapMaxDistance must be nonnegative");
  }
  const document = list.ownerDocument;
  const view = document.defaultView;
  if (view === null) {
    throw new Error("A list drag guard requires a document window");
  }
  const presses = new Map<number, { maxDistance: number; press: OutsidePress }>();
  let witness: Witness | undefined;
  const now = () => view.performance.now();
  const point = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });
  const travel = (event: PointerEvent) => {
    const tracked = presses.get(event.pointerId);
    if (tracked !== undefined) {
      tracked.press = outsidePressMove(tracked.maxDistance, point(event), tracked.press);
    }
  };
  const onDown = (event: PointerEvent) => {
    witness = undefined;
    presses.delete(event.pointerId);
    if (event.button === 0 && event.target instanceof view.Node && list.contains(event.target)) {
      presses.set(event.pointerId, {
        maxDistance: tapMaxDistance * readUnit(list),
        press: { start: point(event), tapping: true },
      });
    }
  };
  const onUp = (event: PointerEvent) => {
    travel(event);
    const tracked = presses.get(event.pointerId);
    presses.delete(event.pointerId);
    if (tracked?.press.tapping !== false) {
      return;
    }
    const under = document.elementFromPoint(event.clientX, event.clientY);
    witness = {
      hits: [event.target, under].filter((hit): hit is Node => hit instanceof view.Node),
      pointerId: event.pointerId,
      releasedMs: now(),
    };
  };
  const onCancel = (event: PointerEvent) => {
    presses.delete(event.pointerId);
  };
  const onClick = (event: MouseEvent) => {
    const drag = witness;
    if (drag === undefined || event.detail === 0) {
      return;
    }
    const { pointerId } = event as Partial<PointerEvent>;
    if (typeof pointerId === "number") {
      if (pointerId !== drag.pointerId) {
        return;
      }
    } else {
      const { target } = event;
      if (
        now() - drag.releasedMs > legacyMs ||
        !(target instanceof view.Node) ||
        !drag.hits.some((hit) => target.contains(hit))
      ) {
        return;
      }
    }
    witness = undefined;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const reset = () => {
    presses.clear();
    witness = undefined;
  };
  const onVisibility = () => {
    if (document.hidden) {
      reset();
    }
  };
  document.addEventListener("pointerdown", onDown, true);
  document.addEventListener("pointermove", travel, true);
  document.addEventListener("pointerup", onUp, true);
  document.addEventListener("pointercancel", onCancel, true);
  list.addEventListener("click", onClick, true);
  view.addEventListener("blur", reset);
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    reset();
    document.removeEventListener("pointerdown", onDown, true);
    document.removeEventListener("pointermove", travel, true);
    document.removeEventListener("pointerup", onUp, true);
    document.removeEventListener("pointercancel", onCancel, true);
    list.removeEventListener("click", onClick, true);
    view.removeEventListener("blur", reset);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
