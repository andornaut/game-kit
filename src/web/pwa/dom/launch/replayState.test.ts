import { describe, expect, it, vi } from "vitest";

import { createReplayState } from "./replayState.ts";

describe("createReplayState", () => {
  it("replays the latest report and forwards every report to every listener", () => {
    const state = createReplayState<"unavailable" | "updating">();
    const early = vi.fn();
    state.subscribe(early);
    expect(early).not.toHaveBeenCalled();
    expect(state.current()).toBeUndefined();
    state.report("updating");
    state.report("updating");
    state.report("unavailable");
    const late = vi.fn();
    const stop = state.subscribe(late);
    expect(early.mock.calls).toEqual([["updating"], ["updating"], ["unavailable"]]);
    expect(late.mock.calls).toEqual([["unavailable"]]);
    expect(state.current()).toBe("unavailable");
    expect(state.current()).toBe("unavailable");

    stop();
    state.report("updating");
    expect(late).toHaveBeenCalledOnce();
    expect(early).toHaveBeenCalledTimes(4);
  });

  it("takes the first report once without clearing current or replay", () => {
    const state = createReplayState<{ reason: "quota" | "unsupported" }>();
    expect(state.take()).toBeUndefined();
    const first = { reason: "unsupported" } as const;
    state.report(first);
    state.report({ reason: "quota" });
    expect(state.take()).toBe(first);
    expect(state.take()).toBeUndefined();
    state.report({ reason: "unsupported" });
    expect(state.take()).toBeUndefined();
    expect(state.current()).toEqual({ reason: "unsupported" });
    const late = vi.fn();
    state.subscribe(late);
    expect(late).toHaveBeenCalledOnce();
  });

  it("skips a listener removed during delivery and delivers a reentrant report once", () => {
    const state = createReplayState<number>();
    const seen: number[] = [];
    let stopLast: () => void = () => {};
    state.subscribe((value) => {
      if (value === 1) {
        stopLast();
      } else if (value === 2) {
        state.report(3);
      }
    });
    state.subscribe((value) => seen.push(value));
    stopLast = state.subscribe(() => seen.push(-1));
    state.report(1);
    state.report(2);
    expect(seen).toEqual([1, 3]);
    expect(state.current()).toBe(3);
  });

  it("keeps notifying after a listener throws", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const state = createReplayState<string>();
      state.subscribe(() => {
        throw new Error("observer");
      });
      const next = vi.fn();
      state.subscribe(next);
      state.report("unavailable");
      expect(next).toHaveBeenCalledExactlyOnceWith("unavailable");
      expect(log).toHaveBeenCalledOnce();
    } finally {
      log.mockRestore();
    }
  });
});
