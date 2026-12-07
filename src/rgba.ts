type RgbRemapper = (colour: number) => number;
type RgbRemapOptions = {
  readonly remap: RgbRemapper;
  readonly preserveTransparentRgb?: boolean;
};

// Remaps RGBA colours (0xRRGGBB) in place and leaves alpha alone. The default remaps hidden RGB.
// With preserveTransparentRgb, alpha-zero pixels bypass the mapper and its cache.
// Each distinct remapped colour is mapped once, and a run reuses the last result without a lookup.
export function remapRgb(mapping: RgbRemapOptions, pixels: Uint8ClampedArray): void;
// Keep the original callable argument visible to Parameters and typed mocks.
export function remapRgb(mapping: RgbRemapper, pixels: Uint8ClampedArray): void;
export function remapRgb(mapping: RgbRemapper | RgbRemapOptions, pixels: Uint8ClampedArray): void {
  const isMapper = typeof mapping === "function";
  const remap = isMapper ? mapping : mapping.remap;
  const preserveTransparentRgb = !isMapper && mapping.preserveTransparentRgb === true;
  const cache = new Map<number, number>();
  let last = -1;
  let mapped = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (preserveTransparentRgb && pixels[i + 3] === 0) {
      continue;
    }
    const colour = ((pixels[i] ?? 0) << 16) | ((pixels[i + 1] ?? 0) << 8) | (pixels[i + 2] ?? 0);
    if (colour !== last) {
      const cached = cache.get(colour);
      mapped = cached ?? remap(colour);
      if (cached === undefined) {
        cache.set(colour, mapped);
      }
      last = colour;
    }
    pixels[i] = (mapped >> 16) & 0xff;
    pixels[i + 1] = (mapped >> 8) & 0xff;
    pixels[i + 2] = mapped & 0xff;
  }
}

function distance(a: number, b: number): number {
  const red = ((a >> 16) & 0xff) - ((b >> 16) & 0xff);
  const green = ((a >> 8) & 0xff) - ((b >> 8) & 0xff);
  const blue = (a & 0xff) - (b & 0xff);
  return red * red + green * green + blue * blue;
}

// Moves a colour (0xRRGGBB) steps down its ramp: snapped first to the nearest colour oneStep
// maps, so a colour off the palette (a blended pixel) still lands on a ramp, then through oneStep
// steps times, stopping at a ramp's end. Never blends with black. oneStep maps each palette colour
// to the next one down its ramp.
export function rampDown(
  oneStep: ReadonlyMap<number, number>,
  steps: number,
): (colour: number) => number {
  const palette = [...oneStep.keys()];
  return (colour) => {
    let result = palette.reduce(
      (best, candidate) =>
        distance(candidate, colour) < distance(best, colour) ? candidate : best,
      palette[0] ?? colour,
    );
    for (let step = 0; step < steps; step += 1) {
      result = oneStep.get(result) ?? result;
    }
    return result;
  };
}
