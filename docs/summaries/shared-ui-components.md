---
title: Shared UI components
read-when: You change buttons, action groups, modal frames, form rows, sliders, pagers, HUD discs or theme slots
updated: 2026-12-24
---

## Current state

Pure modules compute layout in whole game units, and DOM modules render it with opt-in stylesheets. Games
supply art, sizes, words and callbacks. The [UI design](../design/ui.md) states the rules for the main
components, and [Input and UI controls](../reference/ui-controls.md) the options.

## Decisions

### Rendering

- An addition is opt-in and leaves callers that do not use it unchanged (gk-0064, gk-0071). Digests in
  [`unprojected.test.ts`](../../src/web/ui/dom/unprojected.test.ts) pin the unprojected output of action
  groups, form rows, sliders and modal frames, so a changed digest is a visible change for every game.
- With a game projection, write whole CSS px between projected edges, so edges land on the
  device grid that the game's projection defines (gk-0064).
- Pass `artPixel` with a projection. Only the corner of icons, switches and thumbs is then projected;
  otherwise each edge is, and the art changes size (gk-0071,
  [UI design](../design/ui.md#switch-form-rows-pager-and-hud-disc)).
- Measure an action by its fractional layout box, not its drawn box, which a page frame's quarter turn
  swaps (gk-0094, [frame axes](../../src/web/view/dom/frameAxes.ts)).
- Measure press areas without CSS `translate`, so a playing refusal shake does not shift how
  neighbours are clamped (gk-0067).

### Spacing and state

- An action group owns its actions' spacing and press outsets. No game adds per-button padding, insets or stacking
  order (gk-0054, gk-0062).
- States change a HUD disc's fill, face image or icon colour, not its box or press area. An optional
  press dip moves its face (gk-0056,
  [UI design](../design/ui.md#switch-form-rows-pager-and-hud-disc)).
- Every state must stay visible in forced colours inside a theme root (gk-0054).
- Keyboard focus draws a ring; press and selection change the face
  ([UI design](../design/ui.md#layout-base)).
- Theme rules have zero specificity, so a game's component classes win (gk-0054,
  [theme](../reference/ui-controls.md#action-groups-and-ui-theme)).
- Kit screens outside the UI layer read the same text roles and colour slots and fall back to their own
  look (gk-0059). Use text and face slots as pairs, or a theme can make text unreadable (gk-0065).

### Ownership

- Standard text and icon buttons come from `createButton`. Skin, names, placement and callbacks stay with
  the game (gk-0026). Crash, Retry and Copy diagnostics build on the smaller
  [`createNativeButton`](../../src/web/ui/dom/nativeButton.ts).
- Width families and palette dimming are game data (gk-0055), and so is which open cards pause play
  ([modal stack](../reference/ui-controls.md#modal-stack)).
- The modal frame clamps a width family to its margin only. It does not apply the half-viewport minimum of
  `modalWidth`, so the two can give different widths (gk-0055,
  [`modalWidth`](../../src/modalLayout.ts)).
- A full-screen page is a frame without modal isolation, because the chrome it covers must stay live
  (gk-0061).
- Keep `.ui-control-row` and `.ui-control-copy` for one control beside its text. Ada uses the row
  (gk-0054).
