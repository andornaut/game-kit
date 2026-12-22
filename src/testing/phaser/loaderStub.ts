// A Phaser LoaderPlugin stand-in that plays whole load runs for unit tests, and Phaser's loader
// and scene event names for a vi.mock("phaser") factory. Built without loading Phaser: every
// Phaser reference here is a type.
import type { Loader, Scenes, Types } from "phaser";

import { LOADER_CONFIG } from "../../load/index.ts";
import { emitter, type StubEmitter } from "./emitter.ts";

// Phaser 4.3.0's Loader.Events and Scenes.Events names. Spread into a vi.mock("phaser") factory's
// module, imported there with await import, so the Kit's Phaser adapters such as watchLoader
// listen for the events a loaderStub or sceneStub emits.
export const PHASER_EVENTS = {
  Loader: {
    Events: {
      ADD: "addfile",
      COMPLETE: "complete",
      FILE_COMPLETE: "filecomplete",
      FILE_KEY_COMPLETE: "filecomplete-",
      FILE_LOAD: "load",
      FILE_LOAD_ERROR: "loaderror",
      FILE_LOAD_RETRY: "loadretry",
      FILE_PROGRESS: "fileprogress",
      POST_PROCESS: "postprocess",
      PROGRESS: "progress",
      START: "start",
    },
  },
  Scenes: {
    Events: {
      ADDED_TO_SCENE: "addedtoscene",
      BOOT: "boot",
      CREATE: "create",
      DESTROY: "destroy",
      PAUSE: "pause",
      POST_UPDATE: "postupdate",
      PRE_RENDER: "prerender",
      PRE_UPDATE: "preupdate",
      READY: "ready",
      REMOVED_FROM_SCENE: "removedfromscene",
      RENDER: "render",
      RESUME: "resume",
      SHUTDOWN: "shutdown",
      SLEEP: "sleep",
      START: "start",
      TRANSITION_COMPLETE: "transitioncomplete",
      TRANSITION_INIT: "transitioninit",
      TRANSITION_OUT: "transitionout",
      TRANSITION_START: "transitionstart",
      TRANSITION_WAKE: "transitionwake",
      UPDATE: "update",
      WAKE: "wake",
    },
  },
} as const satisfies {
  Loader: { Events: Record<keyof typeof Loader.Events, string> };
  Scenes: { Events: Record<keyof typeof Scenes.Events, string> };
};

// A queued file as the loader stub makes it: the parts of Phaser's File that watchLoader reads.
// A test may queue another object with these parts, such as one of Phaser's own File classes.
interface StubFile {
  config: unknown;
  key: string;
  linkFile: StubFile | null;
  multiFile: object | null;
  retryAttempts: number;
  type: string;
  url: string;
  // As Phaser's File holds them: a setting the file leaves to the loader is undefined.
  xhrSettings: {
    [Setting in keyof Types.Loader.XHRSettingsObject]?:
      Types.Loader.XHRSettingsObject[Setting] | undefined;
  };
}

// Phaser's LoaderPlugin as watchLoader drives it: an emitter of PHASER_EVENTS.Loader.Events with
// its queue, totals, base URL, path, prefix and XHR settings, and the single-file methods. The
// driving methods below play a run as Phaser's loader would.
interface LoaderStub extends StubEmitter {
  baseURL: string;
  // The files queued and not yet settled.
  readonly list: Set<StubFile>;
  // Whether a run is under way: from start with a queued file until complete.
  loading: boolean;
  // LOADER_CONFIG's maxRetries.
  maxRetries: number;
  path: string;
  prefix: string;
  // How many times start was called.
  starts: number;
  totalComplete: number;
  totalFailed: number;
  totalToLoad: number;
  // LOADER_CONFIG's timeout.
  readonly xhr: { timeout: number };
  // Queues a file under the prefixed key and the path-prefixed URL.
  image(key: string, url: string): LoaderStub;
  isLoading(): boolean;
  json(key: string, url: string, dataKey?: string): LoaderStub;
  spritesheet(key: string, url: string, frameConfig?: unknown): LoaderStub;
  // As Phaser: does nothing while a run is under way. Otherwise resets the totals to the queue,
  // emits START, and completes at once when nothing is queued.
  start(): void;
  svg(key: string, url: string, svgConfig?: unknown): LoaderStub;
  // Driving. add makes a file and queues it. complete ends the run: it clears the queue and
  // emits COMPLETE with the totals. file makes a file under the prefixed key and the
  // path-prefixed URL, with no linked or multi-file parent, with maxRetries retries left and
  // xhrSettings.timeout of timeout (undefined, unset, by default, as Phaser leaves it so that the
  // request takes the loader's), and queues nothing. finish settles
  // every queued file, loaded unless failing names its key or URL, then completes. keys and
  // queued list the queue's keys and [type, key, url] entries. queue adds a file to the queue,
  // counts it into a run under way and emits ADD. settle ends a queued file's last attempt:
  // loaded, emitting FILE_LOAD, or failed with retriesLeft of its retries unused, emitting
  // FILE_LOAD_ERROR.
  add(type: string, key: string, url: string, config?: unknown, timeout?: number): StubFile;
  complete(): void;
  file(type: string, key: string, url: string, config?: unknown, timeout?: number): StubFile;
  finish(failing?: readonly string[]): void;
  keys(): string[];
  queue(file: StubFile): StubFile;
  queued(): [type: string, key: string, url: string][];
  settle(file: StubFile, loaded: boolean, retriesLeft?: number): void;
}

