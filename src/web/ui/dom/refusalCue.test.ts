// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type RefusalCue, refusalPose } from "../../../ui/refusal.ts";
import { refuse, refusing, stopRefusal } from "./refusalCue.ts";

const CUE = { shake: 3, stepMs: 80, steps: 4 };

// The cue's state on element: red or not, and its shake.
const state = (element: HTMLElement) => [
  element.hasAttribute("data-ui-refusal-red"),
  element.getAttribute("data-ui-refusal-shake"),
];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("refuse", () => {
  it("shakes left in red, then right, each step, then rests", () => {
    const element = document.createElement("button");
    refuse(CUE, false, element);
    expect(element.style.getPropertyValue("--ui-refusal-shake")).toBe("3");
    const states = [state(element)];
    for (let step = 1; step <= 4; step++) {
      vi.advanceTimersByTime(80);
      states.push(state(element));
    }
    expect(states).toEqual([
      [true, "left"],
      [false, "right"],
      [true, "left"],
      [false, "right"],
      [false, null],
    ]);
    expect(element.style.getPropertyValue("--ui-refusal-shake")).toBe("");
  });

  it("glides out and back each shakeMs in the yoyo shape, flashing each stepMs", () => {
    const element = document.createElement("button");
    refuse({ ...CUE, shakeMs: 40, shakeShape: "yoyo" }, false, element);
    expect(element.style.getPropertyValue("--ui-refusal-shake-ms")).toBe("40");
    const states = [state(element)];
    for (let stroke = 1; stroke <= 8; stroke++) {
      vi.advanceTimersByTime(40);
      states.push(state(element));
    }
    expect(states).toEqual([
      [true, "out"],
      [true, "back"],
      [false, "out"],
      [false, "back"],
      [true, "out"],
      [true, "back"],
      [false, "out"],
      [false, "back"],
      [false, null],
    ]);
    expect(element.style.getPropertyValue("--ui-refusal-shake-ms")).toBe("");
  });

  it("holds red without moving under reduced motion", () => {
    const element = document.createElement("button");
    refuse(CUE, true, element);
    vi.advanceTimersByTime(319);
    const held = state(element);
    vi.advanceTimersByTime(1);
    expect([held, state(element)]).toEqual([
      [true, null],
      [false, null],
    ]);
  });

  it("restarts a cue already playing on the element", () => {
    const element = document.createElement("button");
    refuse(CUE, false, element);
    vi.advanceTimersByTime(240);
    refuse(CUE, false, element);
    vi.advanceTimersByTime(240);
    expect(state(element)).toEqual([false, "right"]);
  });

  it("stops at once when asked", () => {
    const element = document.createElement("button");
    const stop = refuse(CUE, false, element);
    stop();
    vi.advanceTimersByTime(80);
    expect(state(element)).toEqual([false, null]);
  });

  it("reports a playing cue and stops it from outside", () => {
    const element = document.createElement("button");
    expect(refusing(element)).toBe(false);
    refuse(CUE, false, element);
    expect(refusing(element)).toBe(true);
    stopRefusal(element);
    expect([refusing(element), ...state(element)]).toEqual([false, false, null]);
    stopRefusal(element);
    refuse(CUE, true, element);
    vi.advanceTimersByTime(320);
    expect(refusing(element)).toBe(false);
  });
});

describe("refusalPose", () => {
  it.each<RefusalCue>([CUE, { ...CUE, shakeMs: 40 }, { ...CUE, shakeMs: 40, shakeShape: "yoyo" }])(
    "has the DOM cue's phase every ms of %j",
    (cue) => {
      const element = document.createElement("button");
      refuse(cue, false, element);
      const side = { back: 1, left: -1, out: 1, right: 1 } as const;
      for (let ms = 0; ms <= cue.steps * cue.stepMs; ms++) {
        const pose = refusalPose(cue, false, ms);
        const shake = element.getAttribute("data-ui-refusal-shake");
        expect(pose === null).toBe(shake === null);
        if (pose !== null && shake !== null) {
          expect(pose.tinted).toBe(element.hasAttribute("data-ui-refusal-red"));
          const stroke = shake as keyof typeof side;
          if (cue.shakeShape === "yoyo") {
            // Out moves toward the shake and back toward rest, which CSS animates.
            expect(stroke).toBe(
              Math.floor(ms / (cue.shakeMs ?? cue.stepMs)) % 2 === 0 ? "out" : "back",
            );
          } else {
            expect(Math.sign(pose.shake)).toBe(side[stroke]);
          }
        }
        vi.advanceTimersByTime(1);
      }
    },
  );
});
