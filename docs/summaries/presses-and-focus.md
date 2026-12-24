---
title: Presses and focus
read-when: You change taps, holds, touch compatibility, keyboard routing, modal focus or refusal of an action
updated: 2026-12-24
---

## Current state

Discrete controls register with an action root, which owns taps, holds, admission and click
suppression. The foreground router sends keys, Escape and secondary presses to the top surface. Modal
layers keep focus inside the top dialog and return it to the opener. See
[Game action root](../reference/ui-controls.md#game-action-root),
[Foreground input](../reference/ui-controls.md#foreground-input) and
[Dialog-subtree isolation](../reference/ui-controls.md#dialog-subtree-isolation).

## Decisions

### Touch and pointer

- One gesture dispatches its action once, whether it ends as a tap or a hold
  (gk-0024, gk-0040).
- When a touch closes a modal, prevent only the matching touch-derived `mousedown`. The browser
  retargets it to the newly exposed view and would take focus from the opener. Other mouse, keyboard
  and assistive input keep their defaults (gk-0024, gk-0040). Once a touch's original guard is invalid,
  the click guard stops the rest of its compatibility events too
  ([action root](../reference/ui-controls.md#game-action-root)).
- A pointer refusal needs a currently resolved action, which keeps it inside the caller's action scope
  (gk-0037).

### Keyboard and modals

- One Escape press acts on at most one surface: the top one, or the next below a surface that passes
  Escape through. Its visible, eligible Skip goes before dismissal, and the
  press stays consumed when the surface changes (gk-0088,
  [router](../../src/web/ui/dom/foregroundInput.ts)).
- Suppress the context menu only for a gesture that the router admitted (gk-0088).
- The Kit routes input; the game keeps action eligibility, Skip, fallback and pause rules (gk-0088).
- After a backdrop press leaves focus outside a strict dialog, Tab enters at the first control and
  Shift+Tab at the last. Without a foreground router, no other key activates or dismisses from there. With
  one, Escape still dismisses (gk-0023, [modal layer](../../src/web/ui/dom/dialogs/modalLayer.ts)).
- Modal Tab order skips controls whose artwork is still loading and includes them when ready
  (gk-0074).

### Unavailable controls

- Pick the state by who may reach the control. Pointer refusal leaves the Tab order and refuses only a
  pointer (gk-0029). Refused stays focusable and refuses keys and pointers, without a spoken
  description (gk-0068).
- While a button is in pointer refusal, the Kit owns its `tabindex` and restores the caller's value
  afterwards (gk-0029).
- A game's `refuse` callback replaces the Kit cue, and the game then owns its replay and stopping. Buttons,
  form rows, sliders and pagers take the same callback, so a game can show one cue on each. Pointer
  refusal on buttons and form rows calls `onPointerRefusal` instead (gk-0066, gk-0068, gk-0070,
  [UI design](../design/ui.md#switch-form-rows-pager-and-hud-disc)).
