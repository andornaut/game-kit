import { expect, it } from "vitest";

import { cacheKeyFor, type CachePolicy, isHashedAssetUrl } from "./cachePolicy.ts";

const POLICY: CachePolicy = {
  cacheNamePrefix: "game-",
  hashedAssetPrefix: "/assets/",
};

it("requires the hashed asset prefix at the start of the URL", () => {
  expect(isHashedAssetUrl(POLICY, "/art/assets/a.png")).toBe(false);
});

it("preserves a directory cache key", () => {
  expect(cacheKeyFor("/play/")).toBe("/play/");
});
