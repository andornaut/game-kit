// A failed worker stops and rejects the result. Other workers keep processing unclaimed items.
export async function mapBounded<Item, Result>(
  limit: number,
  mapper: (item: Item) => Promise<Result>,
  items: readonly Item[],
): Promise<Result[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`mapBounded needs a positive integer limit, not ${limit}`);
  }

  const results = new Array<Result>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      // eslint-disable-next-line no-await-in-loop
      results[index] = await mapper(items[index] as Item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
