# UI

Caller tokens size and place buttons; the kit computes layout, focus steps and press areas. The
HTML UI layer supplies units, frames, button skins, modal isolation, focus rings and refusal
cues, and the crash screen uses the shared crash words, or the game's, and the game's colours.

See [Action groups and UI theme](../reference/ui-controls.md#action-groups-and-ui-theme), [Dialog-subtree isolation](../reference/ui-controls.md#dialog-subtree-isolation).

## Layout base

Pure action sizing and hit areas live in `src/ui/actions/`, and component geometry and layout
trees live in `src/ui/layout/`. Browser components live in `src/web/ui/dom/controls/`,
`dialogs/` or `layout/` with their opt-in stylesheets. Shared browser primitives and base
styles live directly in `src/web/ui/dom/`. `controls.css` holds button geometry only.

- Action groups own spacing. Layout boxes equal the drawn faces; the group applies the gap tokens
  or a named override, and each press area is an outset clamped to half the space toward a
  neighbour, so no consumer adds per-button padding or negative margins.
- Fitting decides row or stack from face sizes the game supplies, at full font size. The primary
  is last; a sole visible action is centred, with no start-aligned option but a footer edge. A
  footer centres one
  or two actions as one group, the primary on the right, and pins secondary left and primary
  right for three or more or around a middle slot; `align: "edges"` pins two at the edges too.
  A footer action with an `edge` (paging buttons: Previous `"start"`, Next `"end"`) sits at that
  edge alone or with others, whatever its role, and puts the row in the edge-pinned layout.
- The DOM group owns its children's order: each arrangement puts them in screen order (a row
  left to right, a stack top to bottom, a grid row by row), so keyboard focus follows what shows
  whatever order the game appended them in. A hidden action keeps its place after its visible
  neighbour, and the focused child never moves, so it keeps focus.
- A grid is rows of columns with the same gap rule: cells share the widest face's width or the
  room split evenly, a short last row is centred, and a grid that does not fit takes fewer
  columns. Its press areas clamp toward every neighbour along and between rows.
- Press areas of neighbouring groups, and of a group and a control that is its own press target
  such as a form row, clamp toward each other by the same share rule through a shared press
  context, so no game adds a stacking order or an inset. Inside a group nothing changes. The
  context measures layout positions: each box as drawn less the CSS translate of the member and
  its ancestors below the root, so a playing shake or press shift moves no clamp.
- Geometry is whole game units with a game projection of edges. An odd unit always falls right or
  below.
- Under a game projection the DOM action group, form rows and slider write whole CSS px between
  projected edges through one length variable set to 1px, so each stylesheet keeps one rule set and
  a caller without a projection gets the same styles and layout. Projected press context members
  share the projection's space and are not measured.
- Colours are role-named slots under a theme root, with system colours in forced-colours mode.
  Keyboard focus draws a ring. Press and selection change the face. Disabled is
  distinct and never dips. Theme rules have zero specificity.
- Text roles are the kit's four plus any a game names, each the same size, line height and weight
  on the theme root; an element of a game role refers to them, so it needs no game rule.
- Button frame states are size-independent: a nine-slice frame on any face or layer follows its
  button's role, selection, press and disabled state from game tokens. A press fills its inside.
- A standard button's refused state is for an option the player can reach but not take: it stays
  focusable and in the Tab order with no description, and Enter, Space and pointer presses play
  the shared refusal cue or the game's refuse callback, as the pager's do. Its styling hook is
  `aria-disabled="true"`, which conveys the refusal to assistive technology with no description
  and which pointer refusal and unavailable already set, so the kit's disabled art applies and
  the game adds no attribute. Pointer refusal keeps leaving the Tab order and unavailable keeps
  its spoken reason.
- Kit screens outside the UI layer, the crash screen and the loading failure card, take the text
  roles and colour slots from an ancestor such as the document root, each with its own type and
  colours as the fallback. The crash screen does this in CSS alone, so it needs no game code.
  Idle keyboard focus rings crash actions and the details summary. The details use the panel
  body's text and face colours together so a theme never draws them in one colour.
