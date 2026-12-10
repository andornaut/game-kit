import { describe, expect, it, vi } from "vitest";

import { PAGE_BACK_EVENT } from "../backNavigation.ts";
import {
  createPageBackNavigation,
  currentPageBackNavigation,
  interceptPageBack,
  type PageBackHost,
  type PlatformBackExit,
  routePageBack,
} from "./pageBackNavigation.ts";

const CHROME_ANDROID = "Mozilla/5.0 (Linux; Android 14) Chrome/142.0 Mobile Safari/537.36";
const FIREFOX_ANDROID = "Mozilla/5.0 (Android 14; Mobile; rv:149.0) Gecko/149.0 Firefox/149.0";

class FakeCloseWatcher extends EventTarget {
  destroyed = false;
  destroy() {
    this.destroyed = true;
  }
}

// A window with an installed app's display mode, a one-entry history and CloseWatcher.
class FakePage extends EventTarget {
  readonly order: string[] = [];
  readonly watchers: FakeCloseWatcher[] = [];
  closed = false;
  readonly history = { length: 1, pushState: vi.fn(), state: null as unknown };
  readonly navigator: { maxTouchPoints: number; userAgent: string };
  readonly CloseWatcher: (new () => FakeCloseWatcher) | undefined;
  constructor(userAgent = CHROME_ANDROID, closeWatcher = true) {
    super();
    this.navigator = { maxTouchPoints: 5, userAgent };
    const { order, watchers } = this;
    this.CloseWatcher = closeWatcher
      ? class extends FakeCloseWatcher {
          constructor() {
            super();
            order.push("watcher");
            watchers.push(this);
          }
        }
      : undefined;
  }
  close() {
    this.closed = true;
  }
  matchMedia(query: string) {
    this.order.push("media");
    return { matches: query.includes("standalone") };
  }
  setTimeout(handler: () => void) {
    handler();
  }
  latest() {
    return this.watchers.at(-1);
  }
}

function transition(type: "pagehide" | "pageshow", persisted: boolean): Event {
  return Object.assign(new Event(type), { persisted });
}

function setup(page: FakePage, options: { firefoxAndroidApp?: "guard" | "skip" } = {}) {
  const onBack = vi.fn();
  const release = vi.fn();
  const bindExit = vi.fn<(exit: PlatformBackExit) => () => void>(() => release);
  const navigation = createPageBackNavigation(
    { bindExit, onBack, stateKey: "gameBack", ...options },
    page as unknown as PageBackHost,
  );
  return { bindExit, navigation, onBack, release };
}

