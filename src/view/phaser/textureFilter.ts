import type { Textures } from "phaser";

type TextureFilters = ReadonlyMap<string, "linear" | "nearest">;

interface TextureFilterContext {
  readonly textures: Textures.TextureManager;
  readonly skipUnchanged: boolean;
}

// Phaser's Textures.FilterMode values, checked against the installed Phaser in the tests.
const FILTER_MODES = { linear: 0, nearest: 1 } as const satisfies Record<
  "linear" | "nearest",
  Textures.FilterMode
>;

function filterIsApplied(mode: Textures.FilterMode, source: Textures.TextureSource): boolean {
  const { glTexture, renderer } = source;
  if (source.scaleMode !== mode || !renderer) {
    return false;
  }
  if (!("gl" in renderer)) {
    return true;
  }
  // A WebGL resize can reset the wrapper's minification filter without changing scaleMode.
  const { gl } = renderer;
  if (!gl || !glTexture?.webGLTexture || gl.isContextLost()) {
    return false;
  }
  const filter = mode === FILTER_MODES.linear ? gl.LINEAR : gl.NEAREST;
  return glTexture.minFilter === filter && glTexture.magFilter === filter;
}

// Sets each key's texture filter on every source the key draws from. Throws, before changing any
// filter, on a key with no texture or on keys that share a source (an atlas page) with different
// modes, since the filter belongs to the source. The opt-in skips only verified matches.
export function setTextureFilters(context: TextureFilterContext, filters: TextureFilters): void;
export function setTextureFilters(textures: Textures.TextureManager, filters: TextureFilters): void;
export function setTextureFilters(
  context: Textures.TextureManager | TextureFilterContext,
  filters: TextureFilters,
): void {
  const { skipUnchanged, textures } =
    "exists" in context ? { skipUnchanged: false, textures: context } : context;
  const modes = new Map<Textures.TextureSource, { key: string; mode: "linear" | "nearest" }>();
  for (const [key, mode] of filters) {
    if (!textures.exists(key)) {
      throw new Error(`No texture ${key} to filter`);
    }
    for (const source of textures.get(key).source) {
      const set = modes.get(source);
      if (set && set.mode !== mode) {
        throw new Error(`Textures ${set.key} and ${key} share a source with different filters`);
      }
      modes.set(source, { key, mode });
    }
  }
  for (const [source, { mode }] of modes) {
    const filter = mode === "linear" ? FILTER_MODES.linear : FILTER_MODES.nearest;
    if (!skipUnchanged || !filterIsApplied(filter, source)) {
      source.setFilter(filter);
    }
  }
}
