// Both terrain searches keep their own ranking and use the same binary heap.
export function pushSearchEntry<Entry>(
  before: (a: Entry, b: Entry) => boolean,
  entries: Entry[],
  entry: Entry,
): void {
  let index = entries.length;
  entries.push(entry);
  while (index > 0) {
    const parent = (index - 1) >> 1;
    if (!before(entry, entries[parent]!)) {
      break;
    }
    entries[index] = entries[parent]!;
    index = parent;
  }
  entries[index] = entry;
}

export function popSearchEntry<Entry>(
  before: (a: Entry, b: Entry) => boolean,
  entries: Entry[],
): Entry | undefined {
  const top = entries[0];
  const last = entries.pop();
  if (entries.length === 0) {
    return top;
  }
  let index = 0;
  for (;;) {
    let child = index * 2 + 1;
    if (child >= entries.length) {
      break;
    }
    if (child + 1 < entries.length && before(entries[child + 1]!, entries[child]!)) {
      child++;
    }
    if (!before(entries[child]!, last!)) {
      break;
    }
    entries[index] = entries[child]!;
    index = child;
  }
  entries[index] = last!;
  return top;
}
