// How many files build-time code reads at once: each read holds a file descriptor until it
// finishes, and a build host's descriptor limit can be as low as 256.
export const READ_LIMIT = 16;

// Maps in item order and stops taking new work when a mapper promise rejects.
export function mapLimit<T, R>(
  limit: number,
  map: (item: T, index: number) => Promise<R>,
  items: readonly T[],
): Promise<R[]> {
  return mapOrdered({ failure: "stop", name: "mapLimit" }, limit, map, items);
}

// Internal scheduler. Each worker claims one index, then waits for its mapper before claiming again.
export async function mapOrdered<T, R>(
  context: { readonly failure: "continue" | "stop"; readonly name: string },
  limit: number,
  mapper: (item: T, index: number) => Promise<R>,
  items: readonly T[],
): Promise<R[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`${context.name} needs a positive integer limit, not ${limit}`);
  }

  const results = new Array<R>(items.length);
  const pending = items.keys();
  let stopped = false;
  const stop = (error: unknown): never => {
    stopped = true;
    throw error;
  };
  const worker = async (): Promise<void> => {
    for (const index of pending) {
      if (stopped) {
        return;
      }
      const result = mapper(items[index] as T, index);
      // A synchronous throw above stops only its own worker, as before.
      if (context.failure === "stop") {
        // Record rejection before peers resume from their chained promises.
        // eslint-disable-next-line no-await-in-loop
        await result.then((value) => {
          results[index] = value;
        }, stop);
      } else {
        // eslint-disable-next-line no-await-in-loop
        results[index] = await result;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
