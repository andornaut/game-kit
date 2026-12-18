import type { Cameras } from "phaser";
import { describe, expect, it, vi } from "vitest";

import type { Rect } from "../../rect.ts";
import { sceneStub } from "../../testing/phaser/sceneStub.ts";
import { readCameraFit, type RenderFit, renderFit, topCentredViewport } from "../renderScale.ts";
import {
  bindCameraViewport,
  fitFollowedCamera,
  followGameCameras,
  gameCamerasFollowed,
  setCameraView,
} from "./cameraFit.ts";

const BASE = { height: 400, width: 640 };
const fit = (scale: Parameters<typeof readCameraFit>[1]) => readCameraFit(BASE, scale);
const placeOnBacking = ({ backing }: RenderFit) => ({ viewport: { ...backing, x: 0, y: 0 } });

type Camera = Cameras.Scene2D.Camera;

function fakeCamera() {
  return {
    setOrigin: vi.fn<Camera["setOrigin"]>(),
    setScroll: vi.fn<Camera["setScroll"]>(),
    setViewport: vi.fn<Camera["setViewport"]>(),
    setZoom: vi.fn<Camera["setZoom"]>(),
  };
}

function setup() {
  const scene = sceneStub(vi.fn, { scale: { gameSize: { height: 700, width: 1_000 }, zoom: 0.5 } });
  return { camera: fakeCamera(), fit, scene };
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

// A logical view inside the top-centred viewport, the whole base where none was named.
const placeView = (at: RenderFit, view: Readonly<Rect> | undefined) => {
  const { height, width, x, y } = view ?? { ...BASE, x: 0, y: 0 };
  const viewport = topCentredViewport(at);
  return {
    viewport: {
      height: height * at.zoom,
      width: width * at.zoom,
      x: viewport.x + x * at.zoom,
      y: viewport.y + y * at.zoom,
    },
  };
};

function gameSetup(booting = false) {
  const first = sceneStub(vi.fn, {
    cameras: { cameras: [fakeCamera(), fakeCamera()] },
    scale: { gameSize: { height: 700, width: 1_000 }, zoom: 0.5 },
  });
  const second = sceneStub(vi.fn, { cameras: { cameras: [fakeCamera()] }, scale: first.scale });
  const scenes: (typeof first | typeof second)[] = [first, second];
  const game = {
    events: first.game.events,
    scale: first.scale,
    scene: { isBooted: !booting, scenes },
  };
  return { context: { fit, game }, first, game, second };
}

const viewports = (scene: { cameras: { cameras: readonly ReturnType<typeof fakeCamera>[] } }) =>
  scene.cameras.cameras.map((camera) => camera.setViewport.mock.lastCall);

describe("followGameCameras", () => {
  it("fits every camera of every scene at once on a booted game, and each resize", () => {
    const { context, first, second } = gameSetup();
    const follower = followGameCameras(context, placeView);
    // 640 x 400 at zoom 1.5625 is 1000 x 625, top-centred in the 1000 x 700 backing.
    expect(viewports(first)).toEqual([
      [0, 0, 1_000, 625],
      [0, 0, 1_000, 625],
    ]);
    expect(viewports(second)).toEqual([[0, 0, 1_000, 625]]);
    const [camera] = second.cameras.cameras;
    expect(camera?.setOrigin).toHaveBeenCalledExactlyOnceWith(0, 0);
    expect(camera?.setZoom).toHaveBeenCalledExactlyOnceWith(1.5625);
    expect(camera?.setScroll).not.toHaveBeenCalled();

    const late = fakeCamera();
    second.cameras.cameras.push(late);
    first.scale.gameSize.width = 1_200;
    first.scale.emit("resize");
    // 600 x 350 CSS px fits at 0.875, zoom 1.75: a 1120 x 700 view, 40 px from the left.
    expect(late.setViewport).toHaveBeenCalledExactlyOnceWith(40, 0, 1_120, 700);
    expect(viewports(first)).toEqual([
      [40, 0, 1_120, 700],
      [40, 0, 1_120, 700],
    ]);
    follower.dispose();
  });

  it("waits for ready on a game that has not booted", () => {
    const { context, first, game } = gameSetup(true);
    const follower = followGameCameras(context, placeView);
    expect(first.cameras.cameras[0]?.setViewport).not.toHaveBeenCalled();
    game.events.emit("ready");
    expect(first.cameras.cameras[0]?.setViewport).toHaveBeenCalledOnce();
    expect(game.events.listenerCount("ready")).toBe(0);
    follower.dispose();
  });

  it("refits a scene's cameras on its create and binds scenes added later at the next resize", () => {
    const { context, first, game, second } = gameSetup();
    const follower = followGameCameras(context, placeView);
    const replaced = fakeCamera();
    first.cameras.cameras.splice(0, 1, replaced);
    first.events.emit("create");
    expect(replaced.setViewport).toHaveBeenCalledOnce();
    expect(second.cameras.cameras[0]?.setViewport).toHaveBeenCalledOnce();

    const third = sceneStub(vi.fn, { cameras: { cameras: [fakeCamera()] }, scale: first.scale });
    game.scene.scenes.push(third);
    first.scale.emit("resize");
    expect(third.cameras.cameras[0]?.setViewport).toHaveBeenCalledOnce();
    third.events.emit("create");
    expect(third.cameras.cameras[0]?.setViewport).toHaveBeenCalledTimes(2);
    expect(third.events.listenerCount("create")).toBe(1);
    follower.dispose();
  });

  it("places named views and fits a camera synchronously only while followed", () => {
    const { context, first } = gameSetup();
    const strip = fakeCamera();
    const view = { height: 100, width: 200, x: 20, y: 60 };
    setCameraView(first, view, strip);
    expect(strip.setViewport).toHaveBeenCalledExactlyOnceWith(20, 60, 200, 100);
    fitFollowedCamera(first, strip);
    expect(strip.setViewport).toHaveBeenCalledOnce();
    expect(gameCamerasFollowed(first.scale)).toBe(false);

    const follower = followGameCameras(context, placeView);
    expect(gameCamerasFollowed(first.scale)).toBe(true);
    fitFollowedCamera(first, strip);
    expect(strip.setViewport).toHaveBeenLastCalledWith(31.25, 93.75, 312.5, 156.25);
    setCameraView(first, { ...view, y: 0 }, strip);
    expect(strip.setViewport).toHaveBeenLastCalledWith(31.25, 0, 312.5, 156.25);
    expect(strip.setZoom).toHaveBeenLastCalledWith(1.5625);
    follower.dispose();
  });

  it.each(["dispose", "destroy"] as const)("releases its listeners and the game on %s", (end) => {
    const { context, first, game, second } = gameSetup();
    const follower = followGameCameras(context, placeView);
    expect(() => followGameCameras(context, placeView)).toThrow("already followed");
    if (end === "destroy") {
      game.events.emit("destroy");
    } else {
      follower.dispose();
    }
    follower.dispose();
    follower.refresh();
    first.scale.emit("resize");
    first.events.emit("create");
    expect(first.cameras.cameras[0]?.setViewport).toHaveBeenCalledOnce();
    expect(gameCamerasFollowed(first.scale)).toBe(false);
    expect(first.scale.listenerCount("resize")).toBe(0);
    expect(game.events.listenerCount("destroy")).toBe(0);
    expect(game.events.listenerCount("ready")).toBe(0);
    expect(first.events.listenerCount("create")).toBe(0);
    expect(second.events.listenerCount("create")).toBe(0);
    followGameCameras(context, placeView).dispose();
  });
});