- `.ui-control-row` and `.ui-control-copy` remain for one control beside its copy in flow, with no
  press outsets.

## Modal frame

The modal frame builds on the layout base with pure geometry in `src/ui/layout/modalFrame.ts`, the DOM part
in `src/web/ui/dom/dialogs/modalFrame.ts` with `modalFrame.css`, and isolation through the existing modal
layer and modal input gate.

- Every length is a whole unit measured from the card's outer edge. The skin is a separate layer
  under the parts, so a CSS face or nine-slice frame never moves content and no part adds padding
  a game cancels.
- Width families are the game's data, clamped inside a 16 unit margin of the game's content rect.
  The card's height follows its content up to the room, past which the body scrolls. A
  full-screen frame is the content rect itself.
- The close face and press target are game data placed from the corner exactly as given, never
  clamped or shifted. The title reserves the whole target plus the gap on both sides, and the
  header reaches the gap below the target. The game sets the title's ink offset.
- The close control stays at the end in every game. The header's start side holds optional
  caller content, such as resource balances, at its measured width, the padding in from the
  edge. The title stays centred on the card: both sides reserve the wider of the start content's
  clearance and the close clearance, and the title's room shrinks to fit. The slot clips its
  content, stays out of the dialog's name and description, and takes no colour. The layout math
  is pure; the DOM part only measures and applies it.
- The footer is an action group footer variant, pinned the padding in from the card's sides and
  bottom, with the footer's align passed through. Focusable start content is the first focus
  stop, the footer's actions follow in screen order and the close control is the last.
- The open frame takes the modal layer's dialog isolation, with the backdrop as the only outside
  target and its dim the one colour property; the focus returns to the opener. The game keeps its
  one dismissal action, which the close control, Escape, back and backdrop taps share.
- A page is a full-screen frame that is not modal: it opens off the modal layer with no backdrop,
  `aria-modal` or inert marks, so covered chrome stays live, and its leave is the game's own.
- Every addition is opt-in and leaves a frame that does not use it unchanged: insets from the
  game, an untitled frame named by its label, a backdrop rect apart from the content rect, a
  footer that measures before its first layout, a body the game scrolls and header start
  content.
- Under a projection the DOM writes whole CSS px on the game's grid, and the game supplies every
  height the frame would otherwise measure. A game that places its own title ink or footer gives
  their heights and places them from the unprojected layout `layout()` returns.
- A projected frame arranges the kit footer action group with its own projection from the footer
  room's corner.

## Divider clearance

Use `DIVIDER_CLEARANCE` and `dividerBandSize(thickness)` from
`runtime/ui/controlPresentation` to reserve 12 logical px on each side, perpendicular to
the stroke. A one-unit stroke reserves 25 units and a two-unit stroke reserves 26.
Use the band as the between-row gap for placed forms with dividers. The caller measures
adjacent painted groups, preserves the rule span and accounts for any additional ink inset
when fitting content. Text within those groups keeps its existing alignment.

`createPageDivider(document, { clearance: true, orientation })` from
`runtime/web/ui/dom/controlPresentation` reserves the same band in normal DOM flow. Use
`orientation: "vertical"` for columns. Leave clearance off when the parent already reserves
the band. The theme still supplies stroke width and colour through `setPageDivider`.

## Switch, form rows, pager and HUD disc

Use `FORM_ROW_SPACING` for the shared form spacing. It prefers 25 logical px between
painted groups. For compact fit, reduce `rowGap` uniformly across the form.
Target 8 logical px of visible clearance from label to note. Art may approve small
native text rendering differences when captures confirm readability, alignment and fit.
Keep 8 logical px from control to state. For painted switch-to-state spacing, round
the scaled gap to the nearest device pixel.
Keep fitted form controls at least `FORM_ROW_MIN_TARGET_CSS_PX` (24 CSS px) in both
dimensions and retain larger targets when they fit. A caller with measured text or bitmap ink can pass
the CSS pixel insets to `FormRowView.setInkSpacing` after fitting the font. This keeps the
paired gap relative to visible ink and lets an icon align to the first label without changing
the alignment of the other columns. Clear the measurements by calling the method without
arguments.

