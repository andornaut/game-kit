import { describe, expect, it, vi } from "vitest";

import { getOrInsertComputed } from "./maps.ts";

describe("getOrInsertComputed", () => {
  it("makes a key's value once and returns the stored one after", () => {
    const store = new Map<string, number[]>();
    let made = 0;
    const make = () => {
      made += 1;
      return [made];
    };
    const first = getOrInsertComputed("a", make, store);
    expect(getOrInsertComputed("a", make, store)).toBe(first);
    expect(getOrInsertComputed("b", make, store)).toEqual([2]);
    expect(made).toBe(2);
  });

  it("passes the actual key to the initializer only on a WeakMap miss", () => {
    const key = { name: "a" };
    const store = new WeakMap<typeof key, string[]>();
    const get = vi.spyOn(store, "get");
    const set = vi.spyOn(store, "set");
    const make = vi.fn((input: typeof key) => [input.name]);

    const first = getOrInsertComputed(key, make, store);
    expect(first).toEqual(["a"]);
    expect(getOrInsertComputed(key, make, store)).toBe(first);
    expect(make).toHaveBeenCalledExactlyOnceWith(key);
    expect(make.mock.calls[0]![0]).toBe(key);
    expect(get.mock.calls).toEqual([[key], [key]]);
    expect(set).toHaveBeenCalledExactlyOnceWith(key, first);
  });

  it("leaves a miss unfilled when the initializer throws", () => {
    const store = new Map<string, string>();
    const failure = new Error("could not make the value");
    expect(() =>
      getOrInsertComputed(
        "a",
        () => {
          throw failure;
        },
        store,
      ),
    ).toThrow(failure);
    expect(store.has("a")).toBe(false);
    expect(getOrInsertComputed("a", (key) => key.toUpperCase(), store)).toBe("A");
  });
});
