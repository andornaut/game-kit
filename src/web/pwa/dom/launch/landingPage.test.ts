import { describe, expect, it, vi } from "vitest";

import { DEFAULT_SERVICE_WORKER_FILE_NAME, DEFAULT_SERVICE_WORKER_URL } from "../../index.ts";
import { type LandingPageHost, setupLandingPage } from "./landingPage.ts";

const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14) Chrome/142.0 Mobile Safari/537.36";

class FakeDialog extends EventTarget {
  querySelector() {
    return null;
  }
}

class FakeButton extends EventTarget {
  hidden = true;
}

// A window whose document holds the given elements by id, recording install listeners and
// element lookups in order.
class FakeWindow extends EventTarget {
  readonly HTMLDialogElement = FakeDialog;
  readonly order: string[] = [];
  readonly document: { getElementById(id: string): unknown };
  readonly navigator: { maxTouchPoints: number; serviceWorker?: object; userAgent: string };
  readonly register = vi.fn<(url: string, options: object) => Promise<void>>(() =>
    Promise.resolve(),
  );

  constructor(elements: Record<string, unknown>, workerless = false) {
    super();
    this.document = {
      getElementById: (id) => {
        this.order.push(`lookup ${id}`);
        return elements[id] ?? null;
      },
    };
    this.navigator = {
      maxTouchPoints: 5,
      userAgent: ANDROID_CHROME,
      ...(workerless ? {} : { serviceWorker: { register: this.register } }),
    };
  }

  override addEventListener(...args: Parameters<EventTarget["addEventListener"]>) {
    this.order.push(`listen ${args[0]}`);
    super.addEventListener(...args);
  }

  matchMedia() {
    return { matches: false };
  }
}

const OPTIONS = {
  installId: "install",
  register: true,
  serviceWorkerUrl: DEFAULT_SERVICE_WORKER_URL,
  stepsId: "install-steps",
};

// dev: a dev server's page, which registers no router.
function setup(page: FakeWindow, dev = false) {
  setupLandingPage({ ...OPTIONS, register: !dev }, page as unknown as LandingPageHost);
}

describe("setupLandingPage", () => {
  it("watches install first, wires the button to the steps dialog, then registers the router", () => {
    const button = new FakeButton();
    const page = new FakeWindow({ install: button, "install-steps": new FakeDialog() });
    setup(page);
    expect(page.order).toEqual([
      "listen beforeinstallprompt",
      "listen appinstalled",
      "lookup install",
      "lookup install-steps",
    ]);
    // A browser without a held prompt offers its install steps.
    expect(button.hidden).toBe(false);
    expect(page.register).toHaveBeenCalledExactlyOnceWith("/sw.js", {
      scope: "/",
      updateViaCache: "none",
    });
  });

  it("skips wiring silently without the button or a steps dialog, and still registers", () => {
    const button = new FakeButton();
    for (const elements of [
      { "install-steps": new FakeDialog() },
      { install: button, "install-steps": new EventTarget() },
      { install: button },
    ]) {
      const page = new FakeWindow(elements);
      setup(page);
      expect(page.register).toHaveBeenCalledOnce();
    }
    expect(button.hidden).toBe(true);
  });

  it("registers only when asked, and passes no container without service workers", () => {
    const page = new FakeWindow({});
    setup(page, true);
    expect(page.register).not.toHaveBeenCalled();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      setup(new FakeWindow({}, true));
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("defaults the router URL to precachePlugin's default worker file at the root", () => {
    expect([DEFAULT_SERVICE_WORKER_FILE_NAME, DEFAULT_SERVICE_WORKER_URL]).toEqual([
      "sw.js",
      "/sw.js",
    ]);
  });
});
