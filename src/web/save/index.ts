// What other areas import from web/save/; consumers import the package exports.
export { createSessionStore, type SessionStorageLike, type SessionStore } from "./sessionStore.ts";
export { browserStorage, lazyStorage } from "./storage.ts";