Use `FORM_ROW_ICON_TEXT_GAP` as `iconTextGap` for icon-led forms. This adds 8 logical px
between the icon slot and the text column. `columnGap` still separates text from the value
column. Keep slider track insets aligned with the same text start when the form uses aligned tracks.

Supply a placed row's measured `valueHeight` in logical units after font, wrap and state fit.
It may be fractional. The stack is centred before projection and re-placed on the same row
when the measurement changes. Omit it to keep the list-wide `value.height` behavior.

Placed rows can supply vertical painted bounds relative to their hit boxes. The stack spaces
the painted groups and keeps control bounds independent. Optional dividers are decorative and
centered in the projected space between adjacent visible rows.

These build on the layout base: standard buttons, action group tokens and placement, and the
theme slots.

- A form row is one button and the whole press target. Its icon is one state-free frame; its
  label names it and its note describes it. The list's grid columns are shared by every row, so
  the value column is sized by CSS, never by script. The game sets the row height, padding,
  icon slot, switch size and state word placement; rows are the list's gap apart, the stacked
  action gap by default, and a placed row may set its own gap above it.
- A placed list writes its grid as explicit CSS px tracks between projected edges, with the
  padding, the icon slot's sides and the column gaps as tracks of their own and each row track its
  pitch to the next, so rows keep sharing columns through the subgrid. Rows are exactly their
  own heights: a placed row may set its height, and its track, padding, art and press dip follow
  it, so rows of different heights share one list. The game supplies what text would otherwise
  size: the value track, a centred switch stack's height and a slider's first line.
- Art keeps its size: with the game's art pixel a placed list projects only the corner of an
  icon, a switch, a slider's thumb and caps and the track's height, and sizes them in whole art
  pixels. Boxes (rows, columns, the lane, the track's and fill's widths) keep edge projection.
  Without an art pixel every edge projects on its own, as before.
- A one-action row hosts a single standard button face centred in the whole row, the list's
  padding included, with the odd unit right and below. The row stays the button, so its press
  covers the row with no outsets. This is the smallest shape: per-edge press margins would add a
  second hit area and clamps to a control that is already one press target.
- A switch row is a switch with its state word below the switch, centred or with its ink's right
  edge on the switch's. Keyboard focus rings the row. A row dips its art only when it sets a press
  dip in whole units, never while disabled, and a one-action row's face dips by the button press
  dip token.
- A form row refuses as its button does: a refused value or switch row plays the shared refusal
  cue or the game's refuse callback in its place, and pointer refusal calls only the game's
  pointer refusal callback, never the kit cue. A game with its own cue thus shows that one cue on
  every row, slider and pager refusal.
- A pager is an action group of Previous, the count and Next, with one gap token on both sides
  of the count. Its buttons are standard buttons; an unavailable step is disabled or a pointer
  refusal, and the game's keys refuse a step through the pager the same way. A refusal plays the
  shared refusal cue, which a further refusal does not restart and the game can stop, or the
  game's own refuse callback in its place, whose replay and stopping the game owns. The kit cue
  shakes by the inherited unit, 1 where none is set. Dots are decorative. The pager fits a
  footer's middle slot.
- A HUD disc is a round standard button whose box is its face, placed and given its press area by
  an action group. State changes only fill, face image or icon colour, never geometry; an edge
  stays the same in every state. The game's own face fill, a ring drawn as part of it and the
  icon's ink take state tokens, so no per-state art is needed; a ring is never a focus outline.
  The ring may sit a whole-unit inset inside the edge, the same in every state, with the fill
  between, and only the fill layer moves. An outer rim, also part of the fill layer, takes the
  band's outer units at the disc's edge, which may sit a whole-unit inset inside the edge; nothing
  is painted beyond it, so the disc stays round with clear corners. The icon's ink, less its side
  bearings, centres on the face with the odd unit right and below.
  The focus outline appears only with idle keyboard focus, including in forced colours.
