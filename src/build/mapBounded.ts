import { mapOrdered } from "../mapLimit.ts";

// A failed worker stops and rejects the result. Other workers keep processing unclaimed items.
export function mapBounded<Item, Result>(
  limit: number,
  mapper: (item: Item) => Promise<Result>,
  items: readonly Item[],
): Promise<Result[]> {
  return mapOrdered(
    { failure: "continue", name: "mapBounded" },
    limit,
    (item) => mapper(item),
    items,
  );
}

// fn with at most limit calls in flight across every caller of the returned function: a call
// made at the limit waits, in call order, for an earlier call to settle, fulfilled or rejected.
// Each call resolves or rejects with its own fn result. Wrapping a file reader bounds the files
// open at once however its callers fan out.
export function limitConcurrency<Args extends unknown[], Result>(
  limit: number,
  fn: (...args: Args) => Promise<Result>,
): (...args: Args) => Promise<Result> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`limitConcurrency needs a positive integer limit, not ${limit}`);
  }
  let active = 0;
  const waiting: (() => void)[] = [];
  // A settled call hands its slot to the oldest waiting call, or frees it.
  const release = () => {
    const next = waiting.shift();
    if (next === undefined) {
      active -= 1;
    } else {
      next();
    }
  };
  return async (...args) => {
    if (active < limit) {
      active += 1;
    } else {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    }
    try {
      return await fn(...args);
    } finally {
      release();
    }
  };
}
