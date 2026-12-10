import { expect, it } from "vitest";

import * as runtime from "../web/view/layoutViews.ts";
import * as test from "./layoutViews.ts";

it("gives the same layout views as the runtime module", () => {
  expect(test.NOTCHED_PHONE).toBe(runtime.NOTCHED_PHONE);
  expect(test.layoutViews).toBe(runtime.layoutViews);
});