- A HUD disc's pressed face may be a horizontal sprite strip that plays once on each press and
  then holds its last frame until release, as a timed press-then-held pose. It is pure CSS over
  the face image, so it changes no geometry, state or input. The disc opts in at creation,
  because CSS cannot tell a set variable from an unset one and an unmarked disc must not change.
  Reduced motion, a zero duration, disabled faces and forced colours show a still face.
- An action group may keep each full press area and route overlaps to the nearest face centre,
  the earlier action on a tie; the DOM draws each area cut where its face stops being nearest.

## Slider

A slider row builds on the form row. Pure steps and geometry live in `src/ui/layout/slider.ts`.
The DOM part in `src/web/ui/dom/controls/slider.ts` uses `slider.css` in the form row list's grid.

- The value is a whole step from 0 to the game's step count. Left and right arrows move one step,
  Home and End to the ends, and a press anywhere on the row drags the thumb's centre along the
  track; a touch drags only once it travels sideways and leaves vertical travel to scrolling.
- The first line shares the list's columns: one state-free icon, the label and the value word in
  the value column, placed as the list places a state word. The lane spans the row under it.
- The track and thumb are the game's art at their locked sizes, the track a three-slice. The
  track is a whole number of units and the thumb's offset a whole unit, a half rounding right; a
  canvas takes the same geometry through the projection hook.
- Keyboard focus rings the row. A press fills it, using system colours in forced
  colours. A refused slider keeps its focus and value and plays the shared refusal cue, restarted
  on each refusal, or the game's refuse callback in its place on every press, drag and step key,
  whose replay and stopping the game owns.

## Work items