describe("createPageBackNavigation", () => {
  it("reads Exit eligibility once, before the guard, and keeps it for the page's life", () => {
    const page = new FakePage();
    const { navigation, onBack } = setup(page);
    expect(page.order.indexOf("media")).toBeLessThan(page.order.indexOf("watcher"));
    page.history.length = 3;
    expect(navigation.exitOffered).toBe(true);
    expect(navigation.guarded).toBe(true);

    page.latest()?.dispatchEvent(new Event("close"));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("dispatches PAGE_BACK_EVENT on the window for each kept Back without onBack", () => {
    const page = new FakePage();
    const heard = vi.fn();
    page.addEventListener("back-pressed", heard);
    const navigation = createPageBackNavigation(
      { stateKey: "gameBack" },
      page as unknown as PageBackHost,
    );
    expect(PAGE_BACK_EVENT).toBe("back-pressed");

    page.latest()?.dispatchEvent(new Event("close"));
    expect(heard).toHaveBeenCalledOnce();
    expect(heard.mock.calls[0]?.[0]).toMatchObject({ type: PAGE_BACK_EVENT });
    navigation.dispose();
  });

  it("offers each kept Back to the window's interceptors first, newest first, onBack or not", () => {
    for (const onBack of [vi.fn(), undefined]) {
      const page = new FakePage();
      const heard = vi.fn();
      // Registered first, capture included: an interceptor still runs before it.
      page.addEventListener(PAGE_BACK_EVENT, heard, true);
      const asked: string[] = [];
      let takes = true;
      const releaseOld = interceptPageBack(page, () => {
        asked.push("old");
        return false;
      });
      const navigation = createPageBackNavigation(
        { stateKey: "gameBack", ...(onBack === undefined ? {} : { onBack }) },
        page as unknown as PageBackHost,
      );
      const releaseNew = interceptPageBack(page, () => {
        asked.push("new");
        return takes;
      });
      const routed = () => (onBack === undefined ? heard : onBack).mock.calls.length;

      page.latest()?.dispatchEvent(new Event("close"));
      expect(asked).toEqual(["new"]);
      expect(routed()).toBe(0);
      expect(heard).not.toHaveBeenCalled();
      takes = false;
      page.latest()?.dispatchEvent(new Event("close"));
      expect(asked).toEqual(["new", "new", "old"]);
      expect(routed()).toBe(1);
      releaseNew();
      releaseNew();
      releaseOld();
      page.latest()?.dispatchEvent(new Event("close"));
      expect(asked).toHaveLength(3);
      expect(routed()).toBe(2);
      navigation.dispose();
    }
  });

  it("routes a Back outside the guard as the guard does", () => {
    const page = new EventTarget();
    const heard = vi.fn();
    page.addEventListener(PAGE_BACK_EVENT, heard);
    const route = vi.fn();
    routePageBack(page);
    routePageBack(page, route);
    expect(heard).toHaveBeenCalledOnce();
    expect(route).toHaveBeenCalledOnce();
    const release = interceptPageBack(page, () => true);
    // Interceptors are per host.
    routePageBack(new EventTarget(), route);
    expect(route).toHaveBeenCalledTimes(2);
    routePageBack(page);
    routePageBack(page, route);
    expect(heard).toHaveBeenCalledOnce();
    expect(route).toHaveBeenCalledTimes(2);
    release();
  });

  it("is reachable from the page as the last live navigation built for it", () => {
    const page = new FakePage();
    expect(currentPageBackNavigation(page)).toBeUndefined();
    const { navigation } = setup(page);
    expect(currentPageBackNavigation(page)).toBe(navigation);
    expect(currentPageBackNavigation(page)?.exitOffered).toBe(true);
    expect(currentPageBackNavigation(new FakePage())).toBeUndefined();

    const other = createPageBackNavigation(
      { onBack: vi.fn(), stateKey: "otherBack" },
      page as unknown as PageBackHost,
    );
    expect(currentPageBackNavigation(page)).toBe(other);
    // A relaunch under the first key replaces it and becomes the latest.
    const { navigation: relaunched } = setup(page);
    expect(currentPageBackNavigation(page)).toBe(relaunched);
    relaunched.dispose();
    expect(currentPageBackNavigation(page)).toBe(other);
    other.dispose();
    expect(currentPageBackNavigation(page)).toBeUndefined();
    expect(navigation).not.toBe(relaunched);
  });

  it("binds the guard's departure before enabling it and leaves through it", async () => {
    const page = new FakePage();
    const { bindExit, navigation } = setup(page);
    const exit = bindExit.mock.calls[0]?.[0];
    expect(exit?.canLeave()).toBe(true);
    expect(navigation.canLeave()).toBe(true);
    expect(await exit?.leave()).toBe(true);
    expect(page.closed).toBe(true);
  });

  it("owns Back again after leave() and a persisted pageshow", async () => {
    const page = new FakePage();
    const { navigation, onBack } = setup(page);
    expect(await navigation.leave()).toBe(true);
    expect(page.latest()?.destroyed).toBe(true);
    page.closed = false;

    page.dispatchEvent(transition("pagehide", true));
    page.dispatchEvent(transition("pageshow", false));
    expect(page.latest()?.destroyed).toBe(true);
    page.dispatchEvent(transition("pageshow", true));
    expect(page.watchers).toHaveLength(2);
    page.latest()?.dispatchEvent(new Event("close"));
    expect(onBack).toHaveBeenCalledOnce();
    expect(navigation.canLeave()).toBe(true);
  });

  it("keeps a disabled guard disabled across a persisted pageshow", () => {
    const page = new FakePage();
    const { navigation } = setup(page);
    navigation.setEnabled(false);
    page.dispatchEvent(transition("pagehide", true));
    page.dispatchEvent(transition("pageshow", true));
    expect(page.watchers).toHaveLength(1);
    expect(page.latest()?.destroyed).toBe(true);
    navigation.setEnabled(true);
    expect(page.watchers).toHaveLength(2);
  });

  it("disposes on a non-persisted pagehide, removing both listeners, and again does nothing", () => {
    const page = new FakePage();
    const removed = vi.spyOn(page, "removeEventListener");
    const { navigation, release } = setup(page);
    page.dispatchEvent(transition("pagehide", true));
    expect(release).not.toHaveBeenCalled();
    page.dispatchEvent(transition("pagehide", false));
    expect(release).toHaveBeenCalledOnce();
    expect(page.latest()?.destroyed).toBe(true);
    expect(removed.mock.calls.map(([type]) => type)).toEqual(
      expect.arrayContaining(["pagehide", "pageshow"]),
    );

    navigation.dispose();
    page.dispatchEvent(transition("pageshow", true));
    navigation.setEnabled(true);
    expect(page.watchers).toHaveLength(1);
    expect(release).toHaveBeenCalledOnce();
    expect(navigation.canLeave()).toBe(false);
  });

  it("disposes the earlier page navigation for the same window and key on re-setup", () => {
    const page = new FakePage();
    const first = setup(page);
    const second = setup(page);
    expect(first.release).toHaveBeenCalledOnce();
    expect(page.watchers[0]?.destroyed).toBe(true);
    expect(page.latest()?.destroyed).toBe(false);

    first.navigation.dispose();
    expect(second.release).not.toHaveBeenCalled();
    page.dispatchEvent(transition("pagehide", false));
    expect(second.release).toHaveBeenCalledOnce();
  });

  it("skips Firefox for Android's installed app only when asked", async () => {
    const skipped = new FakePage(FIREFOX_ANDROID);
    const added = vi.spyOn(skipped, "addEventListener");
    const skip = setup(skipped, { firefoxAndroidApp: "skip" });
    expect(skipped.order).toContain("media");
    expect({
      bound: skip.bindExit.mock.calls.length,
      canLeave: skip.navigation.canLeave(),
      exitOffered: skip.navigation.exitOffered,
      guarded: skip.navigation.guarded,
      left: await skip.navigation.leave(),
      listeners: added.mock.calls.length,
    }).toEqual({
      bound: 0,
      canLeave: false,
      exitOffered: false,
      guarded: false,
      left: false,
      listeners: 0,
    });
    skip.navigation.dispose();

    const guarded = new FakePage(FIREFOX_ANDROID);
    const guardedAdded = vi.spyOn(guarded, "addEventListener");
    const kept = setup(guarded);
    expect(kept.navigation.guarded).toBe(true);
    expect(kept.bindExit).toHaveBeenCalledOnce();
    expect(guarded.watchers).toHaveLength(0);
    expect(guardedAdded.mock.calls.map(([type]) => type)).toEqual(
      expect.arrayContaining(["pagehide", "pageshow", "pointerup"]),
    );
  });
});
