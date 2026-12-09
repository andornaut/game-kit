import { expect, it } from "vitest";

import { decodeSwitch, encodeSwitch } from "./switchSetting.ts";

it.each<[string | null, boolean | undefined]>([
  ["on", true],
  ["off", false],
  [null, undefined],
  ["", undefined],
  ["On", undefined],
  ["true", undefined],
  [" on", undefined],
])("decodes %j as %j", (stored, decoded) => {
  expect(decodeSwitch(stored)).toBe(decoded);
});

it("encodes a switch so it decodes to itself", () => {
  expect([encodeSwitch(true), encodeSwitch(false)]).toEqual(["on", "off"]);
  expect([true, false].map((on) => decodeSwitch(encodeSwitch(on)))).toEqual([true, false]);
});