| ID      | Title                                                                               | Link                             |
| ------- | ----------------------------------------------------------------------------------- | -------------------------------- |
| gk-0010 | Publish the shared button and control presentation                                  | [gk-0010.md](../work/gk-0010.md) |
| gk-0011 | Publish the typed layout tree and its exports                                       | [gk-0011.md](../work/gk-0011.md) |
| gk-0023 | Recover focus in strict dialogs after a backdrop press                              | [gk-0023.md](../work/gk-0023.md) |
| gk-0025 | Style keyboard focus in shared game controls                                        | [gk-0025.md](../work/gk-0025.md) |
| gk-0026 | Render standard game buttons through one shared primitive                           | [gk-0026.md](../work/gk-0026.md) |
| gk-0029 | Preserve pointer refusal on unavailable standard buttons                            | [gk-0029.md](../work/gk-0029.md) |
| gk-0031 | Use ring-free button state cues                                                     | [gk-0031.md](../work/gk-0031.md) |
| gk-0037 | Respect pointer action admission and paint Retry presses                            | [gk-0037.md](../work/gk-0037.md) |
| gk-0054 | Provide the shared layout base for game UI                                          | [gk-0054.md](../work/gk-0054.md) |
| gk-0055 | Provide the shared modal frame                                                      | [gk-0055.md](../work/gk-0055.md) |
| gk-0056 | Provide the shared switch, form row, pager and HUD disc                             | [gk-0056.md](../work/gk-0056.md) |
| gk-0058 | Provide the shared slider                                                           | [gk-0058.md](../work/gk-0058.md) |
| gk-0059 | Use shared text roles and colour slots on kit crash and startup screens             | [gk-0059.md](../work/gk-0059.md) |
| gk-0061 | Add a non-modal page variant to the modal frame                                     | [gk-0061.md](../work/gk-0061.md) |
| gk-0062 | Close Chibi's shared component gaps                                                 | [gk-0062.md](../work/gk-0062.md) |
| gk-0063 | Add a panel highlight token and fill crash details focus                            | [gk-0063.md](../work/gk-0063.md) |
| gk-0064 | Place DOM action groups, form rows and sliders on the game grid                     | [gk-0064.md](../work/gk-0064.md) |
| gk-0065 | Fix themed crash details contrast and inset the HUD disc ring                       | [gk-0065.md](../work/gk-0065.md) |
| gk-0066 | Let the pager play the game's refusal cue                                           | [gk-0066.md](../work/gk-0066.md) |
| gk-0067 | Recover grouped installs on a format change and measure press areas unshaken        | [gk-0067.md](../work/gk-0067.md) |
| gk-0068 | Add a silent refused state to standard buttons                                      | [gk-0068.md](../work/gk-0068.md) |
| gk-0069 | Draw an outer rim on HUD discs                                                      | [gk-0069.md](../work/gk-0069.md) |
| gk-0070 | Let form rows and sliders play the game's refusal cue                               | [gk-0070.md](../work/gk-0070.md) |
| gk-0071 | Keep art sizes and add row gaps, one-action rows and press dips to placed form rows | [gk-0071.md](../work/gk-0071.md) |
| gk-0072 | Place rows of different heights in one list and centre one-action faces in the row  | [gk-0072.md](../work/gk-0072.md) |
| gk-0074 | Skip pending artwork in modal keyboard navigation                                   | [gk-0074.md](../work/gk-0074.md) |
| gk-0094 | Measure action buttons in layout space                                              | [gk-0094.md](../work/gk-0094.md) |
| gk-0098 | Animate a HUD disc's pressed face from a sprite strip                               | [gk-0098.md](../work/gk-0098.md) |
| gk-0099 | Give the modal header a start slot for caller status                                | [gk-0099.md](../work/gk-0099.md) |
| gk-0100 | Centre a two-action footer as one group                                             | [gk-0100.md](../work/gk-0100.md) |
| gk-0101 | Keep action group focus in screen order                                             | [gk-0101.md](../work/gk-0101.md) |
| gk-0102 | Pin a footer action to its own edge                                                 | [gk-0102.md](../work/gk-0102.md) |
| gk-0106 | Report live renderer graphics status                                                | [gk-0106.md](../work/gk-0106.md) |
| gk-0107 | Reveal manual graphics diagnostics in scrollable Settings                           | [gk-0107.md](../work/gk-0107.md) |
| gk-0114 | Copy graphics diagnostics without a success message                                 | [gk-0114.md](../work/gk-0114.md) |
| gk-0115 | Recognize PowerVR D-Series DXT graphics                                             | [gk-0115.md](../work/gk-0115.md) |
| gk-0116 | Share spacing for form rows and dividers                                            | [gk-0116.md](../work/gk-0116.md) |
| gk-0117 | Share the form icon-to-text gap                                                     | [gk-0117.md](../work/gk-0117.md) |
| gk-0118 | Share visible divider clearance                                                     | [gk-0118.md](../work/gk-0118.md) |
| gk-0119 | Center measured value stacks per form row                                           | [gk-0119.md](../work/gk-0119.md) |
| gk-0120 | Fill rows within action stacks by content minima                                    | [gk-0120.md](../work/gk-0120.md) |
| gk-0121 | Center unprojected modal footer actions                                             | [gk-0121.md](../work/gk-0121.md) |
| gk-0122 | Paint standard controls from owned presses                                          | [gk-0122.md](../work/gk-0122.md) |
| gk-0123 | Paint semantic foreground presses                                                   | [gk-0123.md](../work/gk-0123.md) |
| gk-0125 | Hide standard focus rings during presses and pointer input                          | [gk-0125.md](../work/gk-0125.md) |
| gk-0128 | Hide HUD disc and crash action focus rings during presses and pointer input         | [gk-0128.md](../work/gk-0128.md) |
| gk-0135 | Share the UI focus selector and whole-unit validator                                | [gk-0135.md](../work/gk-0135.md) |
| gk-0139 | Retire form row gap and tidy public API names                                       | [gk-0139.md](../work/gk-0139.md) |
