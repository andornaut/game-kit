import { expect, it } from "vitest";

import { requestPersistentStorage } from "./storagePersistence.ts";

type StorageManagerLike = NonNullable<Parameters<typeof requestPersistentStorage>[0]>;
type StoragePersistence = Awaited<ReturnType<typeof requestPersistentStorage>>;

// A storage manager answering persisted() and persist() with a value or a rejection, counting
// persist() calls; missing omits persist.
type Answer = "missing" | "rejects" | boolean;

function manager(persisted: Answer, persist: Answer) {
  const calls = { persist: 0 };
  const answer = (value: Answer) =>
    value === "rejects" ? Promise.reject(new Error("denied")) : Promise.resolve(value === true);
  const fake: StorageManagerLike = {
    ...(persisted === "missing" ? {} : { persisted: () => answer(persisted) }),
    ...(persist === "missing"
      ? {}
      : {
          persist: () => {
            calls.persist += 1;
            return answer(persist);
          },
        }),
  };
  return { calls, fake };
}

it.each<[string, Answer, Answer, StoragePersistence, number]>([
  ["no persist()", true, "missing", "unsupported", 0],
  ["storage kept already", true, false, "persisted", 0],
  ["a granted request", false, true, "persisted", 1],
  ["a refused request", false, false, "bestEffort", 1],
  ["a persist() that rejects", false, "rejects", "bestEffort", 1],
  ["a persisted() that rejects", "rejects", true, "persisted", 1],
  ["no persisted()", "missing", false, "bestEffort", 1],
])("answers %s", async (_, persisted, persist, expected, persistCalls) => {
  const { calls, fake } = manager(persisted, persist);
  await expect(requestPersistentStorage(fake)).resolves.toBe(expected);
  expect(calls.persist).toBe(persistCalls);
});

it("answers unsupported without a storage manager", async () => {
  await expect(requestPersistentStorage(undefined)).resolves.toBe("unsupported");
});
