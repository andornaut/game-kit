// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

import { createHeldKeys, type HeldKeyEvent } from "./heldKeys.ts";

const CODES = new Set(["KeyA", "KeyD", "Space"]);

function key(code: string, more: Partial<HeldKeyEvent> = {}) {
  return { code, preventDefault: vi.fn(), ...more };
}

describe("createHeldKeys", () => {
  it("holds an admitted gameplay key once, preventing its default, and releases it on key up", () => {
    const keys = createHeldKeys({ codes: CODES });
    const first = key("KeyA");
    expect(keys.down(first)).toBe(true);
    expect(first.preventDefault).toHaveBeenCalledOnce();
    expect(keys.has("KeyA")).toBe(true);
    const repeat = key("KeyA", { repeat: true });
    expect(keys.down(repeat)).toBe(false);
    expect(repeat.preventDefault).toHaveBeenCalledOnce();
    expect(keys.down(key("KeyA"))).toBe(false);
    expect([...keys.held]).toEqual(["KeyA"]);
    keys.up({ code: "KeyA" });
    expect(keys.has("KeyA")).toBe(false);
  });

  it("calls press once per press, for the key down that newly holds its key", () => {
    const press = vi.fn((event: HeldKeyEvent) => {
      expect(event.preventDefault).toHaveBeenCalledOnce();
    });
    const keys = createHeldKeys({ accepts: (event) => event.code !== "KeyD", codes: CODES, press });
    const first = key("Space");
    keys.down(first);
    keys.down(key("Space", { repeat: true }));
    keys.down(key("Space"));
    keys.down(key("KeyD"));
    keys.down(key("KeyQ"));
    expect(press.mock.calls).toEqual([[first]]);
    keys.up({ code: "Space" });
    keys.down(key("Space"));
    expect(press).toHaveBeenCalledTimes(2);
  });

  it("never revives a cleared key from its repeats", () => {
    const keys = createHeldKeys({ codes: CODES });
    keys.down(key("KeyD"));
    keys.clear();
    const repeat = key("KeyD", { repeat: true });
    expect(keys.down(repeat)).toBe(false);
    expect(repeat.preventDefault).toHaveBeenCalledOnce();
    expect(keys.held.size).toBe(0);
  });

  it("leaves keys that are not gameplay keys, or not admitted, untouched", () => {
    const accepts = vi.fn((event: HeldKeyEvent) => event.code !== "Space");
    const keys = createHeldKeys({ accepts, codes: CODES });
    const field = document.createElement("input");
    for (const event of [
      key("KeyQ"),
      key("KeyA", { ctrlKey: true }),
      key("KeyA", { isComposing: true }),
      key("KeyA", { defaultPrevented: true }),
      key("KeyA", { target: field }),
      key("Space"),
    ]) {
      expect(keys.down(event)).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
    expect(keys.held.size).toBe(0);
    expect(accepts).toHaveBeenCalledOnce();
  });

  it("takes the caller's admission, and releases the keys a newly focused target owns", () => {
    const keys = createHeldKeys({ admission: { activators: "reject" }, codes: CODES });
    const button = document.createElement("button");
    expect(keys.down(key("KeyA", { target: button }))).toBe(false);
    keys.down(key("KeyA", { target: document.body }));
    keys.down(key("Space", { target: document.body }));
    keys.focus(document.body);
    expect(keys.held.size).toBe(2);
    keys.focus(button);
    expect(keys.held.size).toBe(0);
    const sliders = createHeldKeys({
      admission: {
        rules: [{ keys: ({ code }) => code === "KeyA", selector: '[role="slider"]', self: true }],
      },
      codes: CODES,
    });
    const slider = document.createElement("div");
    slider.setAttribute("role", "slider");
    sliders.down(key("KeyA"));
    sliders.down(key("Space"));
    sliders.focus(slider);
    expect([...sliders.held]).toEqual(["Space"]);
  });

  it("keeps a held key on the targets focusAdmission admits, with its repeats there", () => {
    const keys = createHeldKeys({
      admission: { activators: "reject" },
      codes: CODES,
      focusAdmission: {},
    });
    const button = document.createElement("button");
    const field = document.createElement("input");
    keys.down(key("KeyA", { target: document.body }));
    keys.focus(button);
    expect(keys.has("KeyA")).toBe(true);
    const repeat = key("KeyA", { repeat: true, target: button });
    expect(keys.down(repeat)).toBe(false);
    expect(repeat.preventDefault).toHaveBeenCalledOnce();
    // A key pressed on the button, and a repeat of a key not held, stay the button's.
    for (const event of [
      key("Space", { target: button }),
      key("KeyD", { repeat: true, target: button }),
    ]) {
      expect(keys.down(event)).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
    expect([...keys.held]).toEqual(["KeyA"]);
    keys.focus(field);
    expect(keys.held.size).toBe(0);
  });
});
