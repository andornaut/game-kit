// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buttonSkinProperty, createButtonSkin, cutFrameSkin } from "./buttonSkin.ts";

const BASE = `${location.origin}/art/ui/`;
const MANIFEST = `${BASE}manifest.json`;

const SOURCE = {
  manifestUrl: "/art/ui/manifest.json",
  sheets: ["ui-button", "ui-button-primary"],
  tags: ["normal", "pressed"],
};

const frame = (x: number) => ({ duration: 100, frame: { h: 8, w: 16, x, y: 4 } });
const tag = (name: string, from: number, to = from, direction = "forward") => ({
  direction,
  from,
  name,
  to,
});

// A sheet whose frames sit side by side, 16 px apart, with a normal and a pressed tag.
const sheet = (tags = [tag("normal", 0), tag("pressed", 1)]) => ({
  frames: { "b 0.aseprite": frame(0), "b 1.aseprite": frame(16), "b 2.aseprite": frame(32) },
  meta: { frameTags: tags },
});

const sprite = (key: string) => ({ json: `${key}.json`, key, png: `${key}.png` });

// Responses by URL; a URL with none answers 404.
let responses: Map<string, unknown>;
let fetched: string[];
let decoded: string[];
let failingImages: Set<string>;
let drawn: number[][];
let created: number;

