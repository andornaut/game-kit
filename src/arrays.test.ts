import { describe, expect, it, vi } from "vitest";

import { partitionPoint, removeItem, uniqueBy } from "./arrays.ts";

describe("partitionPoint", () => {
  it.each([
    { below: 0, index: 0, items: [] },
    { below: 1, index: 0, items: [1, 2, 3] },
    { below: 2, index: 1, items: [1, 2, 2, 3] },
    { below: 3, index: 3, items: [1, 2, 2, 3] },
    { below: 9, index: 4, items: [1, 2, 2, 3] },
  ])("finds the first of $items not below $below at $index", ({ below, index, items }) => {
    expect(partitionPoint((item) => item < below, items)).toBe(index);
  });
});

describe("removeItem", () => {
  it("leaves a nonempty array unchanged when the item is absent", () => {
    const items = [1, 2, 3];
    removeItem(4, items);
    expect(items).toEqual([1, 2, 3]);
  });

  it("removes only the first matching item and keeps the remaining order", () => {
    const items = [1, 2, 3, 2, 4];
    removeItem(2, items);
    expect(items).toEqual([1, 3, 2, 4]);
  });
});

describe("uniqueBy", () => {
  it("keeps the first original item for each exact key in input order", () => {
    const first = { id: "x", value: 1 };
    const second = { id: "y", value: 2 };
    const duplicate = { id: "x", value: 3 };
    const distinct = { id: "X", value: 4 };
    const items = Object.freeze([first, second, duplicate, distinct]);
    const key = vi.fn((item: (typeof items)[number]) => item.id);

    const result = uniqueBy(key, items);

    expect(result).toEqual([first, second, distinct]);
    expect(result[0]).toBe(first);
    expect(result).not.toBe(items);
    expect(key.mock.calls).toEqual([[first], [second], [duplicate], [distinct]]);
  });

  it("returns a fresh empty array without calling the key function", () => {
    const items: readonly string[] = [];
    const key = vi.fn((item: string) => item);
    const result = uniqueBy(key, items);
    expect(result).toEqual([]);
    expect(result).not.toBe(items);
    expect(key).not.toHaveBeenCalled();
  });
});
