// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createModalInputGate } from "../../../input/modalInput.ts";
import { bindHoldActions, type HoldAction } from "../../input/dom/holdActions.ts";
import { bindListDragGuard } from "./listDragGuard.ts";

const OPTIONS = { legacyMs: 300, tapMaxDistance: 8 };

function pointer(type: string, target: EventTarget, init: PointerEventInit = {}) {
  const event = new PointerEvent(type, {
    bubbles: true,
    button: type === "pointermove" ? -1 : 0,
    cancelable: true,
    clientX: 10,
    clientY: 10,
    isPrimary: true,
    pointerId: 1,
    pointerType: "mouse",
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

// A browser click: with pointerId a PointerEvent, without one a legacy MouseEvent.
function click(target: EventTarget, pointerId?: number, detail = 1) {
  const init = { bubbles: true, cancelable: true, detail };
  const event =
    pointerId === undefined
      ? new MouseEvent("click", init)
      : new PointerEvent("click", { ...init, pointerId });
  target.dispatchEvent(event);
  return event;
}

// A primary press from one element to another, travelling dx px on the way.
function drag(from: Element, to: Element, dx = 20, init: PointerEventInit = {}) {
  pointer("pointerdown", from, init);
  pointer("pointermove", from, { ...init, clientX: 10 + dx });
  pointer("pointerup", to, { ...init, clientX: 10 + dx });
}

let list: HTMLElement;
let rowA: HTMLButtonElement;
let labelA: HTMLElement;
let rowB: HTMLButtonElement;
let disabledRow: HTMLButtonElement;
let outside: HTMLButtonElement;
let activated: string[];
let reached: number;
let stop: () => void;

function row(name: string) {
  const element = document.createElement("button");
  element.addEventListener("click", () => activated.push(name));
  return element;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  activated = [];
  reached = 0;
  list = document.createElement("div");
  rowA = row("a");
  labelA = document.createElement("span");
  rowA.append(labelA);
  rowB = row("b");
  disabledRow = row("disabled");
  disabledRow.disabled = true;
  outside = row("outside");
  list.append(rowA, rowB, disabledRow);
  document.body.append(list, outside);
  document.addEventListener("click", onReached);
  stop = bindListDragGuard(OPTIONS, list);
});

function onReached() {
  reached += 1;
}

afterEach(() => {
  stop();
  document.removeEventListener("click", onReached);
  list.remove();
  outside.remove();
  vi.useRealTimers();
});

describe("bindListDragGuard", () => {
  it("rejects the ancestor click of a cross-row drag by pointer ID, once", () => {
    drag(labelA, rowB);
    const rejected = click(list, 1);
    expect(rejected.defaultPrevented).toBe(true);
    expect(reached).toBe(0);
    expect(click(list, 1).defaultPrevented).toBe(false);
    expect(reached).toBe(1);
  });

  it("rejects the ancestor click of a drag that starts on a disabled row", () => {
    drag(disabledRow, rowA);
    expect(click(list, 1).defaultPrevented).toBe(true);
    expect(reached).toBe(0);
    expect(activated).toEqual([]);
  });

  it("rejects the same row's click after a drag that returns to it", () => {
    drag(labelA, labelA);
    expect(click(rowA, 1).defaultPrevented).toBe(true);
    expect(activated).toEqual([]);
  });

  it("rejects a legacy nonzero-detail click within legacyMs on the release point", () => {
    drag(disabledRow, labelA);
    // The browser's own pointer click never reached the list.
    vi.advanceTimersByTime(OPTIONS.legacyMs);
    expect(click(rowA).defaultPrevented).toBe(true);
    expect(activated).toEqual([]);
    click(rowA);
    expect(activated).toEqual(["a"]);
  });

  it("keeps a legacy click after legacyMs or off the release point", () => {
    drag(disabledRow, labelA);
    click(rowB);
    expect(activated).toEqual(["b"]);
    vi.advanceTimersByTime(OPTIONS.legacyMs + 1);
    click(rowA);
    expect(activated).toEqual(["b", "a"]);
  });

  it("keeps an ordinary tap that stays within the tap distance", () => {
    pointer("pointerdown", labelA);
    pointer("pointermove", labelA, { clientX: 18 });
    pointer("pointerup", labelA, { clientX: 18 });
    expect(click(rowA, 1).defaultPrevented).toBe(false);
    expect(activated).toEqual(["a"]);
  });

  it("measures the tap distance in base px at the list's unit", () => {
    list.style.setProperty("--ui-unit", "2");
    drag(labelA, labelA, 16);
    click(rowA, 1);
    drag(labelA, labelA, 17);
    click(rowA, 1);
    expect(activated).toEqual(["a"]);
  });

  it("keeps detail-zero keyboard and accessibility clicks and the witness", () => {
    drag(labelA, rowB);
    expect(click(rowA, -1, 0).defaultPrevented).toBe(false);
    expect(click(rowA, undefined, 0).defaultPrevented).toBe(false);
    expect(activated).toEqual(["a", "a"]);
    expect(click(list, 1).defaultPrevented).toBe(true);
  });

  it("keeps unrelated clicks: another pointer, outside the list and after a new press", () => {
    drag(labelA, rowB);
    click(rowB, 2);
    click(outside, 1);
    expect(activated).toEqual(["b", "outside"]);
    pointer("pointerdown", outside);
    pointer("pointerup", outside);
    click(rowA, 1);
    click(rowA);
    expect(activated).toEqual(["b", "outside", "a", "a"]);
  });

  it("ignores drags that start outside the list or with another button", () => {
    drag(outside, rowA);
    click(rowA, 1);
    drag(labelA, rowA, 20, { button: 2 });
    click(rowA, 1);
    expect(activated).toEqual(["a", "a"]);
  });

  it("leaves a cancelled scroll gesture's events and the next tap alone", () => {
    const touch = { pointerId: 7, pointerType: "touch" };
    const events = [
      pointer("pointerdown", labelA, touch),
      pointer("pointermove", labelA, { ...touch, clientY: 50 }),
      pointer("pointercancel", labelA, { ...touch, clientY: 50 }),
    ];
    expect(events.map((event) => event.defaultPrevented)).toEqual([false, false, false]);
    const tap = { pointerId: 8, pointerType: "touch" };
    pointer("pointerdown", rowB, tap);
    pointer("pointerup", rowB, tap);
    click(rowB, 8);
    click(rowB);
    expect(activated).toEqual(["b", "b"]);
  });

  it("follows each pointer of a multi-touch press separately", () => {
    const dragging = { pointerId: 3, pointerType: "touch" };
    const tapping = { pointerId: 4, pointerType: "touch" };
    pointer("pointerdown", labelA, dragging);
    pointer("pointermove", labelA, { ...dragging, clientX: 40 });
    pointer("pointerdown", rowB, tapping);
    pointer("pointerup", rowB, tapping);
    click(rowB, 4);
    pointer("pointerup", rowB, { ...dragging, clientX: 40 });
    expect(click(list, 3).defaultPrevented).toBe(true);
    expect(activated).toEqual(["b"]);
  });

  it.each(["blur", "hidden", "dispose"] as const)("ends the witness on %s", (reason) => {
    drag(labelA, rowB);
    if (reason === "blur") {
      window.dispatchEvent(new Event("blur"));
    } else if (reason === "hidden") {
      vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      document.dispatchEvent(new Event("visibilitychange"));
      vi.restoreAllMocks();
    } else {
      stop();
    }
    expect(click(list, 1).defaultPrevented).toBe(false);
    click(rowA);
    expect(activated).toEqual(["a"]);
  });

  it("keeps hold routing and release suppression with pointer-release hold actions", () => {
    const hold = vi.fn();
    const activate = vi.fn();
    const action: HoldAction = {
      activate,
      available: () => true,
      element: rowA,
      hold,
      rule: { holdMs: 100, slopPx: 5 },
    };
    const resolve = (target: EventTarget | null) =>
      target instanceof Node && rowA.contains(target) ? action : null;
    const stopHolds = bindHoldActions(
      {
        activation: "pointer-release",
        guard: { gate: createModalInputGate() },
        resolve,
        resolvePointer: (event) => resolve(event.target),
      },
      list,
    );
    try {
      pointer("pointerdown", labelA);
      vi.advanceTimersByTime(100);
      pointer("pointerup", labelA);
      expect(click(rowA, 1).defaultPrevented).toBe(true);
      expect([hold.mock.calls.length, activate.mock.calls.length]).toEqual([1, 0]);
      pointer("pointerdown", labelA);
      pointer("pointerup", labelA);
      click(rowA, 1);
      expect([hold.mock.calls.length, activate.mock.calls.length]).toEqual([1, 1]);
    } finally {
      stopHolds();
    }
  });

  it("refuses invalid options before binding", () => {
    for (const options of [
      { legacyMs: -1, tapMaxDistance: 8 },
      { legacyMs: Number.POSITIVE_INFINITY, tapMaxDistance: 8 },
      { legacyMs: 300, tapMaxDistance: Number.NaN },
      { legacyMs: 300, tapMaxDistance: -1 },
    ]) {
      expect(() => bindListDragGuard(options, list)).toThrow(RangeError);
    }
  });
});
