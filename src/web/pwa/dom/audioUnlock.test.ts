import { describe, expect, it, vi } from "vitest";

import { AUDIO_UNLOCK_EVENTS, keepAudioRunning } from "./audioUnlock.ts";
import type { VisibilitySource } from "./visibility.ts";

class FakeContext {
  state: string;
  readonly resume = vi.fn(() => {
    this.state = "running";
    return Promise.resolve();
  });
  readonly close = vi.fn(() => Promise.reject(new Error("closing failed")));
  constructor(state = "suspended") {
    this.state = state;
  }
}

class FakeDocument extends EventTarget implements VisibilitySource {
  visibilityState: DocumentVisibilityState = "visible";
}

const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

describe("keepAudioRunning with an existing context", () => {
  it("resumes a stopped context on every gesture type and keeps listening", () => {
    const page = new EventTarget();
    const added = vi.spyOn(page, "addEventListener");
    const context = new FakeContext();
    keepAudioRunning({ source: { get: () => context, kind: "existing" } }, page);
    expect(added.mock.calls.map(([type, , options]) => [type, options])).toEqual(
      AUDIO_UNLOCK_EVENTS.map((type) => [type, { capture: true, passive: true }]),
    );

    for (const [index, type] of AUDIO_UNLOCK_EVENTS.entries()) {
      context.state = index % 2 === 0 ? "suspended" : "interrupted";
      page.dispatchEvent(new Event(type));
      expect(context.resume).toHaveBeenCalledTimes(index + 1);
    }
    page.dispatchEvent(new Event("keydown"));
    context.state = "closed";
    page.dispatchEvent(new Event("keydown"));
    expect(context.resume).toHaveBeenCalledTimes(AUDIO_UNLOCK_EVENTS.length);
  });

  it("reads the context and allowed() on each event, skipping undefined", () => {
    const page = new EventTarget();
    const current: { context?: FakeContext } = {};
    let allowed = true;
    const keeper = keepAudioRunning(
      { allowed: () => allowed, source: { get: () => current.context, kind: "existing" } },
      page,
    );
    page.dispatchEvent(new Event("touchend"));
    const context = new FakeContext();
    current.context = context;
    allowed = false;
    page.dispatchEvent(new Event("touchend"));
    keeper.resume();
    expect(context.resume).not.toHaveBeenCalled();
    allowed = true;
    keeper.resume();
    expect(context.resume).toHaveBeenCalledOnce();
    expect(keeper.context()).toBe(context);
  });

  it("resumes on a return to the foreground", () => {
    const page = new EventTarget();
    const document = new FakeDocument();
    const context = new FakeContext("interrupted");
    keepAudioRunning(
      { source: { get: () => context, kind: "existing" }, visibility: document },
      page,
    );
    document.visibilityState = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    expect(context.resume).not.toHaveBeenCalled();
    document.visibilityState = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    expect(context.resume).toHaveBeenCalledOnce();
  });

  it("reports only the first resume failure", async () => {
    const page = new EventTarget();
    const context = new FakeContext();
    context.resume.mockImplementation(() => Promise.reject(new Error("first")));
    const onResumeError = vi.fn();
    const keeper = keepAudioRunning(
      { onResumeError, source: { get: () => context, kind: "existing" } },
      page,
    );
    keeper.resume();
    page.dispatchEvent(new Event("pointerup"));
    await settle();
    context.resume.mockImplementation(() => {
      throw new Error("thrown");
    });
    keeper.resume();
    await settle();
    expect(onResumeError.mock.calls).toEqual([[new Error("first")]]);
  });

  it("stops listening on dispose without closing a context it did not create", () => {
    const page = new EventTarget();
    const document = new FakeDocument();
    const context = new FakeContext();
    const keeper = keepAudioRunning(
      { source: { get: () => context, kind: "existing" }, visibility: document },
      page,
    );
    keeper.dispose();
    keeper.dispose();
    page.dispatchEvent(new Event("keydown"));
    document.dispatchEvent(new Event("visibilitychange"));
    keeper.resume();
    expect(context.resume).not.toHaveBeenCalled();
    expect(context.close).not.toHaveBeenCalled();
    expect(keeper.context()).toBeUndefined();
  });
});

describe("keepAudioRunning with a lazy context", () => {
  it("creates only inside an allowed gesture and retries after a throwing create", () => {
    const page = new EventTarget();
    const context = new FakeContext();
    let allowed = false;
    const create = vi
      .fn(() => context)
      .mockImplementationOnce(() => {
        throw new Error("no audio");
      });
    const keeper = keepAudioRunning(
      { allowed: () => allowed, source: { create, kind: "lazy" } },
      page,
    );
    page.dispatchEvent(new Event("mousedown"));
    allowed = true;
    keeper.resume();
    expect(create).not.toHaveBeenCalled();

    page.dispatchEvent(new Event("mousedown"));
    expect(keeper.context()).toBeUndefined();
    page.dispatchEvent(new Event("mousedown"));
    expect(keeper.context()).toBe(context);
    expect(context.resume).toHaveBeenCalledOnce();

    context.state = "interrupted";
    page.dispatchEvent(new Event("keydown"));
    expect(create).toHaveBeenCalledTimes(2);
    expect(context.resume).toHaveBeenCalledTimes(2);
  });

  it("opens the context inside the caller's gesture once sound is allowed", () => {
    const page = new EventTarget();
    const context = new FakeContext();
    let allowed = false;
    const create = vi.fn(() => context);
    const keeper = keepAudioRunning(
      { allowed: () => allowed, source: { create, kind: "lazy" } },
      page,
    );
    // The setting changes on the click, after the keeper's own listeners ran.
    page.addEventListener("click", () => {
      keeper.open();
      allowed = true;
      keeper.open();
    });
    page.dispatchEvent(new Event("pointerup"));
    expect(create).not.toHaveBeenCalled();
    page.dispatchEvent(new Event("click"));
    expect(create).toHaveBeenCalledOnce();
    expect(keeper.context()).toBe(context);
    expect(context.resume).toHaveBeenCalledOnce();

    context.state = "interrupted";
    keeper.open();
    expect(create).toHaveBeenCalledOnce();
    expect(context.resume).toHaveBeenCalledTimes(2);
  });

  it("opens nothing after dispose", () => {
    const create = vi.fn(() => new FakeContext());
    const keeper = keepAudioRunning({ source: { create, kind: "lazy" } }, new EventTarget());
    keeper.dispose();
    keeper.open();
    expect(create).not.toHaveBeenCalled();
  });

  it("closes the created context on dispose, swallowing its rejection", async () => {
    const page = new EventTarget();
    const removed = vi.spyOn(page, "removeEventListener");
    const context = new FakeContext();
    const create = vi.fn(() => context);
    const keeper = keepAudioRunning({ source: { create, kind: "lazy" } }, page);
    page.dispatchEvent(new Event("pointerup"));
    keeper.dispose();
    keeper.dispose();
    await settle();
    page.dispatchEvent(new Event("pointerup"));
    expect(context.close).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledOnce();
    expect(keeper.context()).toBeUndefined();
    expect(removed.mock.calls.map(([type]) => type)).toEqual([...AUDIO_UNLOCK_EVENTS]);
  });
});
