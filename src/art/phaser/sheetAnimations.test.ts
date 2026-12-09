import { describe, expect, it, vi } from "vitest";

import { sceneStub } from "../../testing/phaser/sceneStub.ts";
import type { AsepriteSheet } from "../aseprite.ts";
import { createSheetAnimations } from "./sheetAnimations.ts";

vi.mock("phaser", () => {
  throw new Error("Sheet animations must not load Phaser at runtime");
});

const SHEET: AsepriteSheet = {
  frames: {
    "s 0.aseprite": { duration: 400 },
    "s 1.aseprite": { duration: 130 },
    "s 2.aseprite": { duration: 80 },
  },
  meta: {
    frameTags: [
      { direction: "forward", from: 0, name: "rest", to: 0 },
      { direction: "pingpong", from: 0, name: "press", to: 2 },
    ],
  },
};

const frame = (index: number, duration: number) => ({
  duration,
  frame: `s ${index}.aseprite`,
  key: "chrome",
});
const REST = [frame(0, 400)];
const PRESS = [frame(0, 400), frame(1, 130), frame(2, 80), frame(1, 130)];

function created(options: Parameters<typeof createSheetAnimations>[1], sheet = SHEET) {
  const { anims } = sceneStub(vi.fn);
  createSheetAnimations(anims, options, sheet);
  return vi.mocked(anims.create).mock.calls.map(([config]) => config);
}

describe("createSheetAnimations", () => {
  it("creates each tag's animation in play order under the texture's keys", () => {
    expect(created({ once: ["press"], textureKey: "chrome" })).toEqual([
      { frames: REST, key: "chrome:rest", repeat: -1 },
      { frames: PRESS, key: "chrome:press", repeat: 0 },
    ]);
  });

  it("creates only the included tags", () => {
    const include = (tag: string) => tag === "press";
    expect(created({ include, once: [], textureKey: "chrome" })).toEqual([
      { frames: PRESS, key: "chrome:press", repeat: -1 },
    ]);
  });

  it("sets each animation's duration to its tag's total with duration total", () => {
    expect(created({ duration: "total", once: [], textureKey: "chrome" })).toEqual([
      { duration: 400, frames: REST, key: "chrome:rest", repeat: -1 },
      { duration: 1_140, frames: PRESS, key: "chrome:press", repeat: -1 },
    ]);
  });

  it("throws on a tag naming a missing frame before creating any animation", () => {
    const walk = { direction: "forward" as const, from: 2, name: "walk", to: 3 };
    const sheet = { ...SHEET, meta: { frameTags: [...(SHEET.meta.frameTags ?? []), walk] } };
    const { anims } = sceneStub(vi.fn);
    expect(() => createSheetAnimations(anims, { once: [], textureKey: "chrome" }, sheet)).toThrow(
      "walk",
    );
    expect(anims.create).not.toHaveBeenCalled();
  });
});
