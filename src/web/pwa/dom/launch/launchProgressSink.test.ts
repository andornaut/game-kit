import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createLayeredProgress,
  createProgressState,
  type ProgressSnapshot,
} from "../../../../progressState.ts";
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

  it("rejects a boot read share outside 0 to 1", () => {
    const progress = createProgressState();
    for (const bootReadShare of [-0.1, 1.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => launchProgressSink(progress, { bootReadShare })).toThrow(RangeError);
    }
    expect(() => launchProgressSink(progress, { bootReadShare: 0 })).not.toThrow();
  });

  it("holds the run at the boot read share after the reads until boot.ready()", () => {
    const { begin, seen, sink } = setup({ bootReadShare: 0.9 });
    // A launch whose boot part is the run's upper half.
    const bootProgress = vi.fn((done: number, total: number) => {
      sink.report({ phase: done >= total ? "ready" : "booting", value: 0.5 + done / total / 2 });
    });
    sink.bind(bootProgress);
    sink.report({ phase: "installing", value: 0.5 });
    const reads = sink.boot.begin();
    reads.progress(0.5);
    expect(bootProgress).toHaveBeenLastCalledWith(0.45, 1);
    reads.progress(1);
    reads.finish();
    expect(bootProgress).toHaveBeenLastCalledWith(0.9, 1);
    expect(seen.at(-1)).toEqual(active(0.95));

    // A later boot load before the first screen carries the run on from its value.
    const retry = sink.boot.begin();
    expect(seen.at(-1)).toEqual(active(0.95));
    retry.finish();
    expect(seen.at(-1)).toEqual(active(0.95));

    sink.boot.ready();
    expect(bootProgress).toHaveBeenLastCalledWith(1, 1);
    expect(seen.slice(-2)).toEqual([active(1), IDLE]);
    sink.boot.ready();
    expect(bootProgress).toHaveBeenCalledTimes(3);

    // After boot.ready() each boot load shows its own share.
    sink.boot.begin().progress(0.2);
    expect(seen.at(-1)).toEqual(active(0.2));
    expect(begin).toHaveBeenCalledTimes(4);
  });

  it("holds an unbound boot load at its share until boot.ready() finishes it", () => {
    const { seen, sink } = setup({ bootReadShare: 0.8 });
    const reads = sink.boot.begin();
    reads.progress(0.5);
    expect(seen.at(-1)).toEqual(active(0.4));
    reads.progress(1);
    reads.finish();
    expect(seen.at(-1)).toEqual(active(0.8));
    // A later boot load starts at the run's value and never moves it back.
    const retry = sink.boot.begin();
    expect(seen.at(-1)).toEqual(active(0.8));
    retry.progress(0.25);
    expect(seen.at(-1)).toEqual(active(0.8));
    sink.boot.ready();
    expect(seen.slice(-2)).toEqual([active(1), IDLE]);
  });

  it("finishes the run at boot.ready() when the bound launch reports nothing", () => {
    const { seen, sink } = setup({ bootReadShare: 0.9 });
    const bootProgress = vi.fn();
    sink.bind(bootProgress);
    const reads = sink.boot.begin();
    reads.progress(1);
    reads.finish();
    expect(seen.at(-1)).toEqual(active(undefined));
    sink.boot.ready();
    expect(bootProgress).toHaveBeenLastCalledWith(1, 1);
    expect(seen.slice(-2)).toEqual([active(1), IDLE]);
  });

  describe("over a layered bar", () => {
    const HOLD = { fadeMs: 150, fullMs: 250 };

    afterEach(() => {
      vi.useRealTimers();
    });

    // Boot's reads end 740 ms before the first screen while native UI, of unknown total, still
    // loads on the layer beneath the launch's run.
    function boot(options: LaunchProgressSinkOptions) {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const launch = createProgressState();
      const native = createProgressState();
      const bar = createLayeredProgress(globalThis, HOLD, {
        background: native,
        foreground: launch,
      });
      const seen: ProgressSnapshot[] = [];
      bar.subscribe((snapshot) => seen.push(snapshot));
      const sink = launchProgressSink(launch, options);
      sink.bind((done, total) => {
        sink.report({ phase: done >= total ? "ready" : "booting", value: done / total });
      });
      sink.report({ phase: "booting", value: 0 });
      const nativeLoad = native.begin();
      const reads = sink.boot.begin();
      const readsEnd = seen.length;
      reads.progress(1);
      reads.finish();
      vi.advanceTimersByTime(740);
      nativeLoad.finish();
      sink.boot.ready();
      vi.advanceTimersByTime(HOLD.fullMs + HOLD.fadeMs);
      bar.dispose();
      return seen.slice(readsEnd);
    }

    it("holds below full through the gap, then completes and fades at the first screen", () => {
      expect(boot({ bootReadShare: 0.9 })).toEqual([active(0.9), active(1), IDLE]);
    });

    it("without a boot read share completes at the reads and then shows the pending layer", () => {
      expect(boot({})).toEqual([active(1), IDLE, active(undefined), IDLE]);
    });
  });
});
