import { expect, it, vi } from "vitest";

import { mapBounded } from "./mapBounded.ts";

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