beforeEach(() => {
  responses = new Map<string, unknown>([
    [MANIFEST, { sprites: [sprite("ui-button"), sprite("ui-button-primary")] }],
    [`${BASE}ui-button.json`, sheet()],
    [`${BASE}ui-button-primary.json`, sheet()],
  ]);
  fetched = [];
  decoded = [];
  failingImages = new Set();
  drawn = [];
  created = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      fetched.push(url);
      const body = responses.get(url);
      return Promise.resolve({
        json: () => Promise.resolve(body),
        ok: body !== undefined,
        status: body === undefined ? 404 : 200,
      });
    }),
  );
  vi.spyOn(HTMLImageElement.prototype, "decode").mockImplementation(function (
    this: HTMLImageElement,
  ) {
    const url = this.getAttribute("src") ?? "";
    decoded.push(url);
    return failingImages.has(url) ? Promise.reject(new Error(url)) : Promise.resolve();
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: (_source: unknown, ...args: number[]) => drawn.push(args.slice(0, 4)),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
    callback(new Blob(["png"], { type: "image/png" }));
  });
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${created++}`);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const property = (root: HTMLElement, sheetKey: string, tagName: string) =>
  root.style.getPropertyValue(buttonSkinProperty(sheetKey, tagName));

describe("createButtonSkin", () => {
  it("fetches and cuts each sheet once, however many roots it is applied to", async () => {
    const skin = createButtonSkin(document, SOURCE);
    const first = document.createElement("div");
    const second = document.createElement("div");
    const [firstUrls, secondUrls] = await Promise.all([skin.apply(first), skin.apply(second)]);
    await skin.apply(document.createElement("div"));
    expect([...fetched].sort()).toEqual([
      MANIFEST,
      `${BASE}ui-button-primary.json`,
      `${BASE}ui-button.json`,
    ]);
    expect([...decoded].sort()).toEqual([`${BASE}ui-button-primary.png`, `${BASE}ui-button.png`]);
    expect(created).toBe(4);
    expect(secondUrls).toEqual(firstUrls);
    expect(property(second, "ui-button-primary", "pressed")).toBe(
      property(first, "ui-button-primary", "pressed"),
    );
  });

  it("sets each wanted tag's cut frame as --<sheet>-<tag>, and resolves to the URLs set", async () => {
    responses.set(`${BASE}ui-button.json`, sheet([tag("normal", 0), tag("disabled", 2)]));
    const root = document.createElement("div");
    const urls = await createButtonSkin(document, SOURCE).apply(root);
    const values = [
      property(root, "ui-button", "normal"),
      property(root, "ui-button", "pressed"),
      property(root, "ui-button", "disabled"),
    ];
    expect(values[0]).toMatch(/^url\("blob:\d+"\)$/);
    expect(values.slice(1)).toEqual(["", ""]);
    expect(urls).toHaveLength(3);
    expect(urls).toContain(values[0]?.slice(5, -2));
  });

  it("cuts the first frame each tag plays, by the export's frame order", async () => {
    responses.set(
      `${BASE}ui-button.json`,
      sheet([tag("normal", 1, 2), tag("pressed", 0, 2, "reverse")]),
    );
    const source = { ...SOURCE, sheets: ["ui-button"] };
    const frames = await createButtonSkin(document, source).frames;
    expect(drawn.map(([x]) => x ?? 0).sort((a, b) => a - b)).toEqual([16, 32]);
    expect(drawn[0]?.slice(1)).toEqual([4, 16, 8]);
    expect([...frames.keys()].sort()).toEqual(["--ui-button-normal", "--ui-button-pressed"]);
  });

  it("leaves a sheet the manifest lacks unset and applies the others", async () => {
    responses.set(MANIFEST, { sprites: [sprite("ui-button-primary")] });
    const root = document.createElement("div");
    await createButtonSkin(document, SOURCE).apply(root);
    expect(property(root, "ui-button", "normal")).toBe("");
    expect(property(root, "ui-button-primary", "normal")).not.toBe("");
    expect(fetched).not.toContain(`${BASE}ui-button.json`);
  });

  it("leaves a sheet whose JSON, image or shape fails unset and applies the others", async () => {
    const sheets = ["ui-button", "ui-button-primary", "ui-button-tile", "ui-button-wide"];
    responses.set(MANIFEST, { sprites: sheets.map(sprite) });
    responses.delete(`${BASE}ui-button-primary.json`);
    responses.set(`${BASE}ui-button-tile.json`, { frames: { a: { duration: 1 } }, meta: {} });
    responses.set(`${BASE}ui-button-wide.json`, sheet());
    failingImages.add(`${BASE}ui-button-wide.png`);
    const root = document.createElement("div");
    const urls = await createButtonSkin(document, { ...SOURCE, sheets }).apply(root);
    expect(sheets.map((key) => property(root, key, "normal") !== "")).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(urls).toHaveLength(2);
  });

  it("revokes a sheet's cut frames and leaves it unset when one of its cuts fails", async () => {
    let encodes = 0;
    vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation((callback) => {
      // The ui-button sheet's second frame cannot be encoded.
      callback(encodes++ === 1 ? null : new Blob(["png"], { type: "image/png" }));
    });
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const root = document.createElement("div");
    const urls = await createButtonSkin(document, { ...SOURCE, sheets: ["ui-button"] }).apply(root);
    expect([urls, root.style.length, revoke.mock.calls]).toEqual([[], 0, [["blob:0"]]]);
  });

  it("applies nothing and requests nothing again when the manifest fails", async () => {
    responses.delete(MANIFEST);
    const skin = createButtonSkin(document, SOURCE);
    const root = document.createElement("div");
    const urls = await skin.apply(root);
    await skin.apply(root);
    expect([urls, fetched, root.style.length]).toEqual([[], [MANIFEST], 0]);
  });

  it("reports each failed sheet by its key, and a failed manifest without one", async () => {
    const sheets = ["ui-button", "ui-button-primary", "ui-button-tile", "ui-missing"];
    responses.set(MANIFEST, { sprites: sheets.slice(0, 3).map(sprite) });
    responses.delete(`${BASE}ui-button-primary.json`);
    responses.set(`${BASE}ui-button-tile.json`, sheet());
    failingImages.add(`${BASE}ui-button-tile.png`);
    const failures: [boolean, string | undefined][] = [];
    const onError = (error: unknown, key?: string) => {
      failures.push([error instanceof Error, key]);
    };
    const root = document.createElement("div");
    await createButtonSkin(document, { ...SOURCE, onError, sheets }).apply(root);
    expect(failures.sort(([, a], [, b]) => String(a).localeCompare(String(b)))).toEqual([
      [true, "ui-button-primary"],
      [true, "ui-button-tile"],
      [true, "ui-missing"],
    ]);
    failures.length = 0;
    responses.delete(MANIFEST);
    await createButtonSkin(document, { ...SOURCE, onError }).apply(root);
    expect(failures).toEqual([[true, undefined]]);
  });

  it("requests everything again for a new skin", async () => {
    responses.delete(MANIFEST);
    await createButtonSkin(document, SOURCE).frames;
    await createButtonSkin(document, SOURCE).frames;
    expect(fetched).toEqual([MANIFEST, MANIFEST]);
  });
});

describe("cutFrameSkin", () => {
  const source = {} as CanvasImageSource;
  const button = {
    name: "ui-button",
    rect: { height: 2, width: 1, x: 4, y: 6 },
    slice: { bottom: 2, left: 1, right: 1, top: 3 },
    source,
  };
  const box = { name: "ui-box", rect: { height: 8, width: 8, x: 0, y: 0 }, source };

  // A 2D context whose frame holds an opaque 0x102030 pixel over a transparent 0x405060 one.
  function remapContext() {
    const put: number[][] = [];
    const context = {
      drawImage: (_source: unknown, ...args: number[]) => drawn.push(args.slice(0, 4)),
      getImageData: () => ({ data: new Uint8ClampedArray([16, 32, 48, 255, 64, 80, 96, 0]) }),
      putImageData: (image: ImageData) => put.push([...image.data]),
    };
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );
    return put;
  }

  it("cuts lit and dimmed frames and gives nine-slice and whole frame properties", async () => {
    const put = remapContext();
    const skin = await cutFrameSkin(document, { dim: (colour) => colour >> 1 }, [button, box]);
    expect(skin).toEqual({
      dimmed: { "--ui-box-image": 'url("blob:3")', "--ui-button-image": 'url("blob:2")' },
      lit: {
        "--ui-box-image": 'url("blob:1")',
        "--ui-button-border":
          "var(--ui-slice-3) var(--ui-slice-1) var(--ui-slice-2) var(--ui-slice-1)",
        "--ui-button-bottom": 2,
        "--ui-button-image": 'url("blob:0")',
        "--ui-button-left": 1,
        "--ui-button-right": 1,
        "--ui-button-slice": "3 1 2 1",
        "--ui-button-top": 3,
      },
      urls: ["blob:0", "blob:1", "blob:2", "blob:3"],
    });
    // The dimmed cuts remap the visible pixel only, then cut the whole remapped canvas.
    expect(put).toEqual([
      [8, 16, 24, 255, 64, 80, 96, 0],
      [8, 16, 24, 255, 64, 80, 96, 0],
    ]);
    expect(drawn).toEqual([
      [4, 6, 1, 2],
      [0, 0, 8, 8],
      [4, 6, 1, 2],
      [0, 0, 1, 2],
      [0, 0, 8, 8],
      [0, 0, 8, 8],
    ]);
  });

  it("cuts lit frames only without dim", async () => {
    const skin = await cutFrameSkin(document, {}, [box]);
    expect(skin).toEqual({
      dimmed: {},
      lit: { "--ui-box-image": 'url("blob:0")' },
      urls: ["blob:0"],
    });
  });

  it("rejects on an inset that is not whole before cutting", async () => {
    const half = { ...button, slice: { ...button.slice, top: 1.5 } };
    await expect(cutFrameSkin(document, {}, [half])).rejects.toThrow(RangeError);
    expect(created).toBe(0);
  });

  it("rejects on a failed cut, revoking every URL already cut", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    let encoded = 0;
    vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation((callback) => {
      callback(encoded++ === 1 ? null : new Blob(["png"], { type: "image/png" }));
    });
    await expect(cutFrameSkin(document, {}, [button, box, box])).rejects.toThrow("skin frame");
    expect(revoke.mock.calls).toEqual([["blob:0"], ["blob:1"]]);
  });
});
