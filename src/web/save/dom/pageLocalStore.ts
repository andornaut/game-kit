// A window's localStorage as a store that never throws (createSessionStore).
import { createSessionStore, type SessionStorageLike, type SessionStore } from "../index.ts";

export type { SessionStore } from "../index.ts";

// The part of a window the store reads.
export interface LocalStorageHost {
  readonly localStorage: SessionStorageLike;
}

// host.localStorage as raw strings, with no prefix or encoding, looked up inside each operation's
// guard, as reading the property itself throws where the browser blocks site data. A read finds
// null when the key is unset or the storage is missing or throws, a write returns whether the
// value was stored, and a remove does nothing where the storage fails.
export function pageLocalStore(host: LocalStorageHost): SessionStore {
  return createSessionStore(() => host.localStorage);
}
