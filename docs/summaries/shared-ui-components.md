---
title: Shared UI components
read-when: You change buttons, action groups, modal frames, form rows, sliders, pagers, HUD discs, theme slots or the graphics status
---

## Current state

Pure modules compute layout in whole game units, and DOM modules render it with opt-in stylesheets. Games
supply art, sizes, words and callbacks. The [UI design](../design/ui.md) states the rules for the main
components, and [Input and UI controls](../reference/ui-controls.md) the options.

## Decisions

### Rendering

- An addition is opt-in and leaves callers that do not use it unchanged (gk-0064, gk-0071). Digests in
  [`unprojected.test.ts`](../../src/web/ui/dom/unprojected.test.ts) pin the unprojected output of action
  groups, form rows, sliders and modal frames, so a changed digest means that the output changed
  for callers without a projection.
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

- An action group puts its elements in screen order, so keyboard focus follows the layout. The focused
  element is not moved, so it keeps focus (gk-0101).
- Footer placement is chosen per footer, because card size and centring are game policy. By default, without a middle slot, one or
  two actions are centred as a group and three or more go to the edges; `align: "edges"`,
  `align: "centre"` and an action's `edge` change that (gk-0100, gk-0102, gk-0148,
  [footer](../reference/ui-controls.md#action-groups-and-ui-theme)).
- Use `fallbackGrid.from` for a footer whose faces fit one row in only some states, so that a label change
  does not switch its layout (gk-0147).
- Rows sized with `allocateActionRowWidths` or `cellWidth: "row-fill"` fill the stack's width by growing the
  narrowest faces first, and no face goes below its natural
  minimum. When the minima do not fit, the caller keeps its own fallback. Independent pagers keep their
  layout (gk-0120, [rows inside a stack](../reference/ui-controls.md#action-groups-and-ui-theme)).
- Start-slot content in the modal header that is wider than the close clearance takes title room on both sides, so the title stays
  centred on the card (gk-0099).
- Pass the shared spacing constants for form rows and dividers. Gaps are measured between painted content
  where the caller supplies it (gk-0116, gk-0117, gk-0118,
  [form spacing](../reference/ui-controls.md#switch-form-rows-pager-and-hud-disc)).
- Pass a placed row's measured `valueHeight` as a fraction. The stack is centred before projection, so
  rounding it first would move it (gk-0119).
- An action group owns its actions' spacing and press outsets. No game adds per-button padding, insets or stacking
  order (gk-0054, gk-0062).
- States change a HUD disc's fill, face image or icon colour, not its box or press area. An optional
  press dip moves its face (gk-0056,
  [UI design](../design/ui.md#switch-form-rows-pager-and-hud-disc)).
- A HUD disc's pressed strip needs `pressedStrip: true` or a strip set through `setHudDiscFaces`, because CSS cannot tell a set variable from an
  unset one. Reduced motion shows its last frame (gk-0098).
- Every state must stay visible in forced colours inside a theme root (gk-0054).
- Keyboard focus draws a ring; press and selection change the face
  ([UI design](../design/ui.md#layout-base)).
- Theme rules have zero specificity, so a game's component classes win (gk-0054,
  [theme](../reference/ui-controls.md#action-groups-and-ui-theme)).
- Kit screens outside the UI layer read the same text roles and colour slots and fall back to their own
  look (gk-0059). Use text and face slots as pairs, or a theme can make text unreadable (gk-0065).

### Ownership

- Standard text and icon buttons come from `createButton`. Skin, names, placement and callbacks stay with
  the game (gk-0026). The Kit's own Crash, Retry and Copy diagnostics buttons build on the smaller
  [`createNativeButton`](../../src/web/ui/dom/nativeButton.ts).
- Width families and palette dimming are game data (gk-0055), and so is which open cards pause play
  (gk-0146, [modal stack](../reference/ui-controls.md#modal-stack)).
- A card or full-screen frame is modal exactly when it opens with a `layer`, so no separate option can
  disagree with it (gk-0146).
- Use `appearance.layout: "caller"` for a control whose parts need their own positions, such as a bitmap key
  numeral and label with separate anchors (gk-0124,
  [standard buttons](../reference/ui-controls.md#standard-game-buttons)).
- The modal frame clamps a width family to its margin only. It does not apply the half-viewport minimum of
  `modalWidth`, so the two can give different widths (gk-0055,
  [`modalWidth`](../../src/modalLayout.ts)).
- A full-screen page is a frame without modal isolation, because the chrome it covers must stay live
  (gk-0061).
- Keep `.ui-control-row` and `.ui-control-copy` for one control beside its text. Ada uses the row
  (gk-0054).

### Graphics status

- The game passes its live rendering context. The status never creates one, changes renderer state or
  sends telemetry (gk-0106, [graphics status](../reference/ui-controls.md#graphics-status)).
- The renderer name appears only in the text the player copies. A software name wins over a hardware one,
  and an unrecognised name stays Unknown rather than guessed (gk-0106, gk-0115).
- A successful copy shows no message. When the clipboard refuses, the text field appears, and it is selected
  and scrolled into view only while focus is still in the row (gk-0107, gk-0114).
