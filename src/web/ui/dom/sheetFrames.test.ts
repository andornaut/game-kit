// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createFrameCuts,
  cutFrame,
  NINE_SLICE_PART_CLASS,
  nineSliceElements,
  setNineSlice,
} from "./sheetFrames.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

// The canvas the cut draws on: its 2D context's drawImage and the blob it encodes to.
function stubCanvas(blob: Blob | null, context = { drawImage: vi.fn() }) {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(blob));
  return context;
}

describe("createFrameCuts", () => {
  it("cuts each key once, again after a rejection, and revokes what it forgets", async () => {
    const cuts = createFrameCuts();
    const cut = vi.fn(() => Promise.resolve("blob:a"));
    const first = cuts.get("a", cut);
    expect(cuts.get("a", cut)).toBe(first);
    expect(await first).toBe("blob:a");
    expect(cut).toHaveBeenCalledOnce();
    const failing = vi.fn(() => Promise.reject(new Error("no canvas")));
    await expect(cuts.get("b", failing)).rejects.toThrow("no canvas");
    await expect(cuts.get("b", failing)).rejects.toThrow("no canvas");
    expect(failing).toHaveBeenCalledTimes(2);
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    cuts.clear();
    await Promise.resolve();
    await Promise.resolve();
    expect(revoke).toHaveBeenCalledWith("blob:a");
    cuts.get("a", cut);
    expect(cut).toHaveBeenCalledTimes(2);
  });

  it("keeps a newer cut when an older rejected one settles after a clear", async () => {
    const cuts = createFrameCuts();
    let reject!: (error: Error) => void;
    const old = cuts.get(
      "a",
      () =>
        new Promise<string>((_resolve, rejecting) => {
          reject = rejecting;
        }),
    );
    cuts.clear();
    const newer = cuts.get("a", () => Promise.resolve("blob:new"));
    reject(new Error("late"));
    await expect(old).rejects.toThrow("late");
    expect(cuts.get("a", () => Promise.resolve("blob:other"))).toBe(newer);
  });
});

describe("cutFrame", () => {
  it("draws the frame's rect alone onto a canvas its size and returns its blob: URL", async () => {
    const context = stubCanvas(new Blob(["png"], { type: "image/png" }));
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:frame");
    const source = document.createElement("img");
    const url = await cutFrame(document, source, { height: 24, width: 16, x: 32, y: 8 });
    expect(url).toBe("blob:frame");
    expect(create).toHaveBeenCalledOnce();
    expect(context.drawImage).toHaveBeenCalledWith(source, 32, 8, 16, 24, 0, 0, 16, 24);
    const canvas = vi.mocked(HTMLCanvasElement.prototype.getContext).mock.contexts[0] as
      HTMLCanvasElement | undefined;
    expect([canvas?.width, canvas?.height]).toEqual([16, 24]);
  });

  it("rejects when the canvas cannot encode the frame", async () => {
    stubCanvas(null);
    await expect(
      cutFrame(document, document.createElement("img"), { height: 1, width: 1, x: 0, y: 0 }),
    ).rejects.toThrow();
  });
});

describe("setNineSlice", () => {
  it("sets the frame's image and slice insets as its named properties", () => {
    const element = document.createElement("div");
    setNineSlice(
      "ui-button-pressed",
      { slice: { bottom: 6, left: 4, right: 5, top: 3 }, url: "blob:frame" },
      element,
    );
    expect([
      element.style.getPropertyValue("--ui-button-pressed-image"),
      element.style.getPropertyValue("--ui-button-pressed-slice"),
    ]).toEqual(['url("blob:frame")', "3 5 6 4"]);
  });
});

describe("nineSliceElements", () => {
  it("places one part element per part, showing its art stretched to its box", () => {
    const [corner, middle] = nineSliceElements(
      document,
      { frame: { x: 10, y: 20 }, sheet: { height: 32, width: 64 }, url: "blob:sheet" },
      [
        {
          box: { height: 8, left: 0, top: 0, width: 8 },
          from: { height: 4, width: 4, x: 0, y: 0 },
        },
        {
          box: { height: 24, left: 8, top: 8, width: 84 },
          from: { height: 4, width: 4, x: 4, y: 4 },
        },
      ],
    );
    expect(corner!.className).toBe(NINE_SLICE_PART_CLASS);
    expect(corner!.style.backgroundImage).toBe('url("blob:sheet")');
    expect(corner!.style.backgroundPosition).toBe("-20px -40px");
    expect([
      middle!.style.left,
      middle!.style.top,
      middle!.style.width,
      middle!.style.height,
    ]).toEqual(["8px", "8px", "84px", "24px"]);
    expect(middle!.style.backgroundSize).toBe("1344px 192px");
  });
});
