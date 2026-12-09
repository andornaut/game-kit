// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

import { CANVAS_PRESS_EVENTS, keepPressesFromCanvas } from "./canvasPresses.ts";

describe("keepPressesFromCanvas", () => {
  it("stops press starts at the element without preventing them, until removed", () => {
    const panel = document.createElement("div");
    const button = document.createElement("button");
    panel.append(button);
    document.body.append(panel);
    const bubbled = vi.fn();
    const captured = vi.fn();
    for (const type of [...CANVAS_PRESS_EVENTS, "mouseup", "pointerdown"]) {
      window.addEventListener(type, bubbled);
      window.addEventListener(type, captured, true);
    }
    const remove = keepPressesFromCanvas(panel);
    const press = (type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      button.dispatchEvent(event);
      return event;
    };
    const presses = [...CANVAS_PRESS_EVENTS].map(press);
    expect(presses.map((event) => event.defaultPrevented)).toEqual([false, false]);
    expect(captured).toHaveBeenCalledTimes(2);
    expect(bubbled).not.toHaveBeenCalled();
    press("mouseup");
    press("pointerdown");
    expect(bubbled.mock.calls.map(([event]) => (event as Event).type)).toEqual([
      "mouseup",
      "pointerdown",
    ]);
    remove();
    press("mousedown");
    expect(bubbled).toHaveBeenCalledTimes(3);
    for (const type of [...CANVAS_PRESS_EVENTS, "mouseup", "pointerdown"]) {
      window.removeEventListener(type, bubbled);
      window.removeEventListener(type, captured, true);
    }
    panel.remove();
  });
});
