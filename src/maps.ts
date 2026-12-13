// A Map or WeakMap, as getOrInsertComputed uses it.
interface KeyedStore<Key, Value> {
  get(key: Key): Value | undefined;
  set(key: Key, value: Value): unknown;
}

// The value store holds for key. On a miss, calls create with key and stores its result.
export function getOrInsertComputed<Key, Value>(
  key: Key,
  create: (key: Key) => Value,
  store: KeyedStore<Key, Value>,
): Value {
  let value = store.get(key);
  if (value === undefined) {
    value = create(key);
    store.set(key, value);
  }
  return value;
}
