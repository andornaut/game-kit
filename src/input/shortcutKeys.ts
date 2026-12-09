// Whether a key press is free for a game shortcut. The event half reads only the event: an earlier
// owner, composition and system modifiers. The target half reads the event's target: text entry
// and other controls that own the key. Both read their input by duck typing, so a window, a
// document, a plain object or an element from any realm is a valid target, and this module needs
// no DOM.

// Controls that own typed keys: text fields, selects and editable content.
export const TEXT_ENTRY_SELECTOR =
  'input, select, textarea, [contenteditable]:not([contenteditable="false"])';

export interface ShortcutEvent {
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly defaultPrevented?: boolean;
  readonly isComposing?: boolean;
  readonly key?: string;
  readonly keyCode?: number;
  readonly metaKey?: boolean;
  readonly repeat?: boolean;
  readonly shiftKey?: boolean;
}

// Composition, Alt, Ctrl and Meta always reject.
export interface ShortcutEventOptions {
  // A key an earlier listener already handled. Default "reject".
  readonly defaultPrevented?: "admit" | "reject";
  // keyCode 229, which some browsers send for a composition key without isComposing.
  // Default "reject".
  readonly keyCode229?: "admit" | "reject";
  // Auto-repeat. Default "admit".
  readonly repeat?: "admit" | "reject";
  // "tab" admits Shift only with the Tab key. Default "admit".
  readonly shift?: "admit" | "reject" | "tab";
}

export function admitsShortcutEvent(options: ShortcutEventOptions, event: ShortcutEvent): boolean {
  return !(
    (event.defaultPrevented === true && options.defaultPrevented !== "admit") ||
    event.isComposing === true ||
    (event.keyCode === 229 && options.keyCode229 !== "admit") ||
    event.altKey === true ||
    event.ctrlKey === true ||
    event.metaKey === true ||
    (event.repeat === true && options.repeat === "reject") ||
    (event.shiftKey === true &&
      (options.shift === "reject" || (options.shift === "tab" && event.key !== "Tab")))
  );
}

export interface ShortcutTargetEvent {
  readonly code?: string;
  readonly key?: string;
  readonly target?: unknown;
}

// A control that owns some or all keys while it or something in it has focus.
export interface ShortcutTargetRule {
  // Matched by the target's closest(), so the target or an ancestor, or by its matches() alone
  // with self.
  readonly selector: string;
  readonly self?: true;
  // The keys the control owns. Absent owns every key.
  readonly keys?: (event: ShortcutTargetEvent) => boolean;
}

export interface ShortcutTargetOptions {
  // "reject" also rejects a target whose isContentEditable is true, which covers a designMode
  // document. Default "reject".
  readonly contentEditable?: "admit" | "reject";
  // Any matching rule rejects. Default: every key in TEXT_ENTRY_SELECTOR.
  readonly rules?: readonly ShortcutTargetRule[];
}

interface ShortcutTarget {
  readonly isContentEditable?: unknown;
  closest?(selector: string): unknown;
  matches?(selector: string): unknown;
}

const TEXT_ENTRY_RULES: readonly ShortcutTargetRule[] = [{ selector: TEXT_ENTRY_SELECTOR }];

// A target without closest() or matches(), or none at all, matches no rule.
export function admitsShortcutTarget(
  options: ShortcutTargetOptions,
  event: ShortcutTargetEvent,
): boolean {
  if (typeof event.target !== "object" || event.target === null) {
    return true;
  }
  const target = event.target as ShortcutTarget;
  if (options.contentEditable !== "admit" && Boolean(target.isContentEditable)) {
    return false;
  }
  return !(options.rules ?? TEXT_ENTRY_RULES).some(
    ({ keys, selector, self }) =>
      (keys === undefined || keys(event)) &&
      Boolean(self === true ? target.matches?.(selector) : target.closest?.(selector)),
  );
}

// Both halves, for a listener that applies them together.
export function admitsShortcutKey(
  options: ShortcutEventOptions & ShortcutTargetOptions,
  event: ShortcutEvent & ShortcutTargetEvent,
): boolean {
  return admitsShortcutEvent(options, event) && admitsShortcutTarget(options, event);
}
