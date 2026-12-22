import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { Loader, type Scene, Scenes, type Types } from "phaser";
import { describe, expect, it, vi } from "vitest";

import type { Timer } from "../../clock/timer.ts";
import { createProgressState, type ProgressSnapshot } from "../../progressState.ts";
import { loaderStub, PHASER_EVENTS } from "../../testing/phaser/loaderStub.ts";
import { sceneStub } from "../../testing/phaser/sceneStub.ts";
import { LOADER_CONFIG, RETRY_ROUNDS_MS } from "../loaderConfig.ts";
import { type LoadFailure, watchLoader } from "./watchLoader.ts";

vi.mock("phaser", async () => (await import("../../testing/phaser/loaderStub.ts")).PHASER_EVENTS);

// Phaser's own MultiFile, which links the files of a multi-file load the way Phaser's loader
// methods do.
const phaserRequire = createRequire(import.meta.url);
const phaserRoot = dirname(phaserRequire.resolve("phaser/package.json"));
type StubFile = ReturnType<ReturnType<typeof loaderStub>["file"]>;
type MultiFileClass = new (loader: object, type: string, key: string, files: StubFile[]) => object;
const MultiFile = phaserRequire(join(phaserRoot, "src/loader/MultiFile.js")) as MultiFileClass;

type XMLFileClass = new (
  loader: object,
  key: string,
  url: string,
  xhrSettings?: Types.Loader.XHRSettingsObject,
) => StubFile;
const XMLFile = phaserRequire(join(phaserRoot, "src/loader/filetypes/XMLFile.js")) as XMLFileClass;

interface FontConfig {
  fontDataURL: string;
  key: string;
  textureURL: string;
}

// The Kit's loader stub with what Phaser's own MultiFile and XMLFile read of a loader, and a
// bitmap font, an Aseprite sheet and an XML method that queue them.
function fakeLoader() {
  const loader = loaderStub();
  // Links one file per [type, url] part in a MultiFile, then queues them.
  const multi = (type: string, key: string, parts: readonly (readonly [string, string])[]) => {
    const files = parts.map(([fileType, url]) => loader.file(fileType, key, url));
    new MultiFile(loader, type, key, files);
    for (const file of files) {
      loader.queue(file);
    }
  };
  return Object.assign(loader, {
    aseprite(key: string, textureURL: string, atlasURL: string) {
      multi("atlasjson", key, [
        ["image", textureURL],
        ["json", atlasURL],
      ]);
      return loader;
    },
    bitmapFont(
      key: string | FontConfig | readonly FontConfig[],
      textureURL = "",
      fontDataURL = "",
    ) {
      const configs = typeof key === "string" ? [{ fontDataURL, key, textureURL }] : [key].flat();
      for (const config of configs) {
        multi("bitmapfont", config.key, [
          ["image", config.textureURL],
          ["xml", config.fontDataURL],
        ]);
      }
      return loader;
    },
    cacheManager: { xml: {} },
    multiKeyIndex: 0,
    xml(key: string, url: string, xhrSettings?: Types.Loader.XHRSettingsObject) {
      loader.queue(new XMLFile(loader, key, url, xhrSettings));
      return loader;
    },
  });
}
type FakeLoader = ReturnType<typeof fakeLoader>;

// A timer whose pending handlers run only when the test fires them.
function fakeTimer() {
  const pending = new Map<number, { handler: () => void; ms: number }>();
  let next = 0;
  const timer: Timer = {
    clearTimeout: (handle) => pending.delete(handle as number),
    setTimeout: (handler, ms) => {
      next += 1;
      pending.set(next, { handler, ms });
      return next;
    },
  };
  return {
    fire() {
      const entries = [...pending.values()];
      pending.clear();
      for (const { handler } of entries) {
        handler();
      }
    },
    pending: () => [...pending.values()].map(({ ms }) => ms),
    timer,
  };
}

function setup(retryMode?: (failure: LoadFailure) => "automatic" | "manual") {
  const loader = fakeLoader();
  const events = new EventEmitter();
  const scene = { events, load: loader } as unknown as Pick<Scene, "events" | "load">;
  const clock = fakeTimer();
  const warn = vi.fn<(message: string) => void>();
  const progress = createProgressState();
  const seen: ProgressSnapshot[] = [];
  progress.subscribe((snapshot) => seen.push(snapshot));
  const begin = vi.spyOn(progress, "begin");
  const watch = watchLoader(
    {
      console: { warn },
      progress,
      ...(retryMode === undefined ? {} : { retryMode }),
      timer: clock.timer,
    },
    scene,
  );
  const values = () => seen.filter(({ active }) => active).map(({ value }) => value);
  return { begin, clock, events, loader, seen, values, warn, watch };
}

