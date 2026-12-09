// The page's visibility, as document reports it, so tests can pass a fake.
export interface VisibilitySource extends EventTarget {
  readonly visibilityState: DocumentVisibilityState;
}

// Calls onChange with whether the page is visible, once per change, until the returned function
// is called. pagehide counts as hidden and pageshow rechecks, for a page leaving or returning
// from the back-forward cache without a visibilitychange. eventTarget is the page's window.
export function watchVisibility(
  eventTarget: EventTarget,
  visibilitySource: VisibilitySource,
  onChange: (visible: boolean) => void,
): () => void {
  let lastHidden = visibilitySource.visibilityState === "hidden";
  const report = (hidden: boolean) => {
    if (hidden === lastHidden) {
      return;
    }
    lastHidden = hidden;
    onChange(!hidden);
  };
  const recheck = () => report(visibilitySource.visibilityState === "hidden");
  const hide = () => report(true);
  visibilitySource.addEventListener("visibilitychange", recheck);
  eventTarget.addEventListener("pagehide", hide);
  eventTarget.addEventListener("pageshow", recheck);
  return () => {
    visibilitySource.removeEventListener("visibilitychange", recheck);
    eventTarget.removeEventListener("pagehide", hide);
    eventTarget.removeEventListener("pageshow", recheck);
  };
}

// Calls onHide for every hidden visibilitychange and every pagehide. The returned function
// removes both listeners. eventTarget is the page's window.
export function watchPageHideSignals(
  eventTarget: EventTarget,
  visibilitySource: VisibilitySource,
  onHide: () => void,
): () => void {
  const hide = () => onHide();
  const visibilityChanged = () => {
    if (visibilitySource.visibilityState === "hidden") {
      hide();
    }
  };
  visibilitySource.addEventListener("visibilitychange", visibilityChanged);
  eventTarget.addEventListener("pagehide", hide);
  return () => {
    visibilitySource.removeEventListener("visibilitychange", visibilityChanged);
    eventTarget.removeEventListener("pagehide", hide);
  };
}

// Delivers every visibilitychange and, when supplied, each pagehide on the other target.
// The callback receives the original event during dispatch. The return value removes the listeners.
export function watchVisibilitySignals(
  targets: { readonly visibilityTarget: EventTarget; readonly pageHideTarget?: EventTarget | null },
  onSignal: (event: Event) => void,
): () => void {
  const { pageHideTarget, visibilityTarget } = targets;
  const listener = (event: Event) => onSignal(event);
  visibilityTarget.addEventListener("visibilitychange", listener);
  pageHideTarget?.addEventListener("pagehide", listener);
  return () => {
    visibilityTarget.removeEventListener("visibilitychange", listener);
    pageHideTarget?.removeEventListener("pagehide", listener);
  };
}

// Whether a pagehide or pageshow event puts the page into, or brings it back from, the
// back-forward cache. A plain Event, as a test dispatches, counts as not persisted.
function persistedPage(event: Event): boolean {
  return (event as Partial<PageTransitionEvent>).persisted === true;
}

// Calls onTeardown once, on the first pagehide that does not keep the page in the back-forward
// cache (persisted false), and then stops listening. A persisted pagehide is ignored: the page may
// return through pageshow. Listens from the call. The returned function stops listening, once or
// many times, from inside onTeardown too. eventTarget is the page's window.
export function watchPageTeardown(eventTarget: EventTarget, onTeardown: () => void): () => void {
  let stopped = false;
  const stop = () => {
    if (!stopped) {
      stopped = true;
      eventTarget.removeEventListener("pagehide", onPageHide);
    }
  };
  function onPageHide(event: Event): void {
    if (!persistedPage(event)) {
      stop();
      onTeardown();
    }
  }
  eventTarget.addEventListener("pagehide", onPageHide);
  return stop;
}
