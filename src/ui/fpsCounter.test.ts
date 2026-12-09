import { expect, it } from "vitest";

import { FPS_COUNTER_TEXT } from "./fpsCounter.ts";

it("words the FPS counter setting as shared policy fixes it", () => {
  expect(FPS_COUNTER_TEXT).toEqual({
    label: "FPS counter",
    note: "Shows FPS in the bottom right.",
  });
});
