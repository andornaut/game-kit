import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import type { Core, Game } from "phaser";
import { afterEach, expect, it, vi } from "vitest";

import { createFrameDemand, SETTLE_FRAMES } from "../../web/pwa/dom/frameDemand.ts";
import { MENU_FPS } from "../frameCap.ts";
import { capFrameRate } from "./capFrameRate.ts";

vi.mock("phaser", () => ({ Core: { Events: { PRE_STEP: "prestep" } } }));

afterEach(() => {
  vi.unstubAllGlobals();
});

// A window whose clock advances with its animation frames.
class ClockedWindow extends EventTarget {
  readonly frames = new Map<number, FrameRequestCallback>();
  now = 0;
  readonly performance = { now: () => this.now };
  private next = 0;
  readonly requestAnimationFrame = (callback: FrameRequestCallback): number => {
    this.frames.set(++this.next, callback);
    return this.next;
  };
  readonly cancelAnimationFrame = (handle: number): void => {
    this.frames.delete(handle);
  };
  animate(ms: number): void {
    this.now += ms;
    const due = [...this.frames.values()];
    this.frames.clear();
    due.forEach((callback) => callback(this.now));
  }
}

it("sleeps and wakes Phaser's own loop under a frame cap", () => {
  const window = new ClockedWindow();
  vi.stubGlobal("window", window);
  const load = createRequire(import.meta.url);
  const TimeStep = load(
    join(dirname(load.resolve("phaser/package.json")), "src/core/TimeStep.js"),
  ) as new (game: object, config: object) => Core.TimeStep;
  const game = { events: { once: (_: string, bind: () => void) => bind() } };
  const loop = new TimeStep(game, {});
  const drawn: number[] = [];
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" as const });
  loop.start((_: number, delta: number) => {
    drawn.push(delta);
    demand.frame(true);
  });
  capFrameRate(MENU_FPS, () => false, { ...game, loop } as unknown as Game);
  const demand = createFrameDemand({ document, window }, () => {}, loop);
  const run = (frames: number) => {
    for (let index = 0; index < frames; index++) {
      window.animate(1000 / 120);
    }
  };
  run(200);
  expect(drawn).toHaveLength(SETTLE_FRAMES);
  expect(window.frames.size).toBe(0);

  window.now += 60_000;
  demand.request();
  run(200);
  expect(drawn).toHaveLength(SETTLE_FRAMES * 2);
  // Phaser smooths the slept time out of the delta that tweens and timers advance by.
  expect(Math.max(...drawn)).toBeLessThan(50);
  expect(loop.running).toBe(false);

  demand.request();
  loop.destroy();
  expect(() => run(2)).not.toThrow();
  demand.dispose();
});
