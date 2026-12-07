import type { Cameras } from "phaser";
import { describe, expect, it, vi } from "vitest";

import { sceneStub } from "../../testing/phaser/sceneStub.ts";
import { type RenderFit, renderFit } from "../renderScale.ts";
import { bindCameraViewport, readCameraFit } from "./cameraFit.ts";

const BASE = { height: 400, width: 640 };
const fit = (scale: Parameters<typeof readCameraFit>[1]) => readCameraFit(BASE, scale);
const placeOnBacking = ({ backing }: RenderFit) => ({ viewport: { ...backing, x: 0, y: 0 } });

function setup() {
  const scene = sceneStub(vi.fn, { scale: { gameSize: { height: 700, width: 1_000 }, zoom: 0.5 } });
  type Camera = Cameras.Scene2D.Camera;
  const camera = {
    setOrigin: vi.fn<Camera["setOrigin"]>(),
    setScroll: vi.fn<Camera["setScroll"]>(),
    setViewport: vi.fn<Camera["setViewport"]>(),
    setZoom: vi.fn<Camera["setZoom"]>(),
  };
  return { camera, fit, scene };
}

describe("readCameraFit", () => {
  it("converts backing pixels through scale zoom, keeping fractional zoom and device units", () => {
    const at = readCameraFit(BASE, { gameSize: { height: 700, width: 1_000 }, zoom: 0.5 });
    expect(at).toEqual(renderFit(BASE, 2, { height: 350, width: 500 }));
    expect(at).toMatchObject({
      backing: { height: 700, width: 1_000 },
      view: { height: 625, width: 1_000 },
      zoom: 1.5625,
    });
  });
});

describe("bindCameraViewport", () => {
  it("sets viewport, origin and default zoom synchronously without touching scroll", () => {
    const context = setup();
    bindCameraViewport(context, placeOnBacking);
    const { setOrigin, setScroll, setViewport, setZoom } = context.camera;
    expect(setViewport).toHaveBeenCalledExactlyOnceWith(0, 0, 1_000, 700);
    expect(setOrigin).toHaveBeenCalledExactlyOnceWith(0, 0);
    expect(setZoom).toHaveBeenCalledExactlyOnceWith(1.5625);
    expect(setScroll).not.toHaveBeenCalled();
    expect(setViewport.mock.invocationCallOrder[0]).toBeLessThan(
      setOrigin.mock.invocationCallOrder[0]!,
    );
    expect(setOrigin.mock.invocationCallOrder[0]).toBeLessThan(
      setZoom.mock.invocationCallOrder[0]!,
    );
  });

  it("reads the live scale on resize and applies caller zoom and scroll on refresh", () => {
    const context = setup();
    let zoom = 0.875;
    const { refresh } = bindCameraViewport(context, ({ view }) => ({
      scroll: { x: 12.5, y: -7.25 },
      viewport: { ...view, x: 2, y: 5 },
      zoom,
    }));
    const { camera, scene } = context;
    expect(camera.setViewport).toHaveBeenCalledExactlyOnceWith(2, 5, 1_000, 625);
    expect(camera.setZoom).toHaveBeenCalledExactlyOnceWith(0.875);
    expect(camera.setScroll).toHaveBeenCalledExactlyOnceWith(12.5, -7.25);
    expect(camera.setZoom.mock.invocationCallOrder[0]).toBeLessThan(
      camera.setScroll.mock.invocationCallOrder[0]!,
    );

    scene.scale.gameSize.width = 800;
    scene.scale.gameSize.height = 720;
    scene.scale.zoom = 0.625;
    scene.scale.emit("resize", { height: 1, width: 1 }, { height: 2, width: 2 });
    expect(camera.setViewport).toHaveBeenLastCalledWith(2, 5, 800, 500);

    zoom = 1.125;
    refresh();
    expect(camera.setZoom).toHaveBeenLastCalledWith(1.125);
    expect(camera.setScroll).toHaveBeenCalledTimes(3);
  });

  it.each(["dispose", "shutdown"] as const)("releases only its own listeners on %s", (end) => {
    const context = setup();
    const { camera, scene } = context;
    const otherResize = vi.fn();
    scene.scale.on("resize", otherResize);
    const binding = bindCameraViewport(context, placeOnBacking);
    if (end === "shutdown") {
      scene.events.emit("shutdown");
    } else {
      binding.dispose();
    }
    binding.dispose();
    binding.refresh();
    scene.scale.emit("resize");
    expect(camera.setViewport).toHaveBeenCalledTimes(1);
    expect(otherResize).toHaveBeenCalledTimes(1);
    expect(scene.scale.listenerCount("resize")).toBe(1);
    expect(scene.events.listenerCount("shutdown")).toBe(0);
  });
});
