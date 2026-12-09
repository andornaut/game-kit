import { describe, expect, it, vi } from "vitest";

import { createProgressState, type ProgressSnapshot } from "../../../../progressState.ts";
import type { LaunchFailure } from "../../index.ts";
import { launchProgressSink, type LaunchProgressSinkOptions } from "./launchProgressSink.ts";

function setup(options?: LaunchProgressSinkOptions) {
  const progress = createProgressState();
  const seen: ProgressSnapshot[] = [];
  progress.subscribe((snapshot) => seen.push(snapshot));
  seen.length = 0;
  const begin = vi.spyOn(progress, "begin");
  const sink = launchProgressSink(progress, options);
  return { begin, progress, seen, sink };
}

const active = (value: number | undefined) => ({ active: true, value });
const IDLE = { active: false, value: undefined };

describe("launchProgressSink", () => {
  it("begins one operation for the reports and finishes it at ready", () => {
    const { begin, seen, sink } = setup();
    sink.report({ phase: "installing", value: 0.25 });
    sink.report({ phase: "booting", value: 0.5 });
    sink.report({ phase: "ready", value: 1 });
    expect(begin).toHaveBeenCalledOnce();
    expect(seen).toEqual([active(undefined), active(0.25), active(0.5), active(1), IDLE]);
  });

  it("begins nothing for a ready report with no operation under way", () => {
    const { begin, seen, sink } = setup();
    sink.report({ phase: "ready", value: 1 });
    expect(begin).not.toHaveBeenCalled();
    expect(seen).toEqual([]);
  });

  it("keeps a finished launch finished by default, and resets on request", () => {
    const kept = setup();
    kept.sink.report({ phase: "booting", value: 0.5 });
    kept.sink.report({ phase: "ready", value: 1 });
    kept.sink.report({ phase: "booting", value: 0.2 });
    expect(kept.begin).toHaveBeenCalledOnce();
    expect(kept.seen.at(-1)).toEqual(IDLE);

    const reset = setup({ afterReady: "reset" });
    reset.sink.report({ phase: "booting", value: 0.5 });
    reset.sink.report({ phase: "ready", value: 1 });
    reset.sink.report({ phase: "booting", value: 0.2 });
    expect(reset.begin).toHaveBeenCalledTimes(2);
    expect(reset.seen.at(-1)).toEqual(active(0.2));
  });

  it("drives a startup operation, holds its value on failure and resumes on retry", () => {
    const progress = createProgressState();
    const startup = progress.begin();
    const seen: ProgressSnapshot[] = [];
    progress.subscribe((snapshot) => seen.push(snapshot));
    const sink = launchProgressSink(progress, { startup });
    const report = vi.fn<(failure: LaunchFailure) => void>();
    const retry = vi.fn();
    const onFailure = sink.onFailure(report);

    sink.report({ phase: "installing", value: 0.4 });
    onFailure({ reason: "network", retry });
    // The bar holds the last value under Loading failed: no segment travels, nothing completes.
    expect(seen).toEqual([active(undefined), active(0.4)]);
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: "network" }));

    report.mock.calls[0]![0].retry();
    expect(retry).toHaveBeenCalledOnce();
    expect(seen).toHaveLength(2);
    sink.report({ phase: "installing", value: 0.6 });
    expect(seen.at(-1)).toEqual(active(0.6));
  });

  it("holds an empty bar on a failure before any report, and nothing after ready", () => {
    const early = setup();
    early.sink.failed();
    early.sink.retried();
    expect(early.seen).toEqual([active(undefined), active(0)]);

    const progress = createProgressState();
    const startup = progress.begin();
    const seen: ProgressSnapshot[] = [];
    progress.subscribe((snapshot) => seen.push(snapshot));
    launchProgressSink(progress, { startup }).failed();
    expect(seen).toEqual([active(undefined), active(0)]);

    const late = setup();
    late.sink.report({ phase: "booting", value: 0.5 });
    late.sink.report({ phase: "ready", value: 1 });
    late.sink.failed();
    late.sink.retried();
    expect(late.seen.at(-1)).toEqual(IDLE);
    expect(late.begin).toHaveBeenCalledOnce();
  });

  it("hands boot's operation the launch's value and routes its shares to bootProgress", () => {
    const { begin, seen, sink } = setup();
    // Before bind, boot's loads show their own share.
    const unbound = sink.boot.begin();
    unbound.progress(0.3);
    expect(seen.at(-1)).toEqual(active(0.3));
    unbound.finish();

    const bootProgress = vi.fn((done: number, total: number) => {
      sink.report({ phase: done >= total ? "ready" : "booting", value: 0.5 + done / 2 });
    });
    sink.bind(bootProgress);
    sink.report({ phase: "installing", value: 0.5 });
    const boot = sink.boot.begin();
    expect(seen.at(-1)).toEqual(active(0.5));
    boot.progress(0.5);
    expect(bootProgress).toHaveBeenLastCalledWith(0.5, 1);
    expect(seen.at(-1)).toEqual(active(0.75));
    boot.progress(undefined);
    expect(bootProgress).toHaveBeenCalledOnce();
    boot.progress(1);
    expect(seen.slice(-2)).toEqual([active(1), IDLE]);
    boot.finish();

    // After ready a later load, such as a retry, shows its own share again.
    const later = sink.boot.begin();
    later.progress(0.2);
    expect(seen.at(-1)).toEqual(active(0.2));
    expect(bootProgress).toHaveBeenCalledTimes(2);
    expect(begin).toHaveBeenCalledTimes(4);
  });
});
