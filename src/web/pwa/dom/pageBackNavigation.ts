// The page's one platform Back owner: createBackNavigationGuard assembled with the page's close
// watcher, its Exit eligibility read at load and its back-forward cache lifecycle. Each Back it
// keeps on the game goes first to the page's back interceptors (interceptPageBack), such as the
// update offer's, and reaches the game only when none takes it.
import {
  type AppCloseHost,
  backCloseWatcher,
  canExitApp,
  isFirefoxAndroidApp,
  PAGE_BACK_EVENT,
} from "../index.ts";
import {
  type BackNavigationGuard,
  createBackNavigationGuard,
  type DestroyableCloseWatcher,
  type HistoryLike,
  type TimerHost,
} from "./backNavigation.ts";

// The departure a platform confirmation's Exit uses.
export interface PlatformBackExit {
  /** Whether the enabled scope has a known platform departure. */
  canLeave(): boolean;
  /** Attempt the known departure once. True acknowledges a close or observed traversal. */
  leave(): Promise<boolean>;
}

// The page's window, or a fake with the same parts. CloseWatcher is read from it, where the
// browser has one.
export type PageBackHost = AppCloseHost &
  EventTarget &
  TimerHost & {
    readonly history: HistoryLike;
  };

export interface PageBackNavigationOptions {
  /**
   * Called once with the guard's departure when the guard is built, before it is enabled. The
   * function it returns runs first at disposal. Not called where no guard is built.
   */
  readonly bindExit?: (exit: PlatformBackExit) => () => void;
  /**
   * In Firefox for Android's installed app (isFirefoxAndroidApp): "guard" (the default) builds
   * the guard as anywhere else; "skip" builds no guard and adds no listeners, so the browser
   * keeps its own Back. Exit eligibility is read either way.
   */
  readonly firefoxAndroidApp?: "guard" | "skip";
  /**
   * Called on each Back the guard keeps on the game that no interceptor of the host takes
   * (routePageBack), for the game to route. Without it each such Back dispatches a plain Event of
   * type PAGE_BACK_EVENT on the host.
   */
  readonly onBack?: () => void;
  /** The game's history state key (createBackNavigationGuard's stateKey). */
  readonly stateKey: string;
}

export interface PageBackNavigation extends PlatformBackExit {
  /**
   * Whether the page offers Exit: canExitApp, read once as the page navigation was created,
   * before the guard could add a history entry, and kept for the page's life.
   */
  readonly exitOffered: boolean;
  /** Whether a guard was built: false under firefoxAndroidApp "skip" in that app. */
  readonly guarded: boolean;
  /** Releases the binding, disposes the guard and removes both page listeners. Idempotent. */
  dispose(): void;
  /**
   * Whether the game owns platform Back; true from creation. A persisted pageshow enables the
   * guard again while this is true, a departure through leave() included.
   */
  setEnabled(enabled: boolean): void;
}

// The back interceptors per host, in registration order.
const interceptors = new WeakMap<object, (() => boolean)[]>();

// Registers intercept for host's Back: routePageBack offers it each Back before the game's route,
// so it runs before the game's onBack and every game PAGE_BACK_EVENT listener, whenever those
// were registered. Returning true takes the Back, which then reaches nothing else. The interceptor
// registered last is asked first. Returns an idempotent disposer.
export function interceptPageBack(host: object, intercept: () => boolean): () => void {
  const registered = interceptors.get(host) ?? [];
  interceptors.set(host, registered);
  // A distinct entry per registration, so a disposer removes only its own.
  const entry = () => intercept();
  registered.push(entry);
  return () => {
    const at = registered.indexOf(entry);
    if (at !== -1) {
      registered.splice(at, 1);
    }
  };
}

// Routes one Back on host as the page's Back owner does: offers it to host's interceptors, newest
// first, and unless one takes it calls onBack, by default dispatching a plain Event of type
// PAGE_BACK_EVENT on host. A game's own guard routes through it, and a test stands in for a Back
// with it.
export function routePageBack(
  host: EventTarget,
  onBack: () => void = () => host.dispatchEvent(new Event(PAGE_BACK_EVENT)),
): void {
  // A copy, so an interceptor that disposes itself or another skips none.
  for (const intercept of [...(interceptors.get(host) ?? [])].reverse()) {
    if (intercept()) {
      return;
    }
  }
  onBack();
}

