import type { LoadingAttemptState } from "../../../../load/index.ts";
import type { LaunchFailure } from "../../index.ts";

export interface LaunchFailureSnapshot {
  readonly state: LoadingAttemptState;
  readonly retry: () => Promise<void>;
}

type Listener = (snapshot: LaunchFailureSnapshot) => void;

export interface LaunchFailureState {
  dispose(): void;
  reportFailure(failure: LaunchFailure): void;
  subscribe(listener: Listener): () => void;
}

function notify(listener: Listener, snapshot: LaunchFailureSnapshot): void {
  try {
    listener(snapshot);
  } catch (error) {
    console.error("Launch failure state callback failed.", error);
  }
}

// Adapts first-install failures for a page-owned presenter. Retry resolves after dispatch.
export function createLaunchFailureState(): LaunchFailureState {
  const listeners = new Set<Listener>();
  let current: LaunchFailureSnapshot | undefined;
  let attempt = 0;
  let disposed = false;

  const publish = (snapshot: LaunchFailureSnapshot) => {
    current = snapshot;
    for (const listener of [...listeners]) {
      if (current !== snapshot) {
        break;
      }
      if (listeners.has(listener)) {
        notify(listener, snapshot);
      }
    }
  };

  return {
    dispose() {
      disposed = true;
      current = undefined;
      listeners.clear();
    },
    reportFailure(failure) {
      if (disposed) {
        return;
      }
      const id = ++attempt;
      const failed: LaunchFailureSnapshot = {
        async retry() {
          if (current !== failed) {
            return;
          }
          const loading: LaunchFailureSnapshot = {
            retry: failed.retry,
            state: { attempt: id, kind: "loading" },
          };
          publish(loading);
          if (current === loading) {
            failure.retry();
          }
        },
        state: { attempt: id, error: failure.reason, kind: "failed" },
      };
      publish(failed);
    },
    subscribe(listener) {
      if (disposed) {
        return () => {};
      }
      listeners.add(listener);
      if (current !== undefined) {
        notify(listener, current);
      }
      return () => listeners.delete(listener);
    },
  };
}
