import type { Cameras, Scene } from "phaser";

import type { Point, Rect } from "../../rect.ts";
import { type RenderFit, renderFit } from "../index.ts";

type CameraFitScale = {
  readonly gameSize: RenderFit["backing"];
  readonly zoom: number;
};

// Phaser's gameSize is the device-pixel backing and scale.zoom is CSS pixels per device pixel.
export function readCameraFit(base: RenderFit["backing"], scale: CameraFitScale): RenderFit {
  const { gameSize, zoom } = scale;
  return renderFit(base, 1 / zoom, {
    height: gameSize.height * zoom,
    width: gameSize.width * zoom,
  });
}

interface CameraViewportContext {
  readonly scene: {
    readonly events: Pick<Scene["events"], "off" | "once">;
    readonly scale: CameraFitScale & Pick<Scene["scale"], "off" | "on">;
  };
  readonly camera: Pick<
    Cameras.Scene2D.Camera,
    "setOrigin" | "setScroll" | "setViewport" | "setZoom"
  >;
  readonly fit: (scale: CameraFitScale) => RenderFit;
}

interface CameraPlacement {
  readonly viewport: Readonly<Rect>;
  readonly zoom?: number;
  readonly scroll?: Point;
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
    const { scroll, viewport, zoom = at.zoom } = place(at);
    camera.setViewport(viewport.x, viewport.y, viewport.width, viewport.height);
    camera.setOrigin(0, 0);
    camera.setZoom(zoom);
    if (scroll !== undefined) {
      camera.setScroll(scroll.x, scroll.y);
    }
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
