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