// The live page navigation per window and state key, so a second setup (a relaunch or a hot
// module reload) disposes the first.
const live = new WeakMap<object, Map<string, PageBackNavigation>>();

// The page navigation createPageBackNavigation built last for host and has not disposed, so any
// module can reach the page's Back owner, its exitOffered, canLeave and leave included, without
// holding it. undefined before one is built and after its disposal.
export function currentPageBackNavigation(host: object): PageBackNavigation | undefined {
  return [...(live.get(host)?.values() ?? [])].at(-1);
}

function closeWatcherOf(host: object): (() => DestroyableCloseWatcher) | undefined {
  const CloseWatcher = (host as { CloseWatcher?: new () => DestroyableCloseWatcher }).CloseWatcher;
  return CloseWatcher === undefined ? undefined : () => new CloseWatcher();
}

const persisted = (event: Event) => (event as Partial<PageTransitionEvent>).persisted === true;

// Builds the page's Back guard once and enables it: the close watcher is backCloseWatcher's for
// the host, and Exit eligibility is read before the guard exists. Each Back the guard keeps goes
// through routePageBack: to the host's interceptors, then to onBack, or by default to a
// PAGE_BACK_EVENT Event dispatched on the host. A persisted pageshow enables the guard again
// while setEnabled's last value is true. A non-persisted pagehide disposes it.
// An earlier live page navigation for the same host and stateKey is disposed first.
export function createPageBackNavigation(
  { bindExit, firefoxAndroidApp = "guard", onBack, stateKey }: PageBackNavigationOptions,
  host: PageBackHost,
): PageBackNavigation {
  let perHost = live.get(host);
  if (perHost === undefined) {
    perHost = new Map();
    live.set(host, perHost);
  }
  perHost.get(stateKey)?.dispose();

  const { userAgent } = host.navigator;
  const createCloseWatcher = backCloseWatcher(userAgent, closeWatcherOf(host));
  const exitOffered = canExitApp(createCloseWatcher, host);
  const skip =
    firefoxAndroidApp === "skip" &&
    isFirefoxAndroidApp(userAgent, (query) => host.matchMedia(query).matches);

  // Built before any listener of the page navigation's own, and bound before it is enabled.
  const guard: BackNavigationGuard | undefined = skip
    ? undefined
    : createBackNavigationGuard(
        {
          createCloseWatcher,
          history: host.history,
          onBack: () => routePageBack(host, onBack),
          stateKey,
          timer: host,
        },
        host,
      );
  const release =
    guard === undefined
      ? undefined
      : bindExit?.({ canLeave: () => guard.canLeave(), leave: () => guard.leave() });
  let disposed = false;
  let wanted = true;

  const onPageShow = (event: Event) => {
    if (persisted(event) && wanted) {
      guard?.setEnabled(true);
    }
  };
  const onPageHide = (event: Event) => {
    if (!persisted(event)) {
      navigation.dispose();
    }
  };

  const navigation: PageBackNavigation = {
    canLeave: () => guard?.canLeave() ?? false,
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      if (perHost.get(stateKey) === navigation) {
        perHost.delete(stateKey);
      }
      if (guard === undefined) {
        return;
      }
      host.removeEventListener("pagehide", onPageHide);
      host.removeEventListener("pageshow", onPageShow);
      try {
        release?.();
      } finally {
        guard.dispose();
      }
    },
    exitOffered,
    guarded: guard !== undefined,
    leave: () => guard?.leave() ?? Promise.resolve(false),
    setEnabled(enabled) {
      if (!disposed) {
        wanted = enabled;
        guard?.setEnabled(enabled);
      }
    },
  };
  // Deleted first, so the latest navigation is last in insertion order.
  perHost.delete(stateKey);
  perHost.set(stateKey, navigation);
  if (guard !== undefined) {
    host.addEventListener("pagehide", onPageHide);
    host.addEventListener("pageshow", onPageShow);
    guard.setEnabled(true);
  }
  return navigation;
}
