// What other areas import from view/; consumers import the package exports.
export { needsRefit } from "./fitCheck.ts";
export { MODAL_RASTER_DIM, uncoveredParts } from "./modalDim.ts";
export { frameGridOrigin, type FrameTurn, pageRectToFrame, pageToGame } from "./pagePoint.ts";
export { logicalView } from "./playView.ts";
export {
  type CameraFitScale,
  readCameraFit,
  type RenderFit,
  renderFit,
  renderScale,
} from "./renderScale.ts";
export { settleFit } from "./settleFit.ts";
