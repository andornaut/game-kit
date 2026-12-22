import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { LOADER_CONFIG } from "../../load/loaderConfig.ts";
import { loaderStub, PHASER_EVENTS } from "./loaderStub.ts";

// The stub is built from types alone: a runtime Phaser import fails the module's load.
vi.mock("phaser", () => {
  throw new Error("loaderStub loaded Phaser");
});

const phaserRequire = createRequire(import.meta.url);
const phaserRoot = dirname(phaserRequire.resolve("phaser/package.json"));

// Each event the stub emitted, by name, with the key of a file argument.
function record(loader: ReturnType<typeof loaderStub>) {
  const events: string[] = [];
  const { ADD, COMPLETE, FILE_LOAD, FILE_LOAD_ERROR, START } = PHASER_EVENTS.Loader.Events;
  loader.on(ADD, (key: string) => events.push(`add ${key}`));
  loader.on(START, () => events.push("start"));
  loader.on(FILE_LOAD, ({ key }: { key: string }) => events.push(`load ${key}`));
  loader.on(FILE_LOAD_ERROR, ({ key }: { key: string }) => events.push(`error ${key}`));
  loader.on(COMPLETE, (_: unknown, done: number, failed: number) =>
    events.push(`complete ${done} ${failed}`),
  );
  return events;
}

describe("PHASER_EVENTS", () => {
  it("names Phaser's own loader and scene events", () => {
    const events = (path: string) => ({ ...phaserRequire(join(phaserRoot, path)) });
    expect(PHASER_EVENTS).toEqual({
      Loader: { Events: events("src/loader/events/index.js") },
      Scenes: { Events: events("src/scene/events/index.js") },
    });
  });
});

describe("loaderStub", () => {
  it("leaves a file's timeout unset unless one is given, as Phaser does", () => {
    const loader = loaderStub();
    expect(loader.add("image", "sky", "sky.png").xhrSettings).toEqual({ timeout: undefined });
    expect(loader.file("image", "sea", "sea.png", undefined, 0).xhrSettings.timeout).toBe(0);
  });

  it("starts idle with LOADER_CONFIG's retries and timeout and completes an empty run at once", () => {
    const loader = loaderStub();
    const events = record(loader);
    expect([loader.isLoading(), loader.maxRetries, loader.xhr.timeout]).toEqual([
      false,
      LOADER_CONFIG.maxRetries,
      LOADER_CONFIG.timeout,
    ]);
    loader.start();
    expect(events).toEqual(["start", "complete 0 0"]);
    expect([loader.isLoading(), loader.starts]).toEqual([false, 1]);
  });

  it("queues files under the prefix and path, counts a run's totals and plays it", () => {
    const loader = loaderStub();
    const events = record(loader);
    loader.path = "art/";
    loader.prefix = "ui.";
    expect(loader.image("sky", "sky.png")).toBe(loader);
    loader.json("data", "data.json", "levels");
    const sheet = loader.add("spritesheet", "dog", "dog.png", { frameWidth: 16 }, 5000);
    expect(sheet).toEqual({
      config: { frameWidth: 16 },
      key: "ui.dog",
      linkFile: null,
      multiFile: null,
      retryAttempts: LOADER_CONFIG.maxRetries,
      type: "spritesheet",
      url: "art/dog.png",
      xhrSettings: { timeout: 5000 },
    });
    loader.start();
    expect([loader.isLoading(), loader.totalToLoad]).toEqual([true, 3]);
    loader.start();
    expect(loader.starts).toBe(2);
    loader.svg("icon", "icon.svg", { width: 8 });
    expect(loader.totalToLoad).toBe(4);
    expect(loader.queued()).toEqual([
      ["image", "ui.sky", "art/sky.png"],
      ["json", "ui.data", "art/data.json"],
      ["spritesheet", "ui.dog", "art/dog.png"],
      ["svg", "ui.icon", "art/icon.svg"],
    ]);
    loader.settle(sheet, false, 1);
    expect(sheet.retryAttempts).toBe(1);
    loader.finish(["art/sky.png"]);
    expect(events).toEqual([
      "add ui.sky",
      "add ui.data",
      "add ui.dog",
      "start",
      "add ui.icon",
      "error ui.dog",
      "error ui.sky",
      "load ui.data",
      "load ui.icon",
      "complete 2 2",
    ]);
    expect([loader.isLoading(), loader.keys()]).toEqual([false, []]);
  });
});
