import type { Scene } from "phaser";
import { describe, expect, it, vi } from "vitest";

import { MODAL_RASTER_DIM } from "../modalDim.ts";
import { addModalShade, onceBeforeRender } from "./modalShade.ts";

vi.mock("phaser", () => ({
  Core: { Events: { PRE_RENDER: "prerender" } },
  Scenes: { Events: { SHUTDOWN: "shutdown" } },
}));

type Handler = () => void;

// A minimal event emitter: on, once, off (either kind) and emit.
function events() {
  const handlers = new Map<string, Map<Handler, boolean>>();
  const add = (name: string, handler: Handler, once: boolean) => {
    handlers.set(name, (handlers.get(name) ?? new Map<Handler, boolean>()).set(handler, once));
  };
  return {
    emit(name: string) {
      for (const [handler, once] of [...(handlers.get(name) ?? [])]) {
        if (once) {
          handlers.get(name)!.delete(handler);
        }
        handler();
      }
    },
    off(name: string, handler: Handler) {
      handlers.get(name)?.delete(handler);
    },
    on: (name: string, handler: Handler) => add(name, handler, false),
    once: (name: string, handler: Handler) => add(name, handler, true),
  };
}

function graphics() {
  const own = events();
  return {
    ...own,
    active: true,
    clear: vi.fn(),
    destroy: () => own.emit("destroy"),
    fillRect: vi.fn(),
    fillStyle: vi.fn(),
    visible: true,
  };
}

function game() {
  const scenes: Scene[] = [];
  const view = { events: events(), scene: { scenes } };
  const scene = () => {
    const made = {
      add: { graphics: vi.fn(() => graphics()) },
      events: events(),
      game: view,
      sys: { isVisible: vi.fn(() => true) },
    };
    scenes.push(made as unknown as Scene);
    return made;
  };
  return { scene, view };
}

const rects = (graphic: ReturnType<typeof graphics>) =>
  graphic.fillRect.mock.calls.map(([x, y, width, height]) => ({ height, width, x, y }));

describe("addModalShade", () => {
  it("shades its rect black at the raster dim, and the front scene owns an overlap", () => {
    const { scene, view } = game();
    const world = scene();
    const pause = scene();
    const back = addModalShade(world as unknown as Scene, { height: 100, width: 100, x: 0, y: 0 });
    const front = addModalShade(pause as unknown as Scene, { height: 40, width: 40, x: 60, y: 0 });
    const backGraphic = back as unknown as ReturnType<typeof graphics>;
    const frontGraphic = front as unknown as ReturnType<typeof graphics>;
    backGraphic.fillRect.mockClear();
    frontGraphic.fillRect.mockClear();
    view.events.emit("prerender");
    expect(frontGraphic.fillStyle).toHaveBeenLastCalledWith(0x000000, MODAL_RASTER_DIM.alpha);
    expect(rects(frontGraphic)).toEqual([{ height: 40, width: 40, x: 60, y: 0 }]);
    expect(rects(backGraphic)).toEqual([
      { height: 60, width: 100, x: 0, y: 40 },
      { height: 40, width: 60, x: 0, y: 0 },
    ]);
    // A destroyed front shade gives its rect back to the shade behind it.
    backGraphic.fillRect.mockClear();
    frontGraphic.destroy();
    expect(rects(backGraphic)).toEqual([{ height: 100, width: 100, x: 0, y: 0 }]);
    // A hidden scene's shade takes no part.
    backGraphic.fillRect.mockClear();
    world.sys.isVisible.mockReturnValue(false);
    view.events.emit("prerender");
    expect(rects(backGraphic)).toEqual([]);
  });

  it("stops refilling when its scene shuts down", () => {
    const { scene, view } = game();
    const world = scene();
    const shade = addModalShade(world as unknown as Scene, { height: 10, width: 10, x: 0, y: 0 });
    const graphic = shade as unknown as ReturnType<typeof graphics>;
    world.events.emit("shutdown");
    graphic.fillRect.mockClear();
    view.events.emit("prerender");
    expect(graphic.fillRect).not.toHaveBeenCalled();
  });
});

describe("onceBeforeRender", () => {
  it("calls once before the next render, and not after shutdown", () => {
    const { scene, view } = game();
    const world = scene();
    const then = vi.fn();
    onceBeforeRender(world as unknown as Scene, then);
    view.events.emit("prerender");
    view.events.emit("prerender");
    expect(then).toHaveBeenCalledOnce();
    const later = vi.fn();
    onceBeforeRender(world as unknown as Scene, later);
    world.events.emit("shutdown");
    view.events.emit("prerender");
    expect(later).not.toHaveBeenCalled();
  });

  it("forgets the scene's shutdown once it has called", () => {
    const { scene, view } = game();
    const world = scene();
    const then = vi.fn();
    onceBeforeRender(world as unknown as Scene, then);
    view.events.emit("prerender");
    // A later listener of the same function is not this call's to remove.
    view.events.on("prerender", then);
    world.events.emit("shutdown");
    view.events.emit("prerender");
    expect(then).toHaveBeenCalledTimes(2);
  });
});
