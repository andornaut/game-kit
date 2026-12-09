// Registers a texture's Phaser animations from its Aseprite sheet's tags.
import type { Animations } from "phaser";

import { animationKey, type AsepriteSheet, sheetTags, tagMs, tagRepeat } from "../index.ts";

export interface SheetAnimationOptions {
  // The texture whose frames the sheet names. Each animation's key is
  // animationKey(textureKey, tag).
  readonly textureKey: string;
  // The tags that play once and hold their last frame. The others loop (tagRepeat).
  readonly once: readonly string[];
  // Registers only the tags this accepts. Default: every tag.
  readonly include?: (tag: string) => boolean;
  // "total" also sets each animation's Phaser duration to its tag's total ms (tagMs), from which
  // Phaser derives the frame rate. Each frame shows for its own duration either way.
  readonly duration?: "total";
}

// Creates one animation per tag in play order, each frame keeping its Aseprite duration. Throws,
// before creating any animation, on a tag that names a frame the sheet lacks. A key already in
// anims keeps its animation, as Phaser's create does.
export function createSheetAnimations(
  anims: Pick<Animations.AnimationManager, "create">,
  options: SheetAnimationOptions,
  sheet: AsepriteSheet,
): void {
  const { include, once, textureKey } = options;
  const tags = sheetTags(sheet);
  for (const [tag, frames] of tags) {
    if (include !== undefined && !include(tag)) {
      continue;
    }
    const config = {
      frames: frames.map(({ duration, frame }) => ({ duration, frame, key: textureKey })),
      key: animationKey(textureKey, tag),
      repeat: tagRepeat(once, tag),
    };
    anims.create(options.duration === "total" ? { ...config, duration: tagMs(tags, tag) } : config);
  }
}
