// Asks the browser to keep the site's storage, a game's save and downloaded build included, when
// it would otherwise evict it: under storage pressure, or Safari's 7 days without a visit. The
// game asks once at boot, installed or in a browser tab. Firefox asks the player; Chromium and
// Safari decide on their own heuristics without asking. The build installer never asks.

// persisted: the browser keeps the storage. bestEffort: it may evict it. unsupported: the browser
// has no StorageManager.persist.
type StoragePersistence = "bestEffort" | "persisted" | "unsupported";

// The parts of navigator.storage this uses, so tests can pass a fake.
interface StorageManagerLike {
  persist?(): Promise<boolean>;
  persisted?(): Promise<boolean>;
}

// Whether the browser keeps the storage already, false when it cannot say.
async function isPersisted(manager: StorageManagerLike): Promise<boolean> {
  try {
    return (await manager.persisted?.()) === true;
  } catch {
    return false;
  }
}

// Asks once, unless the storage is kept already. Never rejects and never throws, so a caller that
// does not wait for it is never held up: a refusal or an error reads as bestEffort.
export async function requestPersistentStorage(
  manager: StorageManagerLike | undefined,
): Promise<StoragePersistence> {
  if (typeof manager?.persist !== "function") {
    return "unsupported";
  }
  if (await isPersisted(manager)) {
    return "persisted";
  }
  try {
    return (await manager.persist()) ? "persisted" : "bestEffort";
  } catch {
    return "bestEffort";
  }
}
