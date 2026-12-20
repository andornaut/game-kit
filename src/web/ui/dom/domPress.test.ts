// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createModalInputGate, type ModalInputScope } from "../../../input/modalInput.ts";
import { guardClicks, listenOutsideTaps, type PressGuard } from "./domPress.ts";

function pointer(type: string, target: EventTarget, init: PointerEventInit = {}): PointerEvent {
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, ...init });
  target.dispatchEvent(event);
  return event;
}

// A full click: pointerdown and pointerup on target, then the click the browser follows them with.
function tap(target: EventTarget, init: PointerEventInit = {}): void {
  pointer("pointerdown", target, init);
  pointer("pointerup", target, init);
  target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
}

let root: HTMLDivElement;
let button: HTMLButtonElement;
let scope: ModalInputScope;
let clicked: ReturnType<typeof vi.fn<() => void>>;
let stop: () => void;
const gate = createModalInputGate();

beforeEach(() => {
  root = document.createElement("div");
  button = document.createElement("button");
  root.append(button);
  document.body.append(root);
  scope = gate.open();
  clicked = vi.fn<() => void>();
  button.addEventListener("click", clicked);
});

afterEach(() => {
  stop();
  scope.close();
  root.remove();
});

describe("guardClicks", () => {
  beforeEach(() => {
    stop = guardClicks({ gate: scope }, root);
  });

  it("lets a press and release on the top modal click", () => {
    tap(button);
    expect(clicked).toHaveBeenCalledOnce();
  });

  it("stops a click whose press began before the modal stack changed", () => {
    pointer("pointerdown", button);
    gate.open().close();
    pointer("pointerup", button);
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    expect(clicked).not.toHaveBeenCalled();
  });

  it("stops a pointer click with no press behind it", () => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    expect(clicked).not.toHaveBeenCalled();
  });

  it("stops a second finger's click while the first is down", () => {
    pointer("pointerdown", button, { pointerId: 1 });
    tap(button, { pointerId: 2 });
    expect(clicked).not.toHaveBeenCalled();
  });

  it("follows a new press once the first pointer has lifted anywhere", () => {
    pointer("pointerdown", button, { pointerId: 1 });
    pointer("pointerup", document.body, { pointerId: 1 });
    tap(button, { pointerId: 2 });
    expect(clicked).toHaveBeenCalledOnce();
  });

  it("stops a cancelled press's click", () => {
    pointer("pointerdown", button);
    pointer("pointercancel", button);
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    expect(clicked).not.toHaveBeenCalled();
  });

  it("lets a keyboard click through only while the gate accepts", () => {
    button.click();
    const cover = gate.open();
    button.click();
    cover.close();
    expect(clicked).toHaveBeenCalledOnce();
  });
});

describe("guardClicks with a tap guard", () => {
  let drawnMs: number | null;

  beforeEach(() => {
    drawnMs = null;
    const guard: PressGuard = { gate: scope, tapGuard: { drawnMs: () => drawnMs, guardMs: 250 } };
    stop = guardClicks(guard, root);
  });

  it("refuses presses until the view has been drawn for guardMs", () => {
    tap(button);
    drawnMs = performance.now();
    tap(button);
    drawnMs = performance.now() - 250;
    tap(button);
    expect(clicked).toHaveBeenCalledOnce();
  });
});

describe("listenOutsideTaps", () => {
  let backdrop: HTMLDivElement;
  let onTap: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    backdrop = document.createElement("div");
    backdrop.style.setProperty("--ui-unit", "2");
    root.append(backdrop);
    onTap = vi.fn<() => void>();
    stop = listenOutsideTaps({ gate: scope }, 10, onTap, backdrop);
  });

  it("calls onTap for a press and lift on the backdrop", () => {
    pointer("pointerdown", backdrop, { clientX: 5, clientY: 5 });
    pointer("pointerup", backdrop, { clientX: 20, clientY: 5 });
    expect(onTap).toHaveBeenCalledOnce();
  });

  it("takes a press that travels past the distance, at the unit in effect, as a drag", () => {
    pointer("pointerdown", backdrop, { clientX: 0, clientY: 0 });
    pointer("pointermove", backdrop, { clientX: 21, clientY: 0 });
    pointer("pointerup", backdrop, { clientX: 0, clientY: 0 });
    expect(onTap).not.toHaveBeenCalled();
  });

  it.each([
    ["lands on the card", true],
    ["lifts on the card", false],
  ])("ignores a press that %s", (_, landsOnCard) => {
    pointer("pointerdown", landsOnCard ? button : backdrop);
    pointer("pointerup", landsOnCard ? backdrop : button);
    expect(onTap).not.toHaveBeenCalled();
  });

  it("ignores a press on an element over the backdrop, such as a live HUD control", () => {
    const control = document.createElement("button");
    backdrop.append(control);
    pointer("pointerdown", control);
    pointer("pointerup", control);
    expect(onTap).not.toHaveBeenCalled();
  });

  it("ignores a tap that crosses a modal-stack change", () => {
    pointer("pointerdown", backdrop);
    gate.open().close();
    pointer("pointerup", backdrop);
    expect(onTap).not.toHaveBeenCalled();
  });
});

