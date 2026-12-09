// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";

import { createHeldKeys } from "../../../input/heldKeys.ts";
import { bindHeldKeys } from "./heldKeys.ts";

const keyboard = (type: string, code: string, target: EventTarget, repeat = false) => {
  const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, code, repeat });
  target.dispatchEvent(event);
  return event;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("bindHeldKeys", () => {
  it("holds keys from the window and clears them on blur and pagehide", () => {
    const held = createHeldKeys({ codes: new Set(["KeyA"]) });
    const unbind = bindHeldKeys({ view: window }, held);
    const down = keyboard("keydown", "KeyA", document.body);
    expect(down.defaultPrevented).toBe(true);
    expect(held.has("KeyA")).toBe(true);
    keyboard("keyup", "KeyA", document.body);
    expect(held.has("KeyA")).toBe(false);
    for (const lose of [
      () => window.dispatchEvent(new Event("blur")),
      () => window.dispatchEvent(new Event("pagehide")),
    ]) {
      keyboard("keydown", "KeyA", document.body);
      lose();
      expect(held.has("KeyA")).toBe(false);
      keyboard("keydown", "KeyA", document.body, true);
      expect(held.has("KeyA")).toBe(false);
    }
    unbind();
    keyboard("keydown", "KeyA", document.body);
    expect(held.has("KeyA")).toBe(false);
  });

  it("releases keys when the focus enters text entry, and on each reported change", () => {
    const held = createHeldKeys({ codes: new Set(["KeyA"]) });
    const host = document.createElement("div");
    const field = document.createElement("input");
    document.body.append(host, field);
    let invalidate = () => {};
    const unbind = bindHeldKeys(
      {
        keys: host,
        subscribe: (next) => {
          invalidate = next;
          return () => {
            invalidate = () => {};
          };
        },
        view: window,
      },
      held,
    );
    keyboard("keydown", "KeyA", host);
    field.focus();
    expect(held.has("KeyA")).toBe(false);
    keyboard("keydown", "KeyA", host);
    invalidate();
    expect(held.has("KeyA")).toBe(false);
    keyboard("keydown", "KeyA", host);
    unbind();
    expect(held.has("KeyA")).toBe(false);
  });
});
