import { describe, expect, it, vi } from "vitest";

import { createLaunchFailureState, type LaunchFailureSnapshot } from "./installFailure.ts";

describe("createLaunchFailureState", () => {
  it("replays failure and consumes retry before synchronous notification and dispatch", async () => {
    const source = createLaunchFailureState();
    const order: string[] = [];
    const seen: LaunchFailureSnapshot[] = [];
    source.reportFailure({ reason: "network", retry: () => order.push("retry") });
    const unsubscribe = source.subscribe((snapshot) => {
      order.push(snapshot.state.kind);
      seen.push(snapshot);
      if (snapshot.state.kind === "loading") {
        void snapshot.retry();
      }
    });
    const failure = seen[0]!;
    await failure.retry();
    await failure.retry();
    expect(order).toEqual(["failed", "loading", "retry"]);
    expect(seen.map(({ state }) => state)).toEqual([
      { attempt: 1, error: "network", kind: "failed" },
      { attempt: 1, kind: "loading" },
    ]);
    expect(seen[1]!.retry).toBe(failure.retry);

    unsubscribe();
    source.reportFailure({ reason: "verification", retry() {} });
    expect(seen).toHaveLength(2);
    source.subscribe(({ state }) =>
      expect(state).toEqual({ attempt: 2, error: "verification", kind: "failed" }),
    );
  });

  it("suppresses superseded dispatch and delivers a reentrant replacement in order", async () => {
    const source = createLaunchFailureState();
    const stale = vi.fn();
    const next = vi.fn();
    source.subscribe(({ state }) => {
      if (state.kind === "loading") {
        source.reportFailure({ reason: "verification", retry: next });
      }
    });
    const seen: LaunchFailureSnapshot[] = [];
    source.subscribe((snapshot) => seen.push(snapshot));
    source.reportFailure({ reason: "network", retry: stale });
    await seen[0]!.retry();
    expect(stale).not.toHaveBeenCalled();
    expect(seen.map(({ state }) => state)).toEqual([
      { attempt: 1, error: "network", kind: "failed" },
      { attempt: 2, error: "verification", kind: "failed" },
    ]);
  });

  it("invalidates retained retry actions and ignores late reports after disposal", async () => {
    const source = createLaunchFailureState();
    const retry = vi.fn();
    const seen: LaunchFailureSnapshot[] = [];
    source.subscribe((snapshot) => {
      seen.push(snapshot);
      if (snapshot.state.kind === "loading") {
        source.dispose();
      }
    });
    source.reportFailure({ reason: "network", retry });
    await seen[0]!.retry();
    await seen[0]!.retry();
    source.reportFailure({ reason: "network", retry });
    const late = vi.fn();
    source.subscribe(late);
    expect(seen).toHaveLength(2);
    expect(retry).not.toHaveBeenCalled();
    expect(late).not.toHaveBeenCalled();
  });

  it("dispatches despite a listener error and keeps a synchronous retry failure current", async () => {
    const source = createLaunchFailureState();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      source.subscribe(({ state }) => {
        if (state.kind === "loading") {
          throw new Error("observer");
        }
      });
      const seen: LaunchFailureSnapshot[] = [];
      source.subscribe((snapshot) => seen.push(snapshot));
      source.reportFailure({
        reason: "network",
        retry: () => source.reportFailure({ reason: "verification", retry() {} }),
      });
      await seen[0]!.retry();
      expect(seen.map(({ state }) => state.kind)).toEqual(["failed", "loading", "failed"]);
      expect(seen[2]!.state).toEqual({ attempt: 2, error: "verification", kind: "failed" });
      expect(log).toHaveBeenCalledOnce();
    } finally {
      log.mockRestore();
    }
  });
});
