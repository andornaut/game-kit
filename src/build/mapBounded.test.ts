import { describe, expect, it, vi } from "vitest";

import { limitConcurrency, mapBounded } from "./mapBounded.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

it("starts another item only when a slot frees and returns results in input order", async () => {
  const first = deferred<string>();
  const second = deferred<string>();
  const thirdStarted = deferred<void>();
  const mapper = vi.fn((item: string) => {
    if (item === "first") {
      return first.promise;
    }
    if (item === "second") {
      return second.promise;
    }
    thirdStarted.resolve();
    return Promise.resolve("THIRD");
  });
  const result = mapBounded(2, mapper, ["first", "second", "third"]);
  expect(mapper.mock.calls).toEqual([["first"], ["second"]]);

  second.resolve("SECOND");
  await thirdStarted.promise;
  expect(mapper.mock.calls).toEqual([["first"], ["second"], ["third"]]);

  first.resolve("FIRST");
  await expect(result).resolves.toEqual(["FIRST", "SECOND", "THIRD"]);
});

it("rejects before a surviving worker settles and lets that worker claim the next item", async () => {
  const first = deferred<number>();
  const second = deferred<number>();
  const thirdStarted = deferred<void>();
  const problem = new Error("read failed");
  const mapper = vi.fn((item: number) => {
    if (item === 1) {
      return first.promise;
    }
    if (item === 2) {
      return second.promise;
    }
    thirdStarted.resolve();
    return Promise.resolve(item);
  });
  const result = mapBounded(2, mapper, [1, 2, 3]);
  first.reject(problem);
  await expect(result).rejects.toBe(problem);
  expect(mapper.mock.calls).toEqual([[1], [2]]);

  second.resolve(2);
  await thirdStarted.promise;
  expect(mapper.mock.calls).toEqual([[1], [2], [3]]);
});

it("returns an empty array without mapping empty input", async () => {
  const mapper = vi.fn(async (item: number) => item);
  await expect(mapBounded(2, mapper, [])).resolves.toEqual([]);
  expect(mapper).not.toHaveBeenCalled();
});

it.each([0, -1, 1.5, NaN, Infinity])("rejects invalid limit %s before mapping", async (limit) => {
  const mapper = vi.fn(async (item: number) => item);
  await expect(mapBounded(limit, mapper, [1])).rejects.toThrow(RangeError);
  await expect(mapBounded(limit, mapper, [])).rejects.toThrow(RangeError);
  expect(mapper).not.toHaveBeenCalled();
});

describe("limitConcurrency", () => {
  it("shares one limit across callers and starts waiting calls in call order", async () => {
    const pending = new Map<string, ReturnType<typeof deferred<string>>>();
    const read = vi.fn((name: string) => {
      const call = deferred<string>();
      pending.set(name, call);
      return call.promise;
    });
    const limited = limitConcurrency(2, read);
    const first = limited("a");
    const second = limited("b");
    // Another caller fanning out over the same limited function.
    const others = ["c", "d"].map(async (name) => limited(name));
    expect(read.mock.calls).toEqual([["a"], ["b"]]);

    pending.get("b")!.resolve("B");
    await expect(second).resolves.toBe("B");
    expect(read.mock.calls).toEqual([["a"], ["b"], ["c"]]);

    pending.get("a")!.reject(new Error("a failed"));
    await expect(first).rejects.toThrow("a failed");
    expect(read.mock.calls).toEqual([["a"], ["b"], ["c"], ["d"]]);

    pending.get("c")!.resolve("C");
    pending.get("d")!.resolve("D");
    await expect(Promise.all(others)).resolves.toEqual(["C", "D"]);

    // Every slot is free again.
    const later = ["e", "f"].map(async (name) => limited(name));
    expect(read.mock.calls.slice(4)).toEqual([["e"], ["f"]]);
    pending.get("e")!.resolve("E");
    pending.get("f")!.resolve("F");
    await expect(Promise.all(later)).resolves.toEqual(["E", "F"]);
  });

  it("refuses a limit that is not a positive integer", () => {
    for (const limit of [0, 1.5, Number.NaN]) {
      expect(() => limitConcurrency(limit, async () => 0)).toThrow(RangeError);
    }
  });
});
