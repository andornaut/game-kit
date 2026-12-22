import { clampIndex } from "../arrays.ts";

// What the player's keys do on a screen or card with keyboard focus: Tab and the arrows move the
// focus through its controls, Shift+Tab, Up and Left back through them; Enter and Space press the
// focused one; Escape and P close a card.
export type FocusKeyAction = "close" | "next" | "press" | "previous";

const KEY_ACTIONS: Readonly<Record<string, FocusKeyAction>> = {
  " ": "press",
  ArrowDown: "next",
  ArrowLeft: "previous",
  ArrowRight: "next",
  ArrowUp: "previous",
  Enter: "press",
  Escape: "close",
  P: "close",
  Tab: "next",
  p: "close",
};

// A key's action (KeyboardEvent key, shiftKey and repeat), or undefined for any other key. Shift
// turns Tab back. A held key's repeats move the focus on, but never press or close again.
export function focusKeyAction(
  key: string,
  shift: boolean,
  repeat: boolean,
): FocusKeyAction | undefined {
  const action = key === "Tab" && shift ? "previous" : KEY_ACTIONS[key];
  return repeat && action !== "next" && action !== "previous" ? undefined : action;
}

// On a scroller while its content is taller than it (web/ui/dom/scroller markScroller).
export const SCROLLS_ATTRIBUTE = "data-ui-scrolls";

// Whether key, pressed on target, scrolls target rather than moving the focus: Up or Down on a
// scroller that holds the focus itself and is marked SCROLLS_ATTRIBUTE. A focus step leaves such
// a key to the browser.
export function scrollsFocused(
  key: string,
  target: { hasAttribute(name: string): boolean } | null,
): boolean {
  return (
    (key === "ArrowDown" || key === "ArrowUp") && target?.hasAttribute(SCROLLS_ATTRIBUTE) === true
  );
}

// focusKeyAction for a foreground, with W, K, A and H as previous, S, J, D and L as next, and E
// and F as press. P closes nothing here, and every key counts as a first press.
export function foregroundKeyAction(key: string, shift: boolean): FocusKeyAction | undefined {
  switch (key.toLowerCase()) {
    case "w":
    case "k":
    case "a":
    case "h":
      return focusKeyAction("ArrowUp", false, false);
    case "s":
    case "j":
    case "d":
    case "l":
      return focusKeyAction("ArrowDown", false, false);
    case "e":
    case "f":
    case "spacebar":
      return focusKeyAction(" ", false, false);
    default:
      return key.toLowerCase() !== "p" && Object.hasOwn(KEY_ACTIONS, key)
        ? focusKeyAction(key, shift, false)
        : undefined;
  }
}

// The focus after a step through targets, in order and wrapping round, from focus: the first
// (next) or last (previous) target when focus is none of them. Undefined when there are none.
export function stepFocus<Target>(
  targets: readonly Target[],
  focus: Target | undefined,
  step: "next" | "previous",
): Target | undefined {
  const by = step === "next" ? 1 : -1;
  const at = focus === undefined ? -1 : targets.indexOf(focus);
  const from = at < 0 ? (by > 0 ? -1 : 0) : at;
  return targets[(from + by + targets.length) % targets.length];
}

// A direction on screen, for keys and grid focus.
export type FocusDirection = "down" | "left" | "right" | "up";

const CODE_DIRECTIONS: Readonly<Record<string, FocusDirection>> = {
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  KeyA: "left",
  KeyD: "right",
  KeyH: "left",
  KeyJ: "down",
  KeyK: "up",
  KeyL: "right",
  KeyS: "down",
  KeyW: "up",
};

// The direction a key at a physical position (KeyboardEvent code) moves foreground focus: W, K
// and Up up, A, H and Left left, S, J and Down down, D, L and Right right, where a QWERTY
// keyboard has them on any layout, with Shift and Caps Lock changing nothing. Undefined for any
// other code.
export function foregroundDirection(code: string): FocusDirection | undefined {
  return Object.hasOwn(CODE_DIRECTIONS, code) ? CODE_DIRECTIONS[code] : undefined;
}

// A place in a grid of rows: its row, and its column in that row.
export interface GridFocus {
  readonly column: number;
  readonly row: number;
}

// The same share of the way along a row of another length, rounded.
function matchingColumn(column: number, fromLength: number, toLength: number): number {
  return fromLength <= 1 || toLength <= 1
    ? 0
    : Math.round((column / (fromLength - 1)) * (toLength - 1));
}

// The focus after one step in direction through rows of rowLengths items each (at least 1),
// stopping at the edges. Left and right move along the row. Up and down move to the next row at
// the same share of the way along it, so a column in a short row lines up with the middle of a
// long one. With nothing focused, the first step focuses the first item. Throws RangeError on no
// rows or a row without items.
export function stepGridFocus(
  rowLengths: readonly number[],
  direction: FocusDirection,
  focus: GridFocus | null,
): GridFocus {
  if (
    rowLengths.length === 0 ||
    !rowLengths.every((length) => Number.isInteger(length) && length >= 1)
  ) {
    throw new RangeError(
      `Grid rows ${rowLengths.join(", ")} must each hold a whole number of items`,
    );
  }
  if (focus === null) {
    return { column: 0, row: 0 };
  }
  const length = (row: number) => rowLengths[row] ?? 1;
  switch (direction) {
    case "left":
    case "right": {
      const column = focus.column + (direction === "left" ? -1 : 1);
      return { ...focus, column: clampIndex(length(focus.row), column) };
    }
    case "down":
    case "up": {
      const row = clampIndex(rowLengths.length, focus.row + (direction === "up" ? -1 : 1));
      return row === focus.row
        ? focus
        : { column: matchingColumn(focus.column, length(focus.row), length(row)), row };
    }
    default:
      direction satisfies never;
      throw new RangeError(`Unknown direction ${String(direction)}`);
  }
}
