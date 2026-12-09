// Whether a key press is free for a game shortcut. The event half reads only the event: an earlier
// owner, composition and system modifiers. The target half reads the event's target: text entry
// and other controls that own the key. Both read their input by duck typing, so a window, a
// document, a plain object or an element from any realm is a valid target, and this module needs
// no DOM.

// Controls that own typed keys: text fields, selects and editable content. Matched by closest(),
// it also matches a contenteditable="false" island inside editable content; TEXT_ENTRY_RULES
// admits keys there.
export const TEXT_ENTRY_SELECTOR =
  'input, select, textarea, [contenteditable]:not([contenteditable="false"])';

// Links and buttons, native or by role, which own their activation keys.
export const ACTIVATOR_SELECTOR = 'a[href], button, [role="button"]';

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
  // The element selector matched does not own the keys when it also matches except. With
  // closest() the nearest match decides, so { except: '[contenteditable="false"]', selector:
  // "[contenteditable]" } admits keys in a non-editable island inside editable content.
  readonly except?: string;
  // Matched by the target's closest(), so the target or an ancestor, or by its matches() alone
  // with self.
  readonly selector: string;
  readonly self?: true;
  // The keys the control owns. Absent owns every key.
  readonly keys?: (event: ShortcutTargetEvent) => boolean;
}

export interface ShortcutTargetOptions {
  // "reject" also rejects every key in or inside an ACTIVATOR_SELECTOR control, whatever the
  // rules. Default "admit".
  readonly activators?: "admit" | "reject";
  // "reject" also rejects a target whose isContentEditable is true, which covers a designMode
  // document. Default "reject".
  readonly contentEditable?: "admit" | "reject";
  // Any matching rule rejects. Default: TEXT_ENTRY_RULES.
  readonly rules?: readonly ShortcutTargetRule[];
}

interface ShortcutTarget {
  readonly isContentEditable?: unknown;
  closest?(selector: string): unknown;
  matches?(selector: string): unknown;
}

// Every key in a text field or select, and in editable content, where the nearest element with a
// contenteditable attribute decides.
export const TEXT_ENTRY_RULES: readonly ShortcutTargetRule[] = [
  { selector: "input, select, textarea" },
  { except: '[contenteditable="false"]', selector: "[contenteditable]" },
];

const ACTIVATOR_RULE: ShortcutTargetRule = { selector: ACTIVATOR_SELECTOR };

// Whether rule owns event's key at target.
function owns(rule: ShortcutTargetRule, target: ShortcutTarget, event: ShortcutTargetEvent) {
  const { except, keys, selector, self } = rule;
  if (keys !== undefined && !keys(event)) {
    return false;
  }
  const matched: unknown =
    self === true ? (target.matches?.(selector) ? target : null) : target.closest?.(selector);
  if (!matched) {
    return false;
  }
  return (
    except === undefined ||
    !(typeof matched === "object" && Boolean((matched as ShortcutTarget).matches?.(except)))
  );
}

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
  const rules = options.rules ?? TEXT_ENTRY_RULES;
  return !(options.activators === "reject" ? [...rules, ACTIVATOR_RULE] : rules).some((rule) =>
    owns(rule, target, event),
  );
}

// Both halves, for a listener that applies them together.
export function admitsShortcutKey(
  options: ShortcutEventOptions & ShortcutTargetOptions,
  event: ShortcutEvent & ShortcutTargetEvent,
): boolean {
  return admitsShortcutEvent(options, event) && admitsShortcutTarget(options, event);
}