describe("touch dismissal across independent roots", () => {
  it("blocks retargeted compatibility events after the originating root closes", () => {
    stop = guardClicks({ gate: scope }, root);
    const other = document.createElement("button");
    document.body.append(other);
    const activate = vi.fn();
    other.addEventListener("mousedown", activate);
    other.addEventListener("click", activate);
    const touch = { pointerType: "touch", isPrimary: true, clientX: 8, clientY: 8 };
    pointer("pointerdown", button, touch);
    pointer("pointerup", button, touch);
    scope.close();
    stop();
    root.remove();
    try {
      const compatibility = new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
        clientX: 8,
        clientY: 8,
      });
      Object.defineProperty(compatibility, "sourceCapabilities", {
        value: { firesTouchEvents: true },
      });
      other.dispatchEvent(compatibility);
      expect(compatibility.defaultPrevented).toBe(true);
      expect(pointer("click", other, { ...touch, detail: 1 }).defaultPrevented).toBe(true);
      expect(activate).not.toHaveBeenCalled();
      other.click();
      expect(activate).toHaveBeenCalledOnce();
    } finally {
      other.remove();
    }
  });
});

it.each(["open", "replace"] as const)(
  "blocks a touch crossing modal %s and admits a fresh gesture",
  (change) => {
    stop = guardClicks({ gate: scope }, root);
    const target = document.createElement("button");
    document.body.append(target);
    const touch = { pointerType: "touch", isPrimary: true, clientX: 8, clientY: 8 };
    pointer("pointerdown", button, touch);
    pointer("pointerup", button, touch);
    if (change === "replace") {
      scope.close();
    }
    const next = gate.open();
    const stopNext = guardClicks({ gate: next }, target);
    try {
      expect(pointer("click", target, { ...touch, detail: 1 }).defaultPrevented).toBe(true);
      pointer("pointerdown", target, touch);
      pointer("pointerup", target, touch);
      expect(pointer("click", target, { ...touch, detail: 1 }).defaultPrevented).toBe(false);
      pointer("pointerdown", target, touch);
      pointer("pointercancel", target, touch);
      expect(pointer("click", target, { ...touch, detail: 1 }).defaultPrevented).toBe(true);
      pointer("pointerdown", target, { pointerType: "mouse" });
      pointer("pointerup", target, { pointerType: "mouse" });
      expect(pointer("click", target, { pointerType: "mouse", detail: 1 }).defaultPrevented).toBe(
        false,
      );
    } finally {
      stopNext();
      next.close();
      target.remove();
    }
  },
);

it.each(["open", "replace"] as const)(
  "fences a nested touch after parent-only %s with an unchanged child guard",
  (change) => {
    const parentGate = createModalInputGate();
    const childGate = createModalInputGate();
    const child = document.createElement("section");
    const origin = document.createElement("button");
    child.append(origin);
    const stopChild = guardClicks({ gate: childGate }, child);
    root.append(child);
    const outer = parentGate.open();
    stop = guardClicks({ gate: outer }, root);
    const destination = document.createElement("button");
    const activated = vi.fn();
    destination.addEventListener("click", activated);
    document.body.append(destination);
    const touch = { pointerType: "touch", isPrimary: true, clientX: 8, clientY: 8 };
    try {
      pointer("pointerdown", origin, touch);
      pointer("pointerup", origin, touch);
      if (change === "replace") {
        outer.close();
      }
      const next = parentGate.open();
      expect(childGate.accepts()).toBe(true);
      expect(pointer("click", destination, { ...touch, detail: 1 }).defaultPrevented).toBe(true);
      expect(activated).not.toHaveBeenCalled();
      next.close();
      destination.click();
      expect(activated).toHaveBeenCalledOnce();
    } finally {
      stopChild();
      outer.close();
      destination.remove();
    }
  },
);

it("admits backdrop release independently and ignores backdrop guards on descendants", () => {
  const backdrop = document.createElement("div");
  backdrop.style.setProperty("--ui-unit", "1");
  root.append(backdrop);
  const outerGate = createModalInputGate();
  const covered = outerGate.open();
  stop = guardClicks({ gate: outerGate }, root);
  const dismissed = vi.fn();
  const backdropGate = createModalInputGate();
  const stopOutside = listenOutsideTaps({ gate: backdropGate }, 10, dismissed, backdrop);
  const touch = { pointerType: "touch", isPrimary: true, clientX: 8, clientY: 8 };
  try {
    pointer("pointerdown", backdrop, touch);
    pointer("pointerup", backdrop, touch);
    expect(dismissed).toHaveBeenCalledOnce();
    covered.close();
    const coverBackdrop = backdropGate.open();
    backdrop.append(button);
    try {
      pointer("pointerdown", button, touch);
      pointer("pointerup", button, touch);
      expect(pointer("click", button, { ...touch, detail: 1 }).defaultPrevented).toBe(false);
      expect(clicked).toHaveBeenCalledOnce();
    } finally {
      coverBackdrop.close();
    }
  } finally {
    stopOutside();
    covered.close();
  }
});
