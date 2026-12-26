import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import type { Renderer, Textures } from "phaser";
import { describe, expect, it, vi } from "vitest";

import { filterWithoutUpload, setTextureFilters } from "./textureFilter.ts";

vi.mock("phaser", () => {
  throw new Error("Texture filtering must not load Phaser at runtime");
});

const load = createRequire(import.meta.url);
const phaser = dirname(load.resolve("phaser/package.json"));
const FilterMode = load(join(phaser, "src/textures/const.js")) as typeof Textures.FilterMode;

function source(state: { glTexture?: object | null; renderer?: object; scaleMode?: number } = {}) {
  return { ...state, setFilter: vi.fn() };
}
function manager(keys: Record<string, ReturnType<typeof source>[]>): Textures.TextureManager {
  return {
    exists: (key: string) => key in keys,
    get: (key: string) => ({ source: keys[key] }),
  } as unknown as Textures.TextureManager;
}

describe("setTextureFilters", () => {
  it("sets every source of each key to its mode", () => {
    const [a, b, c] = [source(), source(), source()];
    setTextureFilters(
      manager({ chrome: [c], tiles: [a, b] }),
      new Map([
        ["chrome", "linear"],
        ["tiles", "nearest"],
      ]),
    );
    expect([a, b, c].map((value) => value.setFilter.mock.calls)).toEqual([
      [[FilterMode.NEAREST]],
      [[FilterMode.NEAREST]],
      [[FilterMode.LINEAR]],
    ]);
  });

  it("sets a source shared by keys with one mode once", () => {
    const page = source({ renderer: {}, scaleMode: FilterMode.LINEAR });
    setTextureFilters(
      manager({ hero: [page], tree: [page] }),
      new Map([
        ["hero", "nearest"],
        ["tree", "nearest"],
      ]),
    );
    expect(page.setFilter).toHaveBeenCalledExactlyOnceWith(FilterMode.NEAREST);
  });

  it("throws on a missing key without changing any filter", () => {
    const page = source();
    expect(() =>
      setTextureFilters(
        manager({ hero: [page] }),
        new Map([
          ["hero", "nearest"],
          ["absent", "linear"],
        ]),
      ),
    ).toThrow("No texture absent to filter");
    expect(page.setFilter).not.toHaveBeenCalled();
  });

  it("throws on keys sharing a source with different modes without changing any filter", () => {
    const [page, own] = [source(), source()];
    expect(() =>
      setTextureFilters(
        manager({ hero: [own, page], tree: [page] }),
        new Map([
          ["hero", "nearest"],
          ["tree", "linear"],
        ]),
      ),
    ).toThrow("Textures hero and tree share a source with different filters");
    expect([own, page].map((value) => value.setFilter.mock.calls.length)).toEqual([0, 0]);
  });

  it("skips a matching atlas page and sets a distinct dirty source once", () => {
    const gl = { LINEAR: 0x2601, NEAREST: 0x2600, isContextLost: () => false };
    const page = source({
      glTexture: { magFilter: gl.LINEAR, minFilter: gl.LINEAR, webGLTexture: {} },
      renderer: { gl },
      scaleMode: FilterMode.LINEAR,
    });
    const dirty = source({ renderer: {}, scaleMode: FilterMode.NEAREST });
    setTextureFilters(
      { textures: manager({ hero: [page, dirty], tree: [page, dirty] }) },
      new Map([
        ["hero", "linear"],
        ["tree", "linear"],
      ]),
    );
    expect(page.setFilter).not.toHaveBeenCalled();
    expect(dirty.setFilter).toHaveBeenCalledExactlyOnceWith(FilterMode.LINEAR);
  });

  it("skips matching Canvas metadata but reapplies when WebGL cannot be verified", () => {
    const canvas = source({ renderer: {}, scaleMode: FilterMode.NEAREST });
    const gl = { LINEAR: 0x2601, NEAREST: 0x2600, isContextLost: () => true };
    const lost = source({
      glTexture: { magFilter: gl.NEAREST, minFilter: gl.NEAREST, webGLTexture: {} },
      renderer: { gl },
      scaleMode: FilterMode.NEAREST,
    });
    const missing = source({ glTexture: null, renderer: { gl }, scaleMode: FilterMode.NEAREST });
    setTextureFilters(manager({ art: [canvas, lost, missing] }), new Map([["art", "nearest"]]));
    expect(canvas.setFilter).not.toHaveBeenCalled();
    expect(lost.setFilter).toHaveBeenCalledExactlyOnceWith(FilterMode.NEAREST);
    expect(missing.setFilter).toHaveBeenCalledExactlyOnceWith(FilterMode.NEAREST);
  });

  it("reapplies after a Phaser resize resets minification despite matching scaleMode", () => {
    const { prototype } = load(
      join(phaser, "src/renderer/webgl/wrappers/WebGLTextureWrapper.js"),
    ) as typeof Renderer.WebGL.Wrappers.WebGLTextureWrapper;
    const gl = {
      CLAMP_TO_EDGE: 0x812f,
      LINEAR: 0x2601,
      NEAREST: 0x2600,
      REPEAT: 0x2901,
      TEXTURE_2D: 0x0de1,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_MIN_FILTER: 0x2801,
      isContextLost: () => false,
      texParameteri: vi.fn(),
    };
    const glTextureUnits = { bind: vi.fn(), units: [] };
    const renderer = { config: { antialias: false }, gl, glTextureUnits };
    const glTexture = {
      _processTexture: vi.fn(),
      height: 24,
      magFilter: gl.LINEAR,
      minFilter: gl.LINEAR,
      renderer,
      webGLTexture: {},
      width: 24,
    };
    const page = source({ glTexture, renderer, scaleMode: FilterMode.LINEAR });
    const context = { textures: manager({ art: [page] }) };
    const filters = new Map([["art", "linear"]] as const);
    setTextureFilters(context, filters);
    expect(page.setFilter).not.toHaveBeenCalled();
    prototype.resize.call(glTexture as unknown as typeof prototype, 30, 30);
    expect(glTexture.minFilter).toBe(gl.NEAREST);
    expect(glTexture.magFilter).toBe(gl.LINEAR);
    setTextureFilters(context, filters);
    expect(glTexture.minFilter).toBe(gl.LINEAR);
    expect(gl.texParameteri).toHaveBeenCalledWith(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    expect(page.setFilter).not.toHaveBeenCalled();
  });

  it("validates missing keys and conflicts before applying a batch", () => {
    const page = source({ renderer: {}, scaleMode: FilterMode.NEAREST });
    const dirty = source();
    const context = { textures: manager({ first: [dirty], hero: [page], tree: [page] }) };
    const filters = new Map<string, "linear" | "nearest">([
      ["first", "nearest"],
      ["hero", "nearest"],
    ]);
    expect(() => setTextureFilters(context, new Map([...filters, ["absent", "nearest"]]))).toThrow(
      "No texture absent to filter",
    );
    expect(() => setTextureFilters(context, new Map([...filters, ["tree", "linear"]]))).toThrow(
      "Textures hero and tree share a source with different filters",
    );
    expect(dirty.setFilter).not.toHaveBeenCalled();
    expect(page.setFilter).not.toHaveBeenCalled();
  });

  it("sets a live WebGL texture's parameters in place, restoring unit 0", () => {
    const UnitsWrapper = load(
      join(phaser, "src/renderer/webgl/wrappers/WebGLTextureUnitsWrapper.js"),
    ) as typeof Renderer.WebGL.Wrappers.WebGLTextureUnitsWrapper;
    const bound: unknown[] = [];
    const gl = {
      LINEAR: 0x2601,
      NEAREST: 0x2600,
      RGBA: 0x1908,
      TEXTURE_2D: 0x0de1,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_MIN_FILTER: 0x2801,
      UNSIGNED_BYTE: 0x1401,
      bindTexture: (_: number, texture: unknown) => bound.push(texture),
      createTexture: () => ({}),
      isContextLost: () => false,
      texImage2D: vi.fn(),
      texParameteri: vi.fn(),
    };
    const previous = { webGLTexture: "previous" };
    // Use Phaser's constructor to initialize its unit binding state.
    const units = new UnitsWrapper({
      gl,
      glWrapper: { updateBindingsActiveTexture: vi.fn() },
      maxTextures: 1,
    } as unknown as Renderer.WebGL.WebGLRenderer);
    units.bind(previous as unknown as Renderer.WebGL.Wrappers.WebGLTextureWrapper, 0);
    bound.length = 0;
    gl.texImage2D.mockClear();
    const renderer = { gl, glTextureUnits: units };
    const image = { height: 24, width: 24 };
    const glTexture = {
      magFilter: gl.NEAREST,
      minFilter: gl.NEAREST,
      pixels: image,
      webGLTexture: "svg",
    };
    const svg = source({ glTexture, renderer, scaleMode: FilterMode.NEAREST });
    const shared = source({
      glTexture: { ...glTexture, pixels: glTexture, webGLTexture: "shared" },
      renderer,
      scaleMode: FilterMode.NEAREST,
    });
    const canvas = source({ renderer: {}, scaleMode: FilterMode.NEAREST });
    setTextureFilters(
      { textures: manager({ art: [svg, shared, canvas] }) },
      new Map([["art", "linear"]]),
    );
    expect(svg.setFilter).not.toHaveBeenCalled();
    expect(gl.texImage2D).not.toHaveBeenCalled();
    expect(gl.texParameteri.mock.calls).toEqual([
      [gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    ]);
    expect(bound).toEqual(["svg", "previous"]);
    expect(units.units[0]).toBe(previous);
    expect(svg).toMatchObject({
      glTexture: { magFilter: gl.LINEAR, minFilter: gl.LINEAR, pixels: image },
      scaleMode: FilterMode.LINEAR,
    });
    expect(shared.setFilter).toHaveBeenCalledExactlyOnceWith(FilterMode.LINEAR);
    expect(canvas.setFilter).toHaveBeenCalledExactlyOnceWith(FilterMode.LINEAR);
  });
});

describe("filterWithoutUpload", () => {
  function fixture(lost = false) {
    const gl = {
      LINEAR: 0x2601,
      NEAREST: 0x2600,
      TEXTURE_2D: 0x0de1,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_MIN_FILTER: 0x2801,
      isContextLost: () => lost,
      texParameteri: vi.fn(),
    };
    const previous = {};
    const units: unknown[] = [previous];
    const upload = vi.fn();
    const renderer = {
      gl,
      glTextureUnits: {
        bind: (texture: unknown, unit: number) => {
          units[unit] = texture;
        },
        units,
      },
      setTextureFilter: upload,
    };
    const live = { magFilter: gl.LINEAR, minFilter: gl.LINEAR, pixels: null, webGLTexture: {} };
    filterWithoutUpload(renderer as unknown as Renderer.WebGL.WebGLRenderer);
    const filter = renderer.setTextureFilter as (texture: object | null, mode: number) => unknown;
    return { filter, gl, live, previous, renderer, units, upload };
  }

  it("sets a live texture's filter without Phaser's upload, leaving unit 0 as it was", () => {
    const { filter, gl, live, previous, renderer, units, upload } = fixture();
    expect(filter(live, FilterMode.NEAREST)).toBe(renderer);
    expect(live).toMatchObject({ magFilter: gl.NEAREST, minFilter: gl.NEAREST });
    expect(gl.texParameteri.mock.calls).toEqual([
      [gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST],
      [gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST],
    ]);
    expect(units[0]).toBe(previous);
    filter(live, FilterMode.LINEAR);
    expect(live).toMatchObject({ magFilter: gl.LINEAR, minFilter: gl.LINEAR });
    expect(upload).not.toHaveBeenCalled();
  });

  it("leaves a lost context, a missing texture and one sharing another's to Phaser", () => {
    const lost = fixture(true);
    lost.filter(lost.live, FilterMode.NEAREST);
    expect(lost.upload.mock.calls).toEqual([[lost.live, FilterMode.NEAREST]]);
    const { filter, gl, live, upload } = fixture();
    const deleted = { ...live, webGLTexture: null };
    const shared = { ...live, pixels: live };
    filter(deleted, FilterMode.NEAREST);
    filter(shared, FilterMode.NEAREST);
    expect(upload.mock.calls).toEqual([
      [deleted, FilterMode.NEAREST],
      [shared, FilterMode.NEAREST],
    ]);
    expect(gl.texParameteri).not.toHaveBeenCalled();
  });

  it("patches a renderer once and leaves a Canvas renderer alone", () => {
    const { renderer } = fixture();
    const set = renderer.setTextureFilter;
    filterWithoutUpload(renderer as unknown as Renderer.WebGL.WebGLRenderer);
    expect(renderer.setTextureFilter).toBe(set);
    const canvas = {} as Renderer.Canvas.CanvasRenderer;
    filterWithoutUpload(canvas);
    expect(canvas).toEqual({});
  });
});
