import type { ProgressHandle } from "../../../../progressState.ts";
import type { LaunchFailure, LaunchProgress } from "../../index.ts";

// The launch's bootProgress: the boot reads settled, done of total in any unit.
export type BootProgress = (done: number, total: number) => void;

export interface LaunchProgressSinkOptions {
  // What a report after "ready" does. "keep", the default: nothing, so the finished operation
  // stays finished. "reset": it begins a new operation on progress.
  readonly afterReady?: "keep" | "reset";
  // An operation already begun on progress, such as the one a pre-script bar follows, which the
  // launch's reports drive until boot or a retry replaces it.
  readonly startup?: ProgressHandle;
}

export interface LaunchProgressSink {
  // The progress source for the boot loads' watchLoader. Before bind, and after "ready", each
  // begin is progress's own. Once bound and before "ready", the operation it begins becomes the
  // one the launch's reports drive, showing the launch's last value, and its shares go to the
  // bound bootProgress as share of 1 instead of to the bar, so the bar never moves back between
  // the install and the boot reads.
  readonly boot: { begin(): ProgressHandle };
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
  const { afterReady = "keep" } = options;
  let shown = options.startup;
  let value: number | undefined;
  let ready = false;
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

  return {
    bind(next) {
      bootProgress = next;
    },
    boot: {
      begin() {
        const handle = progress.begin();
        const report = bootProgress;
        if (report === undefined || ready) {
          return handle;
        }
        shown = handle;
        if (value !== undefined) {
          handle.progress(value);
        }
        return {
          finish: () => handle.finish(),
          progress(share) {
            if (share !== undefined) {
              report(share, 1);
            }
          },
        };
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