const { ADD, COMPLETE, FILE_LOAD, FILE_LOAD_ERROR, START } = PHASER_EVENTS.Loader.Events;

// A loader stub with an empty queue, idle. Pass it as a Scene's load, for example as the load
// override of sceneStub, which it replaces whole.
export function loaderStub(): LoaderStub {
  const loader = emitter({
    baseURL: "",
    list: new Set<StubFile>(),
    loading: false,
    maxRetries: LOADER_CONFIG.maxRetries,
    path: "",
    prefix: "",
    starts: 0,
    totalComplete: 0,
    totalFailed: 0,
    totalToLoad: 0,
    xhr: { timeout: LOADER_CONFIG.timeout },
  }) as LoaderStub;
  const queueing =
    (type: string) =>
    (key: string, url: string, config?: unknown): LoaderStub => {
      loader.add(type, key, url, config);
      return loader;
    };
  return Object.assign(loader, {
    add(type: string, key: string, url: string, config?: unknown, timeout?: number) {
      return loader.queue(loader.file(type, key, url, config, timeout));
    },
    complete() {
      loader.loading = false;
      loader.list.clear();
      loader.emit(COMPLETE, loader, loader.totalComplete, loader.totalFailed);
    },
    file(type: string, key: string, url: string, config?: unknown, timeout?: number): StubFile {
      return {
        config,
        key: loader.prefix + key,
        linkFile: null,
        multiFile: null,
        retryAttempts: loader.maxRetries,
        type,
        url: loader.path + url,
        xhrSettings: { timeout },
      };
    },
    finish(failing: readonly string[] = []) {
      for (const file of [...loader.list]) {
        loader.settle(file, !(failing.includes(file.key) || failing.includes(file.url)));
      }
      loader.complete();
    },
    image: queueing("image"),
    isLoading: () => loader.loading,
    json: queueing("json"),
    keys: () => [...loader.list].map(({ key }) => key),
    queue(file: StubFile) {
      loader.list.add(file);
      loader.emit(ADD, file.key, file.type, loader, file);
      if (loader.loading) {
        loader.totalToLoad += 1;
      }
      return file;
    },
    queued: () =>
      [...loader.list].map(({ key, type, url }): [string, string, string] => [type, key, url]),
    settle(file: StubFile, loaded: boolean, retriesLeft = 0) {
      loader.list.delete(file);
      if (loaded) {
        loader.totalComplete += 1;
        loader.emit(FILE_LOAD, file);
      } else {
        loader.totalFailed += 1;
        file.retryAttempts = retriesLeft;
        loader.emit(FILE_LOAD_ERROR, file);
      }
    },
    spritesheet: queueing("spritesheet"),
    start() {
      loader.starts += 1;
      if (loader.loading) {
        return;
      }
      loader.totalComplete = 0;
      loader.totalFailed = 0;
      loader.totalToLoad = loader.list.size;
      loader.emit(START, loader);
      if (loader.list.size === 0) {
        loader.complete();
      } else {
        loader.loading = true;
      }
    },
    svg: queueing("svg"),
  });
}
