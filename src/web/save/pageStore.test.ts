import { describe, expect, it } from "vitest";

import { createPageStore, type PageStorageLike } from "./pageStore.ts";

function mapStorage(entries: Map<string, string>): PageStorageLike {
  return {
    getItem: (key) => entries.get(key) ?? null,
    removeItem: (key) => {
      entries.delete(key);
    },
    setItem: (key, value) => {
      entries.set(key, value);
    },
  };
}

function fail(): never {
  throw new Error("SecurityError");
}

// Storage whose every method throws, as a quota or a blocked site does.
const throwingStorage: PageStorageLike = { getItem: fail, removeItem: fail, setItem: fail };

describe("createPageStore", () => {
  it("reads, writes and removes through the storage", () => {
    const entries = new Map<string, string>();
    const store = createPageStore(() => mapStorage(entries));
    const written = store.write("key", "value");
    const read = store.read("key");
    store.remove("key");
    expect({ read, remaining: [...entries], unset: store.read("key"), written }).toEqual({
      read: "value",
      remaining: [],
      unset: null,
      written: true,
    });
  });

  it.each<[string, () => PageStorageLike]>([
    ["a lookup that throws", fail],
    ["a missing storage", () => undefined as unknown as PageStorageLike],
    ["storage methods that throw", () => throwingStorage],
  ])("plays on through %s", (_, lookup) => {
    const store = createPageStore(lookup);
    expect({
      read: store.read("key"),
      remove: store.remove("key"),
      write: store.write("key", "value"),
    }).toEqual({ read: null, remove: undefined, write: false });
  });
});
