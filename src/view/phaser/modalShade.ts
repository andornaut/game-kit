import { Core, type Game, type GameObjects, type Scene, Scenes } from "phaser";

import type { Rect } from "../../rect.ts";
import { MODAL_RASTER_DIM, uncoveredParts } from "../index.ts";

// The raster modal dim for a live Phaser world: a black MODAL_RASTER_DIM layer over a rect of a
// scene while a modal covers it, so the world stays painted, visibly dimmed, under the modal.
// Input stays the game's to block. Several shades across a game's scenes darken each pixel once:
// before each render, a shade in a scene nearer the front of the scene list owns the overlap, and
// a shade behind it fills only what it leaves, among shades that are active, visible and in a
// visible scene.

interface ShadeRequest {
  readonly graphic: GameObjects.Graphics;
  readonly rect: Rect;
  readonly scene: Scene;
}

const shades = new WeakMap<Game, Set<ShadeRequest>>();

// Fills every shown shade of game, each only where no shade in a later scene covers it.
function refill(game: Game, requests: ReadonlySet<ShadeRequest>): void {
  const order = game.scene.scenes;
  const shown = [...requests]
    .filter((entry) => entry.graphic.active && entry.graphic.visible && entry.scene.sys.isVisible())
    .sort((left, right) => order.indexOf(left.scene) - order.indexOf(right.scene));
  requests.forEach((entry) => entry.graphic.clear());
  const parts = uncoveredParts(shown.map((entry) => entry.rect));
  shown.forEach((entry, index) => {
    entry.graphic.fillStyle(MODAL_RASTER_DIM.colour, MODAL_RASTER_DIM.alpha);
    parts[index]!.forEach((part) =>
      entry.graphic.fillRect(part.x, part.y, part.width, part.height),
    );
  });
}

// Refills listen once per game, from its first shade until its last is gone.
const refills = new WeakMap<Game, () => void>();

// Adds a shade over rect, in scene's world, as a Graphics object the caller places in its display
// list (depth, scroll factor, camera). The game's shades refill before each render, and a shade
// removes itself when it is destroyed or scene shuts down, after which the shades behind it fill
// its rect again.
export function addModalShade(scene: Scene, rect: Rect): GameObjects.Graphics {
  const { game } = scene;
  let requests = shades.get(game);
  if (requests === undefined) {
    requests = new Set();
    shades.set(game, requests);
  }
  const all = requests;
  let refresh = refills.get(game);
  if (refresh === undefined) {
    refresh = () => refill(game, all);
    refills.set(game, refresh);
    game.events.on(Core.Events.PRE_RENDER, refresh);
  }
  const graphic = scene.add.graphics();
  const request = { graphic, rect, scene };
  all.add(request);
  const release = () => {
    all.delete(request);
    scene.events.off(Scenes.Events.SHUTDOWN, release);
    graphic.off("destroy", release);
    graphic.clear();
    refill(game, all);
    if (all.size === 0) {
      game.events.off(Core.Events.PRE_RENDER, refills.get(game));
      refills.delete(game);
      shades.delete(game);
    }
  };
  scene.events.once(Scenes.Events.SHUTDOWN, release);
  graphic.once("destroy", release);
  refill(game, all);
  return graphic;
}

// Calls then once, before the game's next frame renders, unless scene shuts down first: such as
// revealing a modal once its shade is in the frame.
export function onceBeforeRender(scene: Scene, then: () => void): void {
  const { events } = scene.game;
  const run = () => {
    scene.events.off(Scenes.Events.SHUTDOWN, forget);
    then();
  };
  const forget = () => events.off(Core.Events.PRE_RENDER, run);
  events.once(Core.Events.PRE_RENDER, run);
  scene.events.once(Scenes.Events.SHUTDOWN, forget);
}
