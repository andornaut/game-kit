import type { Renderer, Textures } from "phaser";

type TextureFilters = ReadonlyMap<string, "linear" | "nearest">;

interface TextureFilterContext {
  readonly textures: Textures.TextureManager;
  // Has no effect: a live WebGL texture always takes its filter in place.
  readonly inPlace?: boolean;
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

// Sets the filter parameters of texture's own live WebGL texture as Phaser's setTextureFilter does,
// less the upload, and records them where Phaser reads them on a later upload or context
// restoration. False, changing nothing, for a lost context, no texture or one sharing another's.
function filterInPlace(
  renderer: Renderer.WebGL.WebGLRenderer,
  mode: Textures.FilterMode,
  texture: Renderer.WebGL.Wrappers.WebGLTextureWrapper | null | undefined,
): boolean {
  const { gl, glTextureUnits } = renderer;
  const pixels = texture?.pixels;
  if (
    !gl ||
    gl.isContextLost() ||
    !texture?.webGLTexture ||
    (typeof pixels === "object" && pixels !== null && "webGLTexture" in pixels)
  ) {
    return false;
  }
  const filter = mode === FILTER_MODES.linear ? gl.LINEAR : gl.NEAREST;
  const previous = glTextureUnits.units[0];
  glTextureUnits.bind(texture, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  texture.minFilter = filter;
  texture.magFilter = filter;
  if (previous) {
    glTextureUnits.bind(previous, 0);
  }
  return true;
}

const patched = new WeakSet<Renderer.WebGL.WebGLRenderer>();

// Makes renderer set a live texture's filter without uploading its pixels again, for every caller
// of Phaser's setTextureFilter. In a game with antialias false Phaser uploads each new texture,
// then calls it to set nearest. Call it once the renderer exists and before the first load. Does
// nothing on a Canvas renderer or a second call. Pixels changed since the last upload, such as a
// drawn canvas, still need their own upload (CanvasTexture.refresh, TextureSource.update).
export function filterWithoutUpload(
  renderer: Renderer.Canvas.CanvasRenderer | Renderer.WebGL.WebGLRenderer,
): void {
  if (!("gl" in renderer) || patched.has(renderer)) {
    return;
  }
  patched.add(renderer);
  const upload = renderer.setTextureFilter.bind(renderer);
  renderer.setTextureFilter = (texture, filter) =>
    filterInPlace(renderer, filter, texture) ? renderer : upload(texture, filter);
}

// Sets each key's texture filter on every source the key draws from. Throws, before changing any
// filter, on a key with no texture or on keys that share a source (an atlas page) with different
// modes, since the filter belongs to the source. A source whose filter is verified as applied is
// left alone, a live WebGL texture takes the filter in place, and any other source takes Phaser's
// setFilter, which uploads its pixels again.
export function setTextureFilters(context: TextureFilterContext, filters: TextureFilters): void;
export function setTextureFilters(textures: Textures.TextureManager, filters: TextureFilters): void;
export function setTextureFilters(
  context: Textures.TextureManager | TextureFilterContext,
  filters: TextureFilters,
): void {
  const textures = "exists" in context ? context : context.textures;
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
    if (filterIsApplied(filter, source)) {
      continue;
    }
    const { glTexture, renderer } = source;
    if (renderer && "gl" in renderer && filterInPlace(renderer, filter, glTexture)) {
      source.scaleMode = filter;
    } else {
      source.setFilter(filter);
    }
  }
}
