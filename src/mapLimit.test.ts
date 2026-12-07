import { expect, it, vi } from "vitest";

import { mapLimit } from "./mapLimit.ts";

function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

it("passes each mapper the input index with a limit larger than the array", async () => {
  const mapper = vi.fn(async (item: string, index: number) => `${item}:${index}`);
  await expect(mapLimit(100, mapper, ["b", "a"])).resolves.toEqual(["b:0", "a:1"]);
  expect(mapper.mock.calls).toEqual([
    ["b", 0],
    ["a", 1],
  ]);
});

it("refills a slot until a pending peer rejects", async () => {
  const first = deferred();
  const second = deferred();
  const third = deferred();
  const thirdStarted = deferred();
  const problem = new Error("item 1 failed");
  const mapper = vi.fn((item: number) => {
    if (item === 0) {
      return first.promise;
    }
    if (item === 1) {
      return second.promise;
    }
    thirdStarted.resolve();
    return third.promise;
  });
  const result = mapLimit(2, mapper, [0, 1, 2, 3]);
  expect(mapper.mock.calls).toEqual([
    [0, 0],
    [1, 1],
  ]);

  first.resolve();
  await thirdStarted.promise;
  expect(mapper.mock.calls).toEqual([
    [0, 0],
    [1, 1],
    [2, 2],
  ]);

  // Resolving a slot and rejecting a peer in the same turn must leave item 3 unclaimed.
  third.resolve();
  second.reject(problem);
  await expect(result).rejects.toBe(problem);
  expect(mapper.mock.calls).toEqual([
    [0, 0],
    [1, 1],
    [2, 2],
  ]);
});

it("rejects a synchronous throw while letting a surviving worker continue", async () => {
  const peer = deferred();
  const nextStarted = deferred();
  const problem = new Error("item 0 threw");
  const mapper = vi.fn((item: number) => {
    if (item === 0) {
      throw problem;
    }
    if (item === 1) {
      return peer.promise;
    }
    nextStarted.resolve();
    return Promise.resolve();
  });
  const result = mapLimit(2, mapper, [0, 1, 2]);
  await expect(result).rejects.toBe(problem);
  expect(mapper.mock.calls).toEqual([
    [0, 0],
    [1, 1],
  ]);

  peer.resolve();
  await nextStarted.promise;
  expect(mapper.mock.calls).toEqual([
    [0, 0],
    [1, 1],
    [2, 2],
  ]);
});
