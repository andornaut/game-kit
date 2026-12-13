import { expect, it } from "vitest";

import { failingLocalStorage } from "../../../testing/dom/failingLocalStorage.ts";
import { pageLocalStore } from "./pageLocalStore.ts";

type StorageFailures = NonNullable<Parameters<typeof failingLocalStorage>[0]>;

it("reads, writes and removes raw strings in the host's localStorage", () => {
  const storage = failingLocalStorage();
  const store = pageLocalStore({ localStorage: storage });
  expect(store.read("key")).toBeNull();
  expect(store.write("key", "on")).toBe(true);
  expect(storage.entries.get("key")).toBe("on");
  expect(store.read("key")).toBe("on");
  store.remove("key");
  expect(storage.entries.has("key")).toBe(false);
});

it("looks localStorage up inside each operation", () => {
  const first = failingLocalStorage({}, new Map([["key", "first"]]));
  const second = failingLocalStorage({}, new Map([["key", "second"]]));
  const host = { localStorage: first };
  const store = pageLocalStore(host);
  expect(store.read("key")).toBe("first");
  host.localStorage = second;
  expect(store.read("key")).toBe("second");
});

it("never throws when the localStorage property throws", () => {
  const store = pageLocalStore({
    get localStorage(): Storage {
      throw new Error("blocked");
    },
  });
  expect({
    read: store.read("key"),
    remove: store.remove("key"),
    write: store.write("key", "on"),
  }).toEqual({ read: null, remove: undefined, write: false });
});

it.each<[string, StorageFailures, string | null]>([
  ["blocked", { unavailable: true }, null],
  ["a full", { quota: 0 }, "kept"],
])("plays on with %s storage", (_, failures, read) => {
  const storage = failingLocalStorage(failures, new Map([["key", "kept"]]));
  const store = pageLocalStore({ localStorage: storage });
  const write = store.write("key", "on");
  store.remove("other");
  expect({ entries: [...storage.entries], write }).toEqual({
    entries: [["key", "kept"]],
    write: false,
  });
  expect(store.read("key")).toBe(read);
});
