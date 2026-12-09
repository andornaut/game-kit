import {
  admitsShortcutEvent,
  admitsShortcutKey,
  admitsShortcutTarget,
  type ShortcutEvent,
  type ShortcutEventOptions,
  type ShortcutTargetEvent,
  type ShortcutTargetOptions,
} from "./shortcutKeys.ts";

// The gameplay keys a player holds, such as movement, by KeyboardEvent.code. A key down that the
// shortcut admission and the caller admit is the game's: its default is prevented, and it is held
// unless it is an auto-repeat, so a repeat never revives a key a clear released. Key up always
// releases. Duck-typed like shortcutKeys, so it needs no DOM; web/input/dom/heldKeys binds it to a
// page.

export interface HeldKeyEvent extends ShortcutEvent, ShortcutTargetEvent {
  readonly code: string;
  preventDefault(): void;
}

export interface HeldKeysOptions {
  // The gameplay keys, by KeyboardEvent.code.
  readonly codes: ReadonlySet<string>;
  // The caller's admission at key down, such as its modal input gate and whether the target is
  // bare play. Default: every key.
  readonly accepts?: (event: HeldKeyEvent) => boolean;
  // The shortcut admission (admitsShortcutKey) at key down. Default {}: composition, system
  // modifiers, a prevented key, keyCode 229 and text entry reject.
  readonly admission?: ShortcutEventOptions & ShortcutTargetOptions;
  // The target half at focus(): a held key the newly focused target does not admit is released,
  // and a held key's auto-repeat there still belongs to the held press. Default: admission's, so
  // a held key survives exactly the targets a key down is admitted on. { activators: "reject" } in
  // admission with {} here keeps a held key while the focus moves to a button, and a key pressed
  // on that button stays the button's.
  readonly focusAdmission?: ShortcutTargetOptions;
  // Called with each key down that newly holds its key, after its default is prevented: the first
  // press, for an action that runs once per press.
  readonly press?: (event: HeldKeyEvent) => void;
}

export interface HeldKeys {
  // The codes held now. Live: it changes as keys go down and up.
  readonly held: ReadonlySet<string>;
  // A key down: prevents an admitted gameplay key's default and holds it unless it repeats.
  // Returns whether it newly held the key.
  down(event: HeldKeyEvent): boolean;
  up(event: { readonly code: string }): void;
  // Releases every key, such as when the modal gate changes or the page loses focus.
  clear(): void;
  // The focus moved to target: releases each held key the target owns (focusAdmission), such as
  // every key in a text field.
  focus(target: unknown): void;
  has(code: string): boolean;
}

export function createHeldKeys(options: HeldKeysOptions): HeldKeys {
  const { accepts, admission = {}, codes, press } = options;
  const kept = options.focusAdmission ?? admission;
  const held = new Set<string>();
  // An auto-repeat of a held key continues the press the focus kept, so it is read against the
  // target rule a focus change applies.
  const admits = (event: HeldKeyEvent) =>
    event.repeat === true && held.has(event.code)
      ? admitsShortcutEvent(admission, event) && admitsShortcutTarget(kept, event)
      : admitsShortcutKey(admission, event);
  return {
    clear: () => held.clear(),
    down(event) {
      if (!codes.has(event.code) || !admits(event) || (accepts !== undefined && !accepts(event))) {
        return false;
      }
      event.preventDefault();
      if (event.repeat === true || held.has(event.code)) {
        return false;
      }
      held.add(event.code);
      press?.(event);
      return true;
    },
    focus(target) {
      for (const code of [...held]) {
        if (!admitsShortcutTarget(kept, { code, target })) {
          held.delete(code);
        }
      }
    },
    has: (code) => held.has(code),
    held,
    up(event) {
      held.delete(event.code);
    },
  };
}