describe("LOADER_CONFIG", () => {
  it("is Phaser's loader config: a 30 s timeout and two retries", () => {
    const config: Types.Core.LoaderConfig = LOADER_CONFIG;
    expect(config).toEqual({ maxRetries: 2, timeout: 30_000 });
  });
});

describe("watchLoader", () => {
  it("records native XML processing failures before COMPLETE without counting FILE_LOAD twice", async () => {
    const { clock, loader, values, watch } = setup();
    const order: string[] = [];
    Object.assign(loader, {
      fileProcessComplete: (file: Loader.File) => {
        order.push("processed");
        expect(Object.hasOwn(file, "onProcessError")).toBe(false);
        expect(Object.hasOwn(file, "onProcessComplete")).toBe(false);
        if (loader.list.size === 0) {
          loader.complete();
        }
      },
    });
    const roundsAtComplete: (number | undefined)[] = [];
    loader.on(Loader.Events.COMPLETE, () => {
      order.push("complete");
      roundsAtComplete.push(watch.failures()[0]?.rounds);
    });
    loader.xml("font", "font.xml");
    const other = loader.add("json", "other", "other.json");
    const first = [...loader.list][0] as unknown as Loader.File;
    expect(first).toBeInstanceOf(XMLFile);
    watch.waitFor();
    loader.start();
    loader.settle(first as unknown as StubFile, true);
    expect(Object.hasOwn(first, "onProcessError")).toBe(true);
    first.onProcessError();
    expect(watch.failures()).toEqual([
      expect.objectContaining({ key: "font", rounds: 0, type: "xml" }),
    ]);
    expect(values().at(-1)).toBe(0.5);
    expect(order).toEqual(["processed"]);
    loader.settle(other, true);
    loader.complete();
    expect(clock.pending()).toEqual([RETRY_ROUNDS_MS[0]]);
    clock.fire();
    const automatic = [...loader.list][0] as unknown as Loader.File;
    loader.settle(automatic as unknown as StubFile, true);
    expect(Object.hasOwn(automatic, "load")).toBe(false);
    expect(Object.hasOwn(automatic, "onProcessError")).toBe(true);
    automatic.onProcessError();
    expect(roundsAtComplete).toEqual([0, 1]);
    expect(order).toEqual(["processed", "complete", "processed", "complete"]);
    const explicit = watch.retryFailures(() => true);
    const again = [...loader.list][0] as unknown as Loader.File;
    loader.settle(again as unknown as StubFile, true);
    again.onProcessError();
    await explicit;
    expect(watch.failures()[0]?.rounds).toBe(1);
    const success = watch.retryFailures(() => true);
    const ready = [...loader.list][0] as unknown as Loader.File;
    loader.settle(ready as unknown as StubFile, true);
    ready.onProcessComplete();
    await success;
    expect(watch.failures()).toEqual([]);
    watch.dispose();
    expect(clock.pending()).toEqual([]);
  });

  it("retries native XML with its captured context while optional rounds continue", async () => {
    const classify = vi.fn((failure: LoadFailure) =>
      failure.key === "font.required" ? ("manual" as const) : ("automatic" as const),
    );
    const { clock, loader, watch } = setup(classify);
    loader.baseURL = "https://original.invalid/";
    loader.path = "fonts/";
    loader.prefix = "font.";
    const settings: Types.Loader.XHRSettingsObject = {
      headers: { "X-Fixture": "original" },
      overrideMimeType: "text/xml",
      responseType: "text",
      timeout: 4321,
      withCredentials: true,
    };
    loader.xml("required", "required.xml", settings);
    loader.xml("optional", "optional.xml");
    loader.xml("success", "success.xml");
    const original = [...loader.list][0]!;
    expect(original).toBeInstanceOf(XMLFile);
    const captured = { ...original.xhrSettings, headers: { "X-Fixture": "original" } };
    loader.start();
    loader.finish(["font.required", "font.optional"]);
    expect(classify).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "font.required",
        rounds: 0,
        type: "xml",
        url: "fonts/required.xml",
      }),
    );
    expect(clock.pending()).toEqual([RETRY_ROUNDS_MS[0]]);
    loader.baseURL = "https://later.invalid/";
    loader.path = "later/";
    loader.prefix = "later.";
    Object.assign(original.xhrSettings.headers!, { "X-Fixture": "changed" });
    Object.assign(original.xhrSettings, { timeout: 999 });
    const xml = vi.spyOn(loader, "xml");
    const bases: string[] = [];
    loader.on(Loader.Events.ADD, () => bases.push(loader.baseURL));
    const retry = watch.retryFailures(({ key }) => key === "font.required");
    expect(xml).toHaveBeenLastCalledWith("font.required", "fonts/required.xml", captured);
    expect(bases).toEqual(["https://original.invalid/"]);
    expect(loader.queued()).toEqual([["xml", "font.required", "fonts/required.xml"]]);
    expect([...loader.list][0]?.xhrSettings).toEqual(captured);
    expect([loader.baseURL, loader.path, loader.prefix]).toEqual([
      "https://later.invalid/",
      "later/",
      "later.",
    ]);
    const retried = [...loader.list][0] as unknown as Loader.File;
    const open = vi.fn();
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        open = open;
        overrideMimeType = vi.fn();
        send = vi.fn();
        setRequestHeader = vi.fn();
      },
    );
    try {
      retried.load();
      retried.load();
      expect(open.mock.calls.map((args) => args[1])).toEqual([
        "https://original.invalid/fonts/required.xml",
        "https://original.invalid/fonts/required.xml",
      ]);
      expect(loader.baseURL).toBe("https://later.invalid/");
    } finally {
      vi.unstubAllGlobals();
    }
    loader.finish(["font.required"]);
    expect(Object.hasOwn(retried, "load")).toBe(false);
    await retry;
    expect(watch.failures().find(({ key }) => key === "font.required")?.rounds).toBe(0);
    clock.fire();
    expect(loader.keys()).toEqual(["font.optional"]);
    expect(bases).toEqual(["https://original.invalid/", "https://original.invalid/"]);
    loader.finish(["font.optional"]);
    expect(watch.failures().find(({ key }) => key === "font.optional")?.rounds).toBe(1);
    expect(clock.pending()).toEqual([RETRY_ROUNDS_MS[1]]);
    const success = watch.retryFailures(({ key }) => key === "font.required");
    loader.finish();
    await success;
    expect(watch.failures().map(({ key }) => key)).toEqual(["font.optional"]);
    clock.fire();
    const disposedFile = [...loader.list][0] as unknown as Loader.File;
    expect(Object.hasOwn(disposedFile, "load")).toBe(true);
    expect(xml.mock.calls.some(([key]) => key === "font.success")).toBe(false);
    watch.dispose();
    expect(Object.hasOwn(disposedFile, "load")).toBe(false);
    expect(Object.hasOwn(disposedFile, "onProcessError")).toBe(false);
    expect(Object.hasOwn(disposedFile, "onProcessComplete")).toBe(false);
    expect(clock.pending()).toEqual([]);
    await watch.retryFailures(() => true);
    expect(loader.keys()).toEqual(["font.optional"]);
  });

  it("restores context and retains native XML capture after a queue error", async () => {
    const { loader, watch } = setup(() => "manual");
    loader.baseURL = "https://original.invalid/";
    loader.path = "fonts/";
    loader.prefix = "font.";
    loader.xml("required", "required.xml");
    loader.start();
    loader.finish(["font.required"]);
    loader.baseURL = "https://later.invalid/";
    loader.path = "later/";
    loader.prefix = "later.";
    const queue = vi.spyOn(loader, "xml").mockImplementation(() => {
      throw new Error("xml queue");
    });
    await expect(watch.retryFailures(() => true)).rejects.toThrow("xml queue");
    expect([loader.baseURL, loader.path, loader.prefix]).toEqual([
      "https://later.invalid/",
      "later/",
      "later.",
    ]);
    expect(watch.failures()).toHaveLength(1);
    queue.mockRestore();
    const retry = watch.retryFailures(() => true);
    expect(loader.queued()).toEqual([["xml", "font.required", "fonts/required.xml"]]);
    expect([...loader.list][0]?.xhrSettings.timeout).toBeUndefined();
    loader.finish();
    await retry;
    expect(watch.failures()).toEqual([]);
  });

  it("keeps required failures manual while optional retries retain their independent round budget", async () => {
    const { clock, loader, watch } = setup((failure) =>
      failure.key === "required" ? "manual" : "automatic",
    );
    loader.add("json", "required", "required.json");
    loader.add("json", "optional", "optional.json");
    loader.add("image", "success", "success.png");
    loader.start();
    loader.finish(["required", "optional"]);
    for (const [index, delay] of RETRY_ROUNDS_MS.entries()) {
      expect(clock.pending()).toEqual([delay]);
      const retry = watch.retryFailures((failure) => failure.key === "required");
      expect(loader.keys()).toEqual(["required"]);
      loader.finish(["required"]);
      // Each explicit retry settles before exercising the still-pending automatic round.
      // eslint-disable-next-line no-await-in-loop
      await retry;
      expect(clock.pending()).toEqual([delay]);
      clock.fire();
      expect(loader.keys()).toEqual(["optional"]);
      loader.finish(["optional"]);
      expect(watch.failures().find(({ key }) => key === "required")?.rounds).toBe(0);
      expect(watch.failures().find(({ key }) => key === "optional")?.rounds).toBe(
        index + 1 < RETRY_ROUNDS_MS.length ? index + 1 : undefined,
      );
    }
    const retry = watch.retryFailures(() => true);
    loader.finish(["required"]);
    await retry;
    expect(watch.failures().map(({ key, rounds }) => [key, rounds])).toEqual([["required", 0]]);
    expect(clock.pending()).toEqual([]);
    const success = watch.retryFailures(() => true);
    loader.finish();
    await success;
    expect(watch.failures()).toEqual([]);
    expect(loader.keys()).not.toContain("success");
  });

  it("selects atomically, coalesces ADD reentry and unions requests through COMPLETE", async () => {
    const { loader, watch } = setup(() => "manual");
    loader.add("json", "a", "a.json");
    loader.add("json", "b", "b.json");
    loader.start();
    loader.finish(["a", "b"]);
    const failures = watch.failures();
    await expect(
      watch.retryFailures((failure) => {
        if (failure.key === "b") {
          throw new Error("predicate");
        }
        return true;
      }),
    ).rejects.toThrow("predicate");
    expect(loader.keys()).toEqual([]);
    expect(watch.failures()).toEqual(failures);
    let settled = false;
    let reentered: Promise<void> | undefined;
    loader.once(Loader.Events.ADD, () => {
      reentered = watch.retryFailures(() => true);
    });
    const first = watch.retryFailures(({ key }) => key === "a");
    expect(reentered).toBe(first);
    void first.then(() => {
      settled = true;
    });
    const second = watch.retryFailures(() => true);
    expect(second).toBe(first);
    expect(watch.retryFailures(() => true)).toBe(first);
    expect(loader.keys()).toEqual(["a", "b"]);
    await Promise.resolve();
    expect(settled).toBe(false);
    const a = [...loader.list].find(({ key }) => key === "a")!;
    loader.settle(a, false);
    // A failed logical load may not be queued twice in the same retry flight.
    expect(watch.retryFailures(() => true)).toBe(first);
    expect(loader.keys()).toEqual(["b"]);
    loader.finish();
    await first;
    expect(settled).toBe(true);
    expect(watch.failures().map(({ key, rounds }) => [key, rounds])).toEqual([["a", 0]]);
  });

  it("classifies and explicitly retries whole real MultiFile loads using captured args and context", async () => {
    const seen: LoadFailure[] = [];
    const { clock, loader, watch } = setup((failure) => {
      seen.push(failure);
      return "manual";
    });
    loader.baseURL = "https://assets.invalid/";
    loader.path = "art/";
    loader.prefix = "ui.";
    loader.bitmapFont("pixel", "pixel.png", "pixel.xml");
    loader.start();
    loader.finish(["ui.pixel"]);
    expect(
      seen.every(
        ({ config, key, type, url }) =>
          type === "bitmapFont" &&
          key === "ui.pixel" &&
          JSON.stringify(config) === JSON.stringify(["pixel", "pixel.png", "pixel.xml"]) &&
          url === "art/pixel.png",
      ),
    ).toBe(true);
    expect(watch.failures()).toHaveLength(1);
    expect(clock.pending()).toEqual([]);
    loader.baseURL = "https://other.invalid/";
    loader.path = "other/";
    loader.prefix = "other.";
    const original = loader.bitmapFont;
    const retry = watch.retryFailures(() => true);
    expect(loader.queued()).toEqual([
      ["image", "ui.pixel", "art/pixel.png"],
      ["xml", "ui.pixel", "art/pixel.xml"],
    ]);
    expect(new Set([...loader.list].map(({ multiFile }) => multiFile)).size).toBe(1);
    expect([...loader.list][0]?.multiFile).toMatchObject({
      baseURL: "https://assets.invalid/",
      path: "art/",
      prefix: "ui.",
    });
    expect([loader.baseURL, loader.path, loader.prefix]).toEqual([
      "https://other.invalid/",
      "other/",
      "other.",
    ]);
    expect(loader.bitmapFont).toBe(original);
    loader.finish(["art/pixel.xml"]);
    await retry;
    expect(watch.failures()[0]).toMatchObject({
      config: ["pixel", "pixel.png", "pixel.xml"],
      key: "ui.pixel",
      rounds: 0,
      type: "bitmapFont",
      url: "art/pixel.xml",
    });
  });

  it("fails classifier exceptions closed and rechecks dynamic classification at automatic fire", async () => {
    let mode: "automatic" | "manual" | "throw" = "throw";
    const { clock, loader, watch } = setup(() => {
      if (mode === "throw") {
        throw new Error("classification");
      }
      return mode;
    });
    loader.add("json", "a", "a.json");
    loader.start();
    loader.finish(["a"]);
    expect(watch.failures()).toHaveLength(1);
    expect(clock.pending()).toEqual([]);
    mode = "automatic";
    const retry = watch.retryFailures(() => true);
    loader.finish(["a"]);
    await retry;
    expect(clock.pending()).toEqual([RETRY_ROUNDS_MS[0]]);
    mode = "manual";
    const starts = loader.starts;
    clock.fire();
    expect(loader.starts).toBe(starts);
    expect(loader.keys()).toEqual([]);
    expect(watch.failures()[0]?.rounds).toBe(0);
  });

  it("settles retry on disposal and ignores stale timers and all later retry calls", async () => {
    const { begin, clock, loader, watch } = setup(({ key }) =>
      key === "required" ? "manual" : "automatic",
    );
    let stale: (() => void) | undefined;
    const set = clock.timer.setTimeout;
    vi.spyOn(clock.timer, "setTimeout").mockImplementation((handler, ms) => {
      stale = handler;
      return set(handler, ms);
    });
    loader.add("json", "required", "required.json");
    loader.add("json", "optional", "optional.json");
    loader.start();
    loader.finish(["required", "optional"]);
    const retry = watch.retryFailures(({ key }) => key === "required");
    watch.dispose();
    await retry;
    const starts = loader.starts,
      keys = loader.keys();
    stale?.();
    const select = vi.fn(() => true);
    await watch.retryFailures(select);
    watch.waitFor();
    watch.dispose();
    expect(select).not.toHaveBeenCalled();
    expect(begin).not.toHaveBeenCalled();
    expect(loader.starts).toBe(starts);
    expect(loader.keys()).toEqual(keys);
    expect(watch.failures()).toEqual([]);
    expect(clock.pending()).toEqual([]);
  });

  it("retains a failure classified manual on the last automatic round for further explicit retries", async () => {
    let manual = false;
    const { clock, loader, watch } = setup(() => (manual ? "manual" : "automatic"));
    loader.bitmapFont("pixel", "pixel.png", "pixel.xml");
    loader.start();
    loader.finish(["pixel"]);
    for (let index = 0; index < RETRY_ROUNDS_MS.length; index++) {
      clock.fire();
      manual = index === RETRY_ROUNDS_MS.length - 1;
      loader.finish(["pixel"]);
    }
    expect(watch.failures()[0]?.rounds).toBe(RETRY_ROUNDS_MS.length);
    expect(clock.pending()).toEqual([]);
    const retry = watch.retryFailures(() => true);
    loader.finish(["pixel"]);
    await retry;
    expect(watch.failures()[0]?.rounds).toBe(RETRY_ROUNDS_MS.length);
    expect(clock.pending()).toEqual([]);
  });

  it("restores loader context and retains a failure when its queue method throws", async () => {
    const { loader, watch } = setup(() => "manual");
    loader.add("json", "a", "a.json");
    loader.start();
    loader.finish(["a"]);
    loader.baseURL = "https://assets.invalid/";
    loader.path = "later/";
    loader.prefix = "later.";
    const failure = watch.failures()[0];
    const queue = vi.spyOn(loader, "json").mockImplementation(() => {
      throw new Error("queue");
    });
    await expect(watch.retryFailures(() => true)).rejects.toThrow("queue");
    expect([loader.baseURL, loader.path, loader.prefix]).toEqual([
      "https://assets.invalid/",
      "later/",
      "later.",
    ]);
    expect(watch.failures()).toEqual([failure]);
    queue.mockRestore();
    const retry = watch.retryFailures(() => true);
    loader.finish();
    await retry;
    expect(watch.failures()).toEqual([]);
  });

  it("leaves each queued file's timeout unset for the loader's and keeps a file's own", () => {
    const loader = fakeLoader();
    const before = loader.add("json", "early", "early.json");
    const scene = { events: new EventEmitter(), load: loader } as unknown as Scene;
    watchLoader({ console, progress: createProgressState(), timer: fakeTimer().timer }, scene);
    const after = loader.add("image", "late", "late.png");
    const own = loader.add("image", "own", "own.png", undefined, 5000);
    expect([before, after, own].map((file) => file.xhrSettings.timeout)).toEqual([
      undefined,
      undefined,
      5000,
    ]);
  });

  it("reports nothing for a run no waitFor marked", () => {
    const { begin, loader } = setup();
    loader.add("json", "a", "a.json");
    loader.start();
    loader.finish();
    expect(begin).not.toHaveBeenCalled();
  });

  it("measures the next run from 0 after waitFor, never moving back, and finishes at 1", () => {
    const { loader, seen, values, watch } = setup();
    watch.waitFor();
    const a = loader.add("json", "a", "a.json");
    const b = loader.add("json", "b", "b.json");
    loader.start();
    loader.settle(a, true);
    // Two more files join: Phaser's own fraction would fall from 1/2 to 1/4.
    const c = loader.add("image", "c", "c.png");
    const d = loader.add("image", "d", "d.png");
    loader.settle(b, true);
    loader.settle(c, true);
    loader.settle(d, false);
    loader.complete();
    const rounded = values().map((value) => (value === undefined ? value : value.toFixed(3)));
    expect(rounded).toEqual([undefined, "0.000", "0.500", "0.667", "0.833", "1.000"]);
    expect(seen.at(-1)).toEqual({ active: false, value: undefined });
  });

  it("joins a run under way from its share so far", () => {
    const { begin, loader, values, watch } = setup();
    const a = loader.add("json", "a", "a.json");
    loader.add("json", "b", "b.json");
    loader.start();
    loader.settle(a, true);
    expect(begin).not.toHaveBeenCalled();
    watch.waitFor();
    expect(values().at(-1)).toBe(0.5);
    loader.finish();
    expect(values().at(-1)).toBe(1);
  });

  it("coalesces repeated marks and keeps the active progress operation", () => {
    const { begin, loader, values, watch } = setup();
    watch.waitFor();
    watch.waitFor();
    expect(begin).not.toHaveBeenCalled();
    const first = loader.add("json", "a", "a.json");
    loader.add("json", "b", "b.json");
    loader.start();
    loader.settle(first, true);
    expect(values().at(-1)).toBe(0.5);
    watch.waitFor();
    expect(begin).toHaveBeenCalledTimes(1);
    expect(values().at(-1)).toBe(0.5);
    loader.finish();
    expect(values().at(-1)).toBe(1);

    loader.add("json", "later", "later.json");
    loader.start();
    loader.finish();
    expect(begin).toHaveBeenCalledTimes(1);
  });

  it("begins and ends an empty marked run at once, leaving no mark for the next", () => {
    const { begin, loader, seen, watch } = setup();
    watch.waitFor();
    loader.start();
    expect(seen.slice(1)).toEqual([
      { active: true, value: undefined },
      { active: true, value: 0 },
      { active: true, value: 1 },
      { active: false, value: undefined },
    ]);
    loader.add("json", "later", "later.json");
    loader.start();
    loader.finish();
    expect(begin).toHaveBeenCalledTimes(1);
  });

  it("schedules no retry round after a run without failures", () => {
    const { clock, loader, warn } = setup();
    loader.add("json", "a", "a.json");
    loader.start();
    loader.finish();
    expect(clock.pending()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("logs each failed file once and queues it again in silent rounds until it gives up", () => {
    const { begin, clock, loader, warn, watch } = setup();
    loader.path = "art/";
    loader.prefix = "game.";
    watch.waitFor();
    loader.svg("ship", "ship.svg", { scale: 2 });
    loader.add("json", "ok", "ok.json");
    loader.start();
    loader.finish(["game.ship"]);
    expect(warn.mock.calls).toEqual([
      ["Loading art/ship.svg failed after 3 attempts; retrying later"],
    ]);
    expect(watch.failures()).toEqual([
      { config: { scale: 2 }, key: "game.ship", rounds: 0, type: "svg", url: "art/ship.svg" },
    ]);
    for (const [index, ms] of RETRY_ROUNDS_MS.entries()) {
      expect(clock.pending()).toEqual([ms]);
      const starts = loader.starts;
      clock.fire();
      // Queued again with the key and URL it had, under the loader's own path and prefix.
      expect(loader.keys()).toEqual(["game.ship"]);
      expect([...loader.list].map(({ config, url }) => [url, config])).toEqual([
        ["art/ship.svg", { scale: 2 }],
      ]);
      expect([loader.path, loader.prefix]).toEqual(["art/", "game."]);
      expect(loader.starts).toBe(starts + 1);
      expect(watch.failures()).toEqual([]);
      loader.finish(["game.ship"]);
      expect(warn).toHaveBeenCalledTimes(index + 2);
    }
    expect(warn.mock.calls.at(-1)).toEqual([
      "Loading art/ship.svg failed after 3 attempts in retry round 3; giving up",
    ]);
    expect(clock.pending()).toEqual([]);
    expect(watch.failures()).toEqual([]);
    expect(begin).toHaveBeenCalledTimes(1);
  });

  it("queues each retryable type by its loader method and counts a single attempt", () => {
    const { clock, loader, warn, watch } = setup();
    const files = [
      loader.add("json", "data", "data.json", "levels"),
      loader.add("image", "sky", "sky.png"),
      loader.add("spritesheet", "dog", "dog.png", { frameWidth: 16 }),
    ];
    loader.start();
    for (const file of files) {
      loader.settle(file, false, 2);
    }
    loader.complete();
    expect(warn.mock.calls[0]).toEqual([
      "Loading data.json failed after 1 attempt; retrying later",
    ]);
    expect(watch.failures().map(({ type }) => type)).toEqual(["json", "image", "spritesheet"]);
    clock.fire();
    expect([...loader.list].map(({ config, key, type }) => [type, key, config])).toEqual([
      ["json", "data", "levels"],
      ["image", "sky", undefined],
      ["spritesheet", "dog", { frameWidth: 16 }],
    ]);
  });

  it("lets a later round's files join a busy loader's run instead of starting one", () => {
    const { clock, loader } = setup();
    loader.add("json", "a", "a.json");
    loader.start();
    loader.finish(["a"]);
    loader.add("json", "b", "b.json");
    loader.start();
    const starts = loader.starts;
    clock.fire();
    expect(loader.starts).toBe(starts);
    expect(loader.keys()).toEqual(["b", "a"]);
    expect(loader.totalToLoad).toBe(2);
  });

  it("re-records a file that fails again, and drops one that loads", () => {
    const { clock, loader, watch } = setup();
    loader.add("json", "a", "a.json");
    loader.add("json", "b", "b.json");
    loader.start();
    loader.finish(["a", "b"]);
    clock.fire();
    loader.finish(["a"]);
    expect(watch.failures()).toEqual([
      { config: undefined, key: "a", rounds: 1, type: "json", url: "a.json" },
    ]);
    expect(clock.pending()).toEqual([RETRY_ROUNDS_MS[1]]);
  });

  it("logs a file it cannot queue again, or of an unseen multi-file load, as not retried", () => {
    const { clock, loader, warn, watch } = setup();
    const part = loader.add("image", "atlas", "atlas.png");
    part.multiFile = {};
    const audio = loader.add("audio", "theme", "theme.ogg");
    loader.start();
    loader.settle(part, false);
    loader.settle(audio, false);
    loader.complete();
    expect(warn.mock.calls).toEqual([
      ["Loading atlas.png failed after 3 attempts; not retried"],
      ["Loading theme.ogg failed after 3 attempts; not retried"],
    ]);
    expect(watch.failures()).toEqual([]);
    expect(clock.pending()).toEqual([]);
  });

  it("leaves the timeout of every file of a multi-file load unset for the loader's", () => {
    const loader = fakeLoader();
    loader.bitmapFont("early", "early.png", "early.xml");
    const scene = { events: new EventEmitter(), load: loader } as unknown as Scene;
    watchLoader({ console, progress: createProgressState(), timer: fakeTimer().timer }, scene);
    loader.aseprite("late", "late.png", "late.json");
    expect([...loader.list].map((file) => file.xhrSettings.timeout)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it.each([
    {
      call: (loader: FakeLoader) => loader.bitmapFont("pixel", "pixel.png", "pixel.xml"),
      config: ["pixel", "pixel.png", "pixel.xml"],
      failing: "art/pixel.png",
      method: "bitmapFont",
      queued: [
        ["image", "ui.pixel", "art/pixel.png"],
        ["xml", "ui.pixel", "art/pixel.xml"],
      ],
    },
    {
      call: (loader: FakeLoader) => loader.aseprite("pixel", "pixel.png", "pixel.json"),
      config: ["pixel", "pixel.png", "pixel.json"],
      failing: "art/pixel.json",
      method: "aseprite",
      queued: [
        ["image", "ui.pixel", "art/pixel.png"],
        ["json", "ui.pixel", "art/pixel.json"],
      ],
    },
  ])("queues a failed $method load again whole in a silent round", (example) => {
    const { call, config, failing, method, queued } = example;
    const { begin, clock, loader, values, warn, watch } = setup();
    loader.path = "art/";
    loader.prefix = "ui.";
    watch.waitFor();
    call(loader);
    const [first] = [...loader.list];
    loader.start();
    loader.finish([failing]);
    // The run counts each file of the load, as Phaser does.
    expect(values()).toEqual([undefined, 0, 0.5, 1]);
    expect(warn.mock.calls).toEqual([
      [`Loading ${failing} failed after 3 attempts; retrying later`],
    ]);
    expect(watch.failures()).toEqual([
      { config, key: "ui.pixel", rounds: 0, type: method, url: failing },
    ]);
    expect(clock.pending()).toEqual([RETRY_ROUNDS_MS[0]]);
    loader.path = "other/";
    loader.prefix = "other.";
    const starts = loader.starts;
    clock.fire();
    // Every file of the load again, under the path and prefix it was first queued with, in one
    // new MultiFile.
    expect(loader.queued()).toEqual(queued);
    const parents = new Set([...loader.list].map(({ multiFile }) => multiFile));
    expect(parents.size).toBe(1);
    expect(parents.has(first?.multiFile ?? null)).toBe(false);
    expect([loader.path, loader.prefix]).toEqual(["other/", "other."]);
    expect(loader.starts).toBe(starts + 1);
    expect(watch.failures()).toEqual([]);
    loader.finish();
    expect(clock.pending()).toEqual([]);
    expect(begin).toHaveBeenCalledTimes(1);
  });

  it("gives up a multi-file load that fails its third round", () => {
    const { clock, loader, warn, watch } = setup();
    loader.bitmapFont("pixel", "pixel.png", "pixel.xml");
    loader.start();
    loader.finish(["pixel"]);
    for (const [index, ms] of RETRY_ROUNDS_MS.entries()) {
      expect(clock.pending()).toEqual([ms]);
      expect(watch.failures().map(({ rounds }) => rounds)).toEqual([index]);
      clock.fire();
      expect(loader.list.size).toBe(2);
      loader.finish(["pixel"]);
    }
    expect(warn.mock.calls.slice(-2)).toEqual([
      ["Loading pixel.png failed after 3 attempts in retry round 3; giving up"],
      ["Loading pixel.xml failed after 3 attempts in retry round 3; giving up"],
    ]);
    expect(warn).toHaveBeenCalledTimes(8);
    expect(clock.pending()).toEqual([]);
    expect(watch.failures()).toEqual([]);
  });

  it("queues again only the failed load of a call given several configs", () => {
    const { clock, loader, watch } = setup();
    loader.bitmapFont([
      { fontDataURL: "a.xml", key: "a", textureURL: "a.png" },
      { fontDataURL: "b.xml", key: "b", textureURL: "b.png" },
    ]);
    loader.start();
    loader.finish(["a.png"]);
    expect(watch.failures().map(({ config }) => config)).toEqual([
      [{ fontDataURL: "a.xml", key: "a", textureURL: "a.png" }],
    ]);
    clock.fire();
    expect(loader.queued()).toEqual([
      ["image", "a", "a.png"],
      ["xml", "a", "a.xml"],
    ]);
  });

  it("follows sceneStub's load as it is, and a loaderStub passed as its load override", () => {
    const passive = sceneStub(vi.fn);
    const first = watchLoader(
      { console, progress: createProgressState(), timer: fakeTimer().timer },
      passive as unknown as Scene,
    );
    passive.load.image("sky", "sky.png");
    expect(passive.load.image).toHaveBeenCalledExactlyOnceWith("sky", "sky.png");
    first.dispose();

    const scene = sceneStub(vi.fn, { load: fakeLoader() });
    const progress = createProgressState();
    const seen: ProgressSnapshot[] = [];
    progress.subscribe((snapshot) => seen.push(snapshot));
    const watch = watchLoader(
      { console, progress, timer: fakeTimer().timer },
      scene as unknown as Scene,
    );
    watch.waitFor();
    scene.load.add("json", "a", "a.json");
    scene.load.start();
    scene.load.finish();
    expect(seen.filter(({ active }) => active).map(({ value }) => value)).toEqual([
      undefined,
      0,
      1,
    ]);
    scene.events.emit("shutdown");
    expect(scene.load.listenerCount(PHASER_EVENTS.Loader.Events.ADD)).toBe(0);
  });

  it("wraps each multi-file method while it lasts and restores it on dispose", () => {
    const atlas = vi.fn<(...args: unknown[]) => unknown>();
    // atlas is inherited, as Phaser's loader methods are, and bitmapFont is the loader's own.
    const loader = Object.setPrototypeOf(fakeLoader(), { atlas }) as FakeLoader & {
      atlas: typeof atlas;
    };
    const { bitmapFont } = loader;
    const scene = { events: new EventEmitter(), load: loader } as unknown as Scene;
    const warn = vi.fn<(message: string) => void>();
    const progress = createProgressState();
    const watch = watchLoader({ console: { warn }, progress, timer: fakeTimer().timer }, scene);
    expect(Object.hasOwn(loader, "atlas")).toBe(true);
    expect(loader.bitmapFont).not.toBe(bitmapFont);
    expect(loader.atlas("sky", "sky.png", "sky.json")).toBe(loader);
    expect(atlas.mock.calls).toEqual([["sky", "sky.png", "sky.json"]]);
    expect(atlas.mock.contexts).toEqual([loader]);
    watch.dispose();
    expect(Object.hasOwn(loader, "atlas")).toBe(false);
    expect(loader.atlas).toBe(atlas);
    expect(loader.bitmapFont).toBe(bitmapFont);
    // A load queued after dispose is no longer watched.
    loader.bitmapFont("pixel", "pixel.png", "pixel.xml");
    loader.start();
    loader.finish(["pixel"]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("stops on scene shutdown: no round, a measured run finished, no more listening", () => {
    const { begin, clock, events, loader, seen, watch } = setup();
    loader.add("json", "a", "a.json");
    loader.start();
    loader.finish(["a"]);
    watch.waitFor();
    loader.add("json", "b", "b.json");
    loader.start();
    events.emit(Scenes.Events.SHUTDOWN);
    expect(clock.pending()).toEqual([]);
    expect(seen.at(-1)).toEqual({ active: false, value: undefined });
    for (const event of Object.values(Loader.Events)) {
      expect(loader.listenerCount(event as string)).toBe(0);
    }
    watch.waitFor();
    loader.finish();
    loader.start();
    expect(begin).toHaveBeenCalledTimes(1);
  });
});
