type Listener<T> = (value: T) => void;

export interface ReplayState<T> {
  // The latest report, or undefined before any. Reading never clears it.
  current(): T | undefined;
  // Records value and passes it to every listener, including a repeat of the same value.
  report(value: T): void;
  subscribe(listener: Listener<T>): () => void;
  // The first report, once per state, then undefined. Independent of current and subscribe.
  take(): T | undefined;
}

// A pushed launch notice kept for late readers, such as onRequireNewer or onNetworkPlay. It needs
// no launch, so a page without one reports its own value, for example "unavailable".
export function createReplayState<T>(): ReplayState<T> {
  const listeners = new Set<Listener<T>>();
  let latest: { readonly value: T } | undefined;
  let first: { readonly value: T } | undefined;
  let taken = false;

  const notify = (listener: Listener<T>, value: T) => {
    try {
      listener(value);
    } catch (error) {
      console.error("Replay state callback failed.", error);
    }
  };

  return {
    current: () => latest?.value,
    report(value) {
      const report = { value };
      latest = report;
      first ??= report;
      for (const listener of [...listeners]) {
        // A listener's own report has already reached every listener.
        if (latest !== report) {
          break;
        }
        if (listeners.has(listener)) {
          notify(listener, value);
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      if (latest !== undefined) {
        notify(listener, latest.value);
      }
      return () => listeners.delete(listener);
    },
    take() {
      if (taken || first === undefined) {
        return undefined;
      }
      taken = true;
      return first.value;
    },
  };
}
