// What other areas import from web/save/; consumers import the package exports.
export { createPageStore, type PageStorageLike, type PageStore } from "./pageStore.ts";
export { browserStorage, lazyStorage } from "./storage.ts";
