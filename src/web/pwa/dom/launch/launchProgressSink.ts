import type { ProgressHandle } from "../../../../progressState.ts";
import type { LaunchFailure, LaunchProgress } from "../../index.ts";

// The launch's bootProgress: the boot reads settled, done of total in any unit.
export type BootProgress = (done: number, total: number) => void;

export interface LaunchProgressSinkOptions {
  // What a report after "ready" does. "keep", the default: nothing, so the finished operation
  // stays finished. "reset": it begins a new operation on progress.
  readonly afterReady?: "keep" | "reset";
  // The share of boot's part of the run that boot's reads fill, from 0 to 1, default 1. Below 1,
  // the run stays under way at that share once the reads end, so the bar holds below full with
  // no travelling segment, until boot.ready() completes it at the game's first screen. Throws a
  // RangeError outside 0 to 1.
  readonly bootReadShare?: number;
  // An operation already begun on progress, such as the one a pre-script bar follows, which the
  // launch's reports drive until boot or a retry replaces it.
  readonly startup?: ProgressHandle;
}

export interface LaunchProgressSink {
  // The progress source for the boot loads' watchLoader. After "ready" or boot.ready(), each
  // begin is progress's own. Once bound and before then, the operation it begins becomes the one
  // the launch's reports drive, showing the launch's last value, and its shares go to the bound
  // bootProgress as bootReadShare times share of 1 instead of to the bar, so the bar never moves
  // back between the install and the boot reads. Before bind, with bootReadShare below 1, the
  // operation shows bootReadShare times share. With bootReadShare below 1, finishing a boot load
  // keeps the run under way at its value. ready(): the game's first screen shows. Completes
  // boot's part through the bound bootProgress(1, 1), so the launch reports "ready", and
  // finishes the operation under way at 1 when no "ready" report follows, as with no launch.
  // Idempotent.
  readonly boot: { begin(): ProgressHandle; ready(): void };
  // Routes the boot loads' shares to the launch's bootProgress, once a launch exists.
  bind(bootProgress: BootProgress): void;
  // A first install failed: the operation under way holds the last reported value, 0 before
  // any, with no travelling segment and no full hold, while the failure shows. Nothing after
  // "ready".
  failed(): void;
  // Wraps the page's onFailure: each failure calls failed() before report, and its retry calls
  // retried() before the launch's retry.
  onFailure(report: (failure: LaunchFailure) => void): (failure: LaunchFailure) => void;
  // The launch's onProgress. Begins an operation on progress when none is under way, then shows
  // value. "ready" finishes the operation under way, at value, and begins none.
  report(next: Pick<LaunchProgress, "phase" | "value">): void;
  // A failed first install's retry: the operation under way, or a new one, carries on from the
  // last reported value. Nothing after "ready".
  retried(): void;
}

// Turns the launch's first-install progress callbacks into operations on progress (a
// createProgressState, or a layer of the page's bar).
export function launchProgressSink(
  progress: { begin(): ProgressHandle },
  options: LaunchProgressSinkOptions = {},
): LaunchProgressSink {
  const { afterReady = "keep", bootReadShare = 1 } = options;
  if (!(Number.isFinite(bootReadShare) && bootReadShare >= 0 && bootReadShare <= 1)) {
    throw new RangeError(`Boot read share must be from 0 to 1: ${bootReadShare}`);
  }
  const holds = bootReadShare < 1;
  let shown = options.startup;
  let value: number | undefined;
  let ready = false;
  let booted = false;
  let bootProgress: BootProgress | undefined;

  const failed = () => {
    if (ready) {
      return;
    }
    shown ??= progress.begin();
    shown.progress(value ?? 0);
  };
  const retried = () => {
    if (ready) {
      return;
    }
    shown ??= progress.begin();
    if (value !== undefined) {
      shown.progress(value);
    }
  };
  // A boot load's handle: finishing it ends the run only when the reads fill all of boot's part.
  const bootHandle = (handle: ProgressHandle, share: (value: number) => void): ProgressHandle => ({
    finish() {
      if (!holds) {
        handle.finish();
      }
    },
    progress(next) {
      if (next !== undefined) {
        share(next * bootReadShare);
      }
    },
  });

  return {
    bind(next) {
      bootProgress = next;
    },
    boot: {
      begin() {
        const handle = progress.begin();
        const report = bootProgress;
        if (ready || booted || (report === undefined && !holds)) {
          return handle;
        }
        shown = handle;
        if (value !== undefined) {
          handle.progress(value);
        }
        if (report !== undefined) {
          return bootHandle(handle, (share) => report(share, 1));
        }
        // No launch: the reads show their share of the run directly, never moving back.
        return bootHandle(handle, (share) => {
          value = Math.max(value ?? 0, share);
          handle.progress(value);
        });
      },
      ready() {
        if (booted) {
          return;
        }
        booted = true;
        bootProgress?.(1, 1);
        if (!ready) {
          ready = true;
          shown?.progress(1);
          shown?.finish();
          shown = undefined;
        }
      },
    },
    failed,
    onFailure: (report) => (failure) => {
      failed();
      report({
        ...failure,
        retry() {
          retried();
          failure.retry();
        },
      });
    },
    report({ phase, value: next }) {
      if (ready && afterReady === "keep") {
        return;
      }
      value = next;
      if (phase === "ready") {
        ready = true;
        shown?.progress(next);
        shown?.finish();
        shown = undefined;
        return;
      }
      shown ??= progress.begin();
      shown.progress(next);
    },
    retried,
  };
}
