import type { Cameras, Game, Scene } from "phaser";

import type { Point, Rect } from "../../rect.ts";
import type { CameraFitScale, RenderFit } from "../index.ts";

export { readCameraFit } from "../index.ts";

type FittedCamera = Pick<
  Cameras.Scene2D.Camera,
  "setOrigin" | "setScroll" | "setViewport" | "setZoom"
>;

interface CameraViewportContext {
  readonly scene: {
    readonly events: Pick<Scene["events"], "off" | "once">;
    readonly scale: CameraFitScale & Pick<Scene["scale"], "off" | "on">;
  };
  readonly camera: FittedCamera;
  readonly fit: (scale: CameraFitScale) => RenderFit;
}

interface CameraPlacement {
  readonly viewport: Readonly<Rect>;
  readonly zoom?: number;
  readonly scroll?: Point;
}

// Applies a placement the caller computed in full before any setter runs: viewport, top-left
// origin, zoom (fit.zoom by default) and optional scroll, in that order.
function applyPlacement(
  at: RenderFit,
  { scroll, viewport, zoom = at.zoom }: CameraPlacement,
  camera: FittedCamera,
): void {
  camera.setViewport(viewport.x, viewport.y, viewport.width, viewport.height);
  camera.setOrigin(0, 0);
  camera.setZoom(zoom);
  if (scroll !== undefined) {
    camera.setScroll(scroll.x, scroll.y);
  }
}

// Fits the camera now and on resize, using the scale manager's current sizes.
// The caller chooses the viewport in device pixels, final zoom, and logical scroll.
// Take a pure placement snapshot before applying any of the camera setters.
export function bindCameraViewport(
  { camera, fit, scene }: CameraViewportContext,
  place: (fit: RenderFit) => CameraPlacement,
): { refresh(): void; dispose(): void } {
  const { events, scale } = scene;
  let disposed = false;
  const refresh = () => {
    if (disposed) {
      return;
    }
    const at = fit(scale);
    applyPlacement(at, place(at), camera);
  };
  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    scale.off("resize", refresh);
    events.off("shutdown", dispose);
  };
  refresh();
  scale.on("resize", refresh);
  events.once("shutdown", dispose);
  return { dispose, refresh };
}

interface FollowedScene {
  readonly cameras: { readonly cameras: readonly FittedCamera[] };
  readonly events: Pick<Scene["events"], "off" | "on">;
}

interface GameCamerasContext {
  readonly game: {
    readonly events: Pick<Game["events"], "off" | "once">;
    readonly scale: CameraFitScale & Pick<Game["scale"], "off" | "on">;
    readonly scene: { readonly isBooted: boolean; readonly scenes: readonly FollowedScene[] };
  };
  readonly fit: (scale: CameraFitScale) => RenderFit;
}

// Each followed game's camera fit, by its scale manager, which every scene shares.
const followers = new WeakMap<object, (camera: FittedCamera) => void>();
// The logical view setCameraView gave each camera.
const views = new WeakMap<object, Readonly<Rect>>();

// One owner for every camera in the game: fits each camera of each scene in game.scene.scenes
// now (once the game has booted) and again on every resize and on each scene's create, so a
// camera added after create, such as a strip view, is refitted at the next resize. place(fit,
// view) returns the camera's placement, as bindCameraViewport's does; view is the logical rect
// setCameraView gave the camera, undefined for one it never named. The game's destroy and
// dispose() release it. One follower per scale manager: a second throws until the first is
// disposed.
export function followGameCameras(
  { fit, game }: GameCamerasContext,
  place: (fit: RenderFit, view: Readonly<Rect> | undefined) => CameraPlacement,
): { refresh(): void; dispose(): void } {
  const { events, scale } = game;
  if (followers.has(scale)) {
    throw new Error("The game's cameras are already followed");
  }
  const fitCamera = (camera: FittedCamera) => {
    const at = fit(scale);
    applyPlacement(at, place(at, views.get(camera)), camera);
  };
  const created = new Map<FollowedScene, () => void>();
  let disposed = false;
  const refresh = () => {
    if (disposed) {
      return;
    }
    for (const scene of game.scene.scenes) {
      let fitScene = created.get(scene);
      if (fitScene === undefined) {
        const fitThis = () => {
          for (const camera of scene.cameras.cameras) {
            fitCamera(camera);
          }
        };
        created.set(scene, fitThis);
        scene.events.on("create", fitThis);
        fitScene = fitThis;
      }
      fitScene();
    }
  };
  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    followers.delete(scale);
    events.off("destroy", dispose);
    events.off("ready", refresh);
    scale.off("resize", refresh);
    for (const [scene, fitScene] of created) {
      scene.events.off("create", fitScene);
    }
    created.clear();
  };
  followers.set(scale, fitCamera);
  events.once("ready", refresh);
  if (game.scene.isBooted) {
    refresh();
  }
  scale.on("resize", refresh);
  events.once("destroy", dispose);
  return { dispose, refresh };
}

// Whether followGameCameras fits the cameras of the game this scale manager belongs to, so
// cameras and pointers are in its fitted device pixels.
export function gameCamerasFollowed(scale: object): boolean {
  return followers.has(scale);
}

// Fits camera at once through the scene's game follower, for a scene that needs the fit
// during create, before Phaser emits create. Does nothing where no follower runs.
export function fitFollowedCamera(scene: { readonly scale: object }, camera: FittedCamera): void {
  followers.get(scene.scale)?.(camera);
}

// Names the logical rect camera shows, such as a strip of the screen, and fits it at once.
// Without a follower the view applies as the camera's viewport unchanged.
export function setCameraView(
  scene: { readonly scale: object },
  view: Readonly<Rect>,
  camera: FittedCamera,
): void {
  views.set(camera, view);
  const fitCamera = followers.get(scene.scale);
  if (fitCamera === undefined) {
    camera.setViewport(view.x, view.y, view.width, view.height);
  } else {
    fitCamera(camera);
  }
}
