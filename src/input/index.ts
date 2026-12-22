// What other areas import from input/; consumers import the package exports.
export { type HeldKeys } from "./heldKeys.ts";
export { type HoldPress, type HoldRule, moveHold, startHold, tickHold } from "./hold.ts";
export { type ModalInputGate, type ModalInputScope } from "./modalInput.ts";
export { followOnePress } from "./onePress.ts";
export {
  type OutsideArea,
  type OutsidePress,
  outsidePressDown,
  outsidePressMove,
  outsideTapped,
} from "./outsideTap.ts";
export { COARSE_POINTER_QUERY } from "./pointerQuery.ts";
export {
  capturePressGuard,
  type PressGate,
  type PressGuard,
  pressGuardPassed,
} from "./pressGuard.ts";
export {
  admitsShortcutEvent,
  admitsShortcutTarget,
  type ShortcutEventOptions,
  type ShortcutTargetEvent,
  type ShortcutTargetOptions,
  TEXT_ENTRY_RULES,
} from "./shortcutKeys.ts";
export { guardPassed } from "./tapGuard.ts";
