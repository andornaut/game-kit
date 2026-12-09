import { describe, expect, it } from "vitest";

import {
  focusKeyAction,
  foregroundDirection,
  SCROLLS_ATTRIBUTE,
  scrollsFocused,
  stepFocus,
  stepGridFocus,
} from "./focusKeys.ts";

describe("focusKeyAction", () => {
  it.each([
    { action: "next", key: "Tab", repeat: false, shift: false },
    { action: "previous", key: "Tab", repeat: false, shift: true },
    { action: "next", key: "ArrowDown", repeat: true, shift: false },
    { action: "next", key: "ArrowRight", repeat: false, shift: false },
    { action: "previous", key: "ArrowUp", repeat: true, shift: false },
    { action: "previous", key: "ArrowLeft", repeat: false, shift: false },
    { action: "press", key: "Enter", repeat: false, shift: false },
    { action: "press", key: " ", repeat: false, shift: false },
    { action: undefined, key: "Enter", repeat: true, shift: false },
    { action: "close", key: "Escape", repeat: false, shift: false },
    { action: "close", key: "p", repeat: false, shift: false },
    { action: "close", key: "P", repeat: false, shift: true },
    { action: undefined, key: "Escape", repeat: true, shift: false },
    { action: undefined, key: "a", repeat: false, shift: false },
  ])("$key, shift $shift, repeat $repeat: $action", ({ action, key, repeat, shift }) => {
    expect(focusKeyAction(key, shift, repeat)).toBe(action);
  });
});

describe("scrollsFocused", () => {
  const marked = { hasAttribute: (name: string) => name === SCROLLS_ATTRIBUTE };
  const plain = { hasAttribute: () => false };
  it.each([
    { key: "ArrowDown", scrolls: true, target: marked },
    { key: "ArrowUp", scrolls: true, target: marked },
    { key: "ArrowLeft", scrolls: false, target: marked },
    { key: "Tab", scrolls: false, target: marked },
    { key: "ArrowDown", scrolls: false, target: plain },
    { key: "ArrowDown", scrolls: false, target: null },
  ])("$key on $target: $scrolls", ({ key, scrolls, target }) => {
    expect(scrollsFocused(key, target)).toBe(scrolls);
  });
});

describe("stepFocus", () => {
  const targets = ["a", "b", "c"];
  it.each([
    { focus: undefined, step: "next", to: "a" },
    { focus: undefined, step: "previous", to: "c" },
    { focus: "a", step: "next", to: "b" },
    { focus: "c", step: "next", to: "a" },
    { focus: "a", step: "previous", to: "c" },
    { focus: "gone", step: "next", to: "a" },
  ] as const)("from $focus, $step: $to", ({ focus, step, to }) => {
    expect(stepFocus<string>(targets, focus, step)).toBe(to);
  });

  it("finds nothing among no targets", () => {
    expect(stepFocus<string>([], undefined, "next")).toBeUndefined();
  });
});

describe("foregroundDirection", () => {
  it.each([
    ["ArrowUp", "up"],
    ["KeyW", "up"],
    ["KeyK", "up"],
    ["ArrowLeft", "left"],
    ["KeyA", "left"],
    ["KeyH", "left"],
    ["ArrowDown", "down"],
    ["KeyS", "down"],
    ["KeyJ", "down"],
    ["ArrowRight", "right"],
    ["KeyD", "right"],
    ["KeyL", "right"],
    ["KeyQ", undefined],
    ["w", undefined],
    ["toString", undefined],
  ])("moves %s %s", (code, direction) => {
    expect(foregroundDirection(code)).toBe(direction);
  });
});

describe("stepGridFocus", () => {
  // Two dog rows, a row of three, then one item.
  const rows = [2, 3, 1];

  it("focuses the first item on the first step", () => {
    expect(stepGridFocus(rows, "down", null)).toEqual({ column: 0, row: 0 });
  });

  it.each([
    [{ column: 0, row: 0 }, "left", { column: 0, row: 0 }],
    [{ column: 0, row: 0 }, "right", { column: 1, row: 0 }],
    [{ column: 1, row: 0 }, "right", { column: 1, row: 0 }],
    [{ column: 1, row: 0 }, "down", { column: 2, row: 1 }],
    [{ column: 1, row: 1 }, "up", { column: 1, row: 0 }],
    [{ column: 2, row: 1 }, "down", { column: 0, row: 2 }],
    [{ column: 0, row: 2 }, "down", { column: 0, row: 2 }],
    [{ column: 0, row: 0 }, "up", { column: 0, row: 0 }],
  ] as const)("steps from %j %s to %j", (focus, direction, to) => {
    expect(stepGridFocus(rows, direction, focus)).toEqual(to);
  });

  it.each([[[]], [[2, 0]], [[1.5]]])("refuses rows %j", (bad) => {
    expect(() => stepGridFocus(bad, "up", null)).toThrow(RangeError);
  });
});
