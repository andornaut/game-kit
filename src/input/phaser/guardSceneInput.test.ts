import type { Scene } from "phaser";
import { expect, it, vi } from "vitest";

import { guardSceneInput } from "./guardSceneInput.ts";

vi.mock("phaser", () => ({ Scenes: { Events: { SHUTDOWN: "shutdown", UPDATE: "update" } } }));

function setup(guardMs: number) {
  const listeners = new Map<string, (time: number) => void>();
  const input = { enabled: true, keyboard: { enabled: true } };
  const scene = {
    events: {
      off: (event: string) => listeners.delete(event),
      on: (event: string, listener: (time: number) => void) => listeners.set(event, listener),
      once: () => undefined,
    },
    input,
  } as unknown as Scene;
  const guard = guardSceneInput(guardMs, scene);
  return { guard, input, update: (time: number) => listeners.get("update")?.(time) };
}

it("keeps input off until the guard has passed since the first drawn frame", () => {
  const { guard, input, update } = setup(100);
  expect(input).toEqual({ enabled: false, keyboard: { enabled: false } });
  update(1000);
  guard.drawn();
  update(1099);
  expect(input.enabled).toBe(false);
  update(1100);
  expect(input).toEqual({ enabled: true, keyboard: { enabled: true } });
});

it.each([
  ["after an update", [1000]],
  ["before any update", []],
])("counts only the first drawn() %s", (_name, before) => {
  const { guard, input, update } = setup(100);
  before.forEach(update);
  guard.drawn();
  for (const time of [1000, 1050, 1099]) {
    update(time);
    guard.drawn();
  }
  expect(input.enabled).toBe(false);
  update(1100);
  expect(input.enabled).toBe(true);
});
