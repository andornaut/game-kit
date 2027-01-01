# Input and UI controls

Wire foreground input and compose controls with game-owned actions, layout tokens and art.

[Reference](README.md)

## Foreground input

Use `bindForegroundInput(options, document)` from `runtime/web/input/dom/foregroundInput` to
give the active page, modal, recovery panel or crash screen one input owner. Bind it before
game-level capture handlers. Register each page with its current action resolver and remove
its registration on exit. Pass the router to `createModalLayer(root, foregroundInput)` and to
loading failure and crash options. The router replaces a game's own key and secondary-button
handlers for those surfaces.

Arrows, WASD and HJKL move focus. A focused `role="slider"` keeps its horizontal keys, ArrowLeft and ArrowRight and the A, H, D and L positions (`KeyboardEvent.code`), and up and down keys move focus off it. Enter, Space, E and F invoke the focused eligible action. Each activation shows the [keyboard press cue](#standard-game-buttons).
Editors, composition, native controls and keys explicitly reserved by the surface keep their own
handling. Editors are text fields, selects, `[role="textbox"]` and editable content, where the
nearest element with a `contenteditable` attribute decides, as in `TEXT_ENTRY_RULES`: a control in
a `contenteditable="false"` island inside editable content takes keys and secondary presses. Supply `preserveKey` where a control owns directional movement. Escape uses the top
surface's eligible Skip or dismissal. The game supplies the fallback and eligibility rules.

A held focus-move key (an arrow, WASD, HJKL, or Tab and Shift+Tab in a surface with `tabTargets`) moves the focus again on each auto-repeat. The router routes every repeat as a fresh press: the top surface, its readiness and guard, editors, native controls and `preserveKey` decide each one, and the step keeps the surface's targets, order and wrap. A repeat that reaches a slider's horizontal key adjusts the slider, and a key held while a surface opens moves its focus. A page leaves Tab and its repeats to the browser. Activation keys (Enter, Space, E, F and classified aliases) and Escape act once per press and consume their repeats. No option turns repeats off.

Pass `classifySemanticKey` to replace the default logical press aliases. The callback receives the physical key `code`, logical `key` and whether `shiftKey` is pressed. It returns `"press"` for an alias or `undefined`. For example, `({ code }) => code === "KeyE" || code === "KeyF" ? "press" : undefined` follows physical keys across keyboard layouts. Classified aliases activate once on admitted keydown and can use Shift. Enter, Space, Tab, arrows and Escape keep their built-in handling. A classified physical alias takes precedence over a printable letter shortcut. Editing and composition keep their existing handling.

For a game's own directional navigation, such as a grid of home-screen items, read the key with `runtime/ui/focusKeys` `foregroundDirection(event.code)` and step with `stepGridFocus(rowLengths, direction, focus)`. See [integration contracts](integration-contracts.md#display-and-controls).

A surface can provide `resolveKey(target)` for keyboard confirmation. Otherwise the router uses `resolve`. When `resolveKey` is supplied, a missing action ends that lookup. Secondary pointers still use `resolve`. A Settings page can register its common dialog once and use its existing nearest-root resolver and guard for the focused control. Keep caller-owned keys with `preserveKey`.

Secondary pointer activation resolves the current action on guarded release. Drag, cancellation,
surface changes and loss of availability prevent activation. Context-menu suppression is scoped
to the gesture. With the router omitted, existing modal and recovery bindings retain their defaults.

## Text selection

Load `runtime/web/ui/dom/textSelection.css` on every game page so noneditable text, such as labels, counters and the HUD, cannot be selected, including by a mobile long press, which also shows no callout. It sets `user-select: none` and `-webkit-touch-callout: none` on the root, which every element left at `auto` follows, and gives `input`, `textarea` and editable content (`:read-write`) back native selection and the callout, read-only copy fields included. A component that sets its own value keeps it for its subtree, as the crash screen's selectable report does. Every rule has zero specificity.

Load it before the first paint, so the pre-script loading screen is covered too: `@import` it at the top of the stylesheet the page's `index.html` links in its head.

```css
/* The game's head stylesheet. */
@import "@andornaut/game-kit/runtime/web/ui/dom/textSelection.css";
```

## Shortcut key admission

`runtime/input/shortcutKeys` decides whether a key is free for a game shortcut. It reads events and targets by duck typing, so it runs in any environment and admits a missing, window, document or plain-object target. The foreground router uses it for its own admission.

`admitsShortcutEvent(options, event)` reads only the event. Composition (`isComposing`), Alt, Ctrl and Meta always reject. `defaultPrevented` and `keyCode229` (`"admit" | "reject"`) default to `"reject"`. `repeat` defaults to `"admit"`. `shift` is `"admit"` (the default), `"reject"` or `"tab"`, which admits Shift only with the Tab key. A pointer event has no key, so `"tab"` rejects Shift on it.

`admitsShortcutTarget(options, event)` reads `event.target` and `event.code` or `event.key`. Each `ShortcutTargetRule` is a `selector` matched by the target's `closest()`, or by its `matches()` alone with `self: true`, and optional `keys(event)` that limits the rule to the keys the control owns. With `except`, the element the selector matched does not own the keys when it also matches `except`, so with `closest()` the nearest match decides. Any matching rule rejects. `rules` defaults to `TEXT_ENTRY_RULES`: every key in a text field or select (`input, select, textarea`), and in editable content, `{ except: '[contenteditable="false"]', selector: "[contenteditable]" }`, so a `contenteditable="false"` island inside editable content, and anything in it, admits keys. `TEXT_ENTRY_SELECTOR` (`input, select, textarea, [contenteditable]:not([contenteditable="false"])`) remains for rules of a game's own; matched by `closest()`, it also covers such an island. `contentEditable: "reject"` (the default) also rejects a target whose `isContentEditable` is true, which covers a `designMode` document. `activators: "reject"` also rejects every key in or inside an `ACTIVATOR_SELECTOR` control (`a[href], button, [role="button"]`), with the default rules or the caller's. Its default is `"admit"`. `admitsShortcutKey(options, event)` applies both halves.

Rules express each control policy. For example, `{ keys: ({ code }) => code === "ArrowLeft" || code === "ArrowRight", selector: 'input[type="range" i], [role="slider"]', self: true }` leaves horizontal adjustment to a slider and admits vertical keys, `{ keys: ({ code }) => code === "Enter" || code === "Space", selector: "button" }` leaves confirmation to a native button, and `activators: "reject"` leaves every key to an activator. A rule for `dialog[open]` leaves keys to an open native dialog.

## Held gameplay keys

`createHeldKeys(options)` from `runtime/input/heldKeys` keeps the gameplay keys a player holds, such as movement, by `KeyboardEvent.code`. `codes` names the keys, `admission` is the [shortcut admission](#shortcut-key-admission) (`admitsShortcutKey` options, default `{}`) and `accepts(event)` is the caller's own, such as its modal input gate and a bare play target. `down(event)` prevents the default of an admitted gameplay key and holds it unless it is an auto-repeat, so a repeat never revives a key a clear released. It returns whether it newly held the key, and `press(event)`, when given, is called with that key down after its default is prevented, for an action that runs once per press, such as firing on a key that also stays held. `up(event)` releases the key whatever its target, `clear()` releases every key, `focus(target)` releases each held key the target owns under `focusAdmission`, a target half (`ShortcutTargetOptions`) that defaults to the admission's (every key in text entry by default, every key on a button with `activators: "reject"`), and `has(code)` and the live `held` set read them. An auto-repeat of a held key continues its press: it is read against `focusAdmission`'s target half, so its default is prevented wherever the key stayed held. It needs no DOM.

The two target rules differ when a key the player holds should survive a focus move that a fresh press there would not belong to the game. `admission: { activators: "reject" }` with `focusAdmission: {}` keeps held movement keys while the focus moves to a button, such as by Tab, and releases them in text entry, while a key pressed on the focused button stays the button's: it activates the button and is not held. Focus repeat on pages and dialogs (the foreground router) acts only while a surface is open, when the modal input gate passed as `accepts` or `subscribe` has already released the held keys, so the two never share a press.

`bindHeldKeys(context, held)` from `runtime/web/input/dom/heldKeys` binds it to a page: key down and up on `context.keys` (default `context.view`, the window), `focus` on every `focusin` in the document, and `clear` on the window's blur, on a hidden page or `pagehide` (`watchPageHideSignals`) and on each change `context.subscribe(invalidate)` reports, such as the modal input gate's. `context.press(event)` is called with each key down that `down` newly holds, for a page action on the first press, such as a mode switch or a Use request. The returned removal also clears the keys. Read `held` from the game loop.

```ts
const keys = createHeldKeys({
  accepts: () => gate.accepts() && !playCovered(),
  admission: { activators: "reject", keyCode229: "admit" },
  codes: MOVE_KEYS,
  focusAdmission: {},
  press: (event) => {
    if (event.code === "Space") {
      fire();
    }
  },
});
const unbind = bindHeldKeys(
  { subscribe: (invalidate) => gate.subscribe(invalidate), view: window },
  keys,
);
```

## Dialog-subtree isolation

`runtime/web/ui/dom/modalLayer` accepts `ModalOptions.isolation: "dialog"` to keep only the top dialog subtree interactive. Omission or `"layer"` retains the existing containing-layer behaviour. Strict mode also keeps its `live` elements interactive, after the dialog's controls in the focus order. Each must be a distinct element under the root, outside the dialog and not holding it, the backdrop, another live element or a card below, else `open` throws `RangeError`. `open` copies the list. A live element the game detaches, hides or makes inert takes no input. Optional `backdrop` names the exact element allowed to receive pointer actions outside the dialog. Its other descendants are not allowed. The caller retains the original outside-dismissal callback and mandatory-choice policy.

Strict mode keeps the dialog's ancestor paths live and makes their other branches inert. It does not move, hide, style or dim the underlying UI. Only manager-owned inert marks are restored. Nested close and focus restoration retain the existing stack. Owned-root capture guards block outside pointer and activation events, while a child-list observer updates inert branches for inserted controls. Keyboard focus and mapped actions stay within the top dialog, including close keys when no close callback exists. The focus order skips controls in a `data-ui-pending` subtree until the marker is cleared.

Handled action keys stop before later listeners on the same root. After focus falls to a neutral document target, Tab and the mapped arrow keys recover focus inside the valid top strict dialog. Forward and reverse navigation start at the first and last eligible controls, respectively. Neutral activation and close keys remain contained. Unmapped editing keys and legacy-mode handling remain unchanged.

Configure and create the manager before delegated action listeners on its root. It cannot suppress an earlier listener on that root or an ancestor capture listener. Keep caller world/Phaser input scopes and cross-modal gesture guards. Dimming, visible layout, allowed navigation and actual backdrop selection remain caller-owned. Invalid strict configurations fail before stack, focus or inert changes.

## Standard game buttons

Import `createButton(document, options)` from `@andornaut/game-kit/runtime/web/ui/dom/button` and load the existing `controls.css`. The returned view owns one stable native button, an optional skin face and a content slot. Text supplies its name. Icon-only content requires a name and accepts a decorative noninteractive element. Update content with `setContent` and presentation with `refresh`. Use `dispose` before releasing the view.

Use `{ kind: "compound", children }` when separately placed DOM nodes form one button. Pass noninteractive elements or text nodes whose visible content gives the button a native accessible name. Mark decorative descendants as such. `refresh()` keeps the same nodes and focus. Use `setContent` to replace the subtree explicitly.

If a spatial input root already owns pointer release, use `admitNativeClick(event, element)` to admit the button's remaining native clicks without adding a second activation listener. Returning `false` consumes the click before activation or refusal. Admitted clicks recheck action identity and availability. Holds and semantic foreground actions use their existing admission paths.

Place the native button in the caller's existing root action registry. Resolve the view through `holdAction()` and use the existing `bindHoldActions` on that root. In pointer-release mode return the same action from the physical resolver. Route click capture through the existing readiness and modal guards. Return `null` from `getAction` while a caller guard blocks activation. Keep only the renderer's native click handler on the button. Supply the current callback and change action identity when reusing a button for another logical action. A hold uses the normal callback unless the caller supplies a hold override.

Set `pressFeedback: "owned"` on a button or form row to let its existing pointer and foreground routers drive the Kit's `data-ui-pressed` paint. Return `view.holdAction()` and `view.foregroundAction()` from the existing resolvers so the routers get the feedback along with the action identity. Both hold activation modes show the cue on admitted pointerdown. The native-click mode still uses the browser click for a short tap. A click by itself, including an accessibility click or a retargeted compatibility click, does not start the cue. The pointer cue clears when the pointer leaves the control (in pointer-release mode, when `resolvePointer` no longer returns its action), moves past the rule's slop, is cancelled or loses capture, before or after a hold fires, and a release away from the control activates nothing. It does not return when the pointer comes back during the same press. For an existing semantic foreground descriptor, forward only `beginPressFeedback` from the current view's `foregroundAction()`, when present, and keep the descriptor's own identity and activation callback. The router paints that admitted action and invokes its semantic callback once on keydown, including for Space.

**Keyboard press cue.** Every keyboard activation shows the same pressed state a pointer press does (`data-ui-pressed`, the standard press dip), never an outline or ring: Enter, Space, E, F and classified aliases, on every action with `beginPressFeedback`. Kit buttons, close buttons, form rows, HUD discs and pager steps built with owned feedback supply it, so the action root's controls show it with no game code. The router paints the admitted action on keydown. Native Enter still activates on keydown and native Space on release; E, F, aliases and non-native actions activate on keydown. Once a press activates, its cue stays up until the keyup and for at least `KEY_PRESS_CUE_MS` (100) from the paint, also when the action moves the focus, covers the surface or changes readiness, so a quick key or an action that opens a modal still shows it. A press that ends before it activates (focus loss, a readiness or scope change, a stale native Space release, or a Space held past the cue time and then invalidated) clears at once. Window blur, a hidden page and router disposal end every cue at once. Reduced motion keeps the cue, as it does for a pointer press, and only stops a HUD disc's pressed strip animation. Tests with fake timers advance `KEY_PRESS_CUE_MS` after the keyup before they expect the cue gone.

For opted-in controls, use `[data-ui-pressed]` in the skin and scope any native press styling to `button:active:not([data-ui-press-feedback="owned"])`. Keep focus-visible and toggle styles separate. If the pointer-release root already drives `setPressed` in `onPressChange`, use one paint path per opted-in control. The callback and manual setter remain available for existing callers.

Keep the existing scope and readiness notifications. Call the hold binding's `cancel()` and the foreground binding's `refresh()` when application-owned scope or readiness changes outside the routers. Call the view's `refresh()` after a control's action or availability changes, and `dispose()` before removing it. A control that becomes unready or changes identity loses its cue without acquiring one for the new action. Registered foreground surfaces also clear covered keys on registration and removal.

Keep the game's skin, size tokens, labels and navigation callbacks in the caller.
Managed layout centres a content slot inside the padded face. Use the
[button frame helpers](integration-contracts.md#html-ui) to account for
skin insets and rendered borders. Use `appearance.layout: "caller"` when a
control needs independently snapped or authored positions, such as a bitmap
key numeral and label with separate ink anchors. The standard button retains
native activation and focus and can drive the shared press feedback.

Native disabled controls, focusable unavailable controls with a reason,
selected styling, toggle semantics and momentary press feedback remain distinct.
Use separate native form and continuous input paths for submit, steering, drag,
sliders and editing.

**Refused.** Return `{ kind: "refused" }` as the availability from `getState` for an option the player can reach but not take, such as a choice card they cannot afford. The button stays enabled, focusable and in the Tab order, with no description or reason, and is `aria-disabled="true"`, which the kit sets on every refresh while the state holds. Style it on `[aria-disabled="true"]`. Pointer refusal and unavailable set the same attribute, and the kit's theme, frame and HUD disc stylesheets already draw it as disabled. Enter, Space and pointer presses and holds under a current action play `refusal`, a `ButtonRefusal`. With `{ cue, reducedMotion }`, the button calls `refuse` from `refusalCue` and leaves a cue already playing there to finish. With `{ refuse, reducedMotion }`, it calls the game's `refuse(reducedMotion, control)` in its place, with `reducedMotion()` read at that refusal and the refused button, as the pager's `refusal` does (`PagerRefusal` is `ButtonRefusal`). `refuseButton(refusal, control)` plays a refusal the same way on any control. `ButtonRefusal<Control>` takes the refused element's type, `HTMLButtonElement` by default. Without `refusal` a refused press does nothing. Keyboard focus keeps its ring on the refused button. Form rows and HUD discs take the same state and option. Pointer refusal, unavailable and every other state are unchanged.

```ts
const card = createButton(document, {
  appearance: { className: "choice-option", layout: "caller" },
  content: { kind: "icon", name: cardName },
  getAction: () => ({ activate: () => choose(index) }),
  getState: () => ({ availability: { kind: entry.enabled ? "available" : "refused" } }),
  // playRefusal(reducedMotion, control)
  refusal: { reducedMotion: () => settings.reducedMotion, refuse: playRefusal },
  rule: HOLD_RULE,
});
```

The loading-failure presenter keeps its asset-independent inline fallback and adds the [focus ring](#action-groups-and-ui-theme) on keyboard focus when the browser exposes the necessary focus and forced-colors features. A press fills Retry from the pressed slots over focus. Native focus remains visible on the fallback path. Retry still uses its existing single-flight and input guards.

## Game action root

`createActionRoot(context, root)` from `runtime/web/ui/dom/actionRoot` is the one binding every discrete control under a game UI root goes through. It installs `bindHoldActions` and `guardClicks` on `root`, keeps the action registry, and builds kit controls already bound to it. Use it in place of a game's own registry, hold adapter and button factories.

**Ownership by ancestry.** A bound control belongs, at each press, to the nearest live action root above it in the DOM, or to the root that shared a scope around it (`share`). That root dispatches its holds and keys with its own `holdMs` and slop, admits it (`current`, its gate and every root above it) and guards its native clicks, whichever root made the binding and whether any did. A control built or bound by one root and moved under another follows the root it now sits under. The root that made a binding ends it on `dispose()`; a root-free binding lasts until its disposer, so the roots above it can be disposed and rebuilt around it. With no live root above it, a root's binding never acts, and a root-free binding acts on its own under the Kit's hold rule (below).

**Root-free binding.** A game that builds views before their roots exist binds their controls without a root: `bindAction(action, element)` takes a `RootAction` as `bind` does, `bindActionView(view)` or `bindActionView({ pointer }, view)` registers a kit view as `bindView` does, and `bindHoldAction` is the root-free `HoldActionBinding` (`click: "element"`). Create the roots afterwards around the controls, in any order; each press finds the owner. An element takes one binding, root-free or from any root.

A root-free binding with no live root above it at a press acts on its own: native clicks and keys, and holds through one `bindHoldActions` dispatcher per document, on its document element, so every discrete control holds whether or not a root is above it. Its rule is the Kit's, `DEFAULT_HOLD_MS` (500) within `DEFAULT_SLOP_PX` (10 CSS px), unless the binding names its own in the context-first `RootFreeHold` (`{ holdMs?, slopPx?(element) }`, as `ActionRootContext` takes them): `bindAction({ holdMs, slopPx }, action, element)`, `bindActionView({ holdMs, pointer, slopPx }, view)` or `bindHoldAction({ holdMs, slopPx }, action)`. A negative or nonfinite `holdMs` throws a `RangeError`. With a live root above it, that root's rule, admission and guard apply and the root-free dispatcher takes no part in the press, so a press holds once. A root that refuses its presses, such as a crashed game's, does not reach a root-free control outside it. The disposer ends its hold with its binding.

`context` supplies the game's values and admission:

- `holdMs`, the hold duration for every discrete control (500 in every game), and `slopPx(element)`, the hold slop in client CSS px at the pressed element, read at each press.
- `current(element)`, whether the element may act now: readiness, the current view, and any other caller admission. Every root above an element, nested roots included, must admit it, along with its `guard.gate.accepts()`. Controls inside `[hidden]` or `[inert]` never act.
- `guard`, the `PressGuard` for clicks, holds and the foreground surface. `holdGuard` replaces it for holds only, where the game admits a pointer contact before a hold may start.
- `subscribe(invalidate)` reports scope and readiness changes. The root cancels its pending press on each one, on a hidden page and on `pagehide`. `cancel()` does the same for a change the root was not told about.
- `beforeHold(element)` runs as a hold fires, before its action, for example to end a scene's own press.
- `pointerRelease` makes the root own short releases as well as holds (`activation: "pointer-release"`). Its `resolvePointer(event)` returns the bound element, `null` to refuse, or `undefined` to hit-test the pointer's point. The nearest bound element there with its own `resolvePointer` maps that point to a bound descendant. `pointerTarget` and `onPressChange(element | null)` pass through. In this mode the root's click listeners answer only pointerless clicks. `allowNonPrimaryTouch` passes through in both modes.
- `discrete`, the selector `assertBound` audits, defaults to `DISCRETE_CONTROLS`: buttons, button-like and checkable inputs, the button, checkbox, radio and switch roles, and `[data-action]`.

The returned root has these members:

- `button`, `closeButton`, `formRow`, `hudDisc` and `pager` take the kit factory's options without `rule` and build that control on the root's document. Each reads its slop at its own element, paints owned press feedback unless `pressFeedback: "manual"`, and gets the caller's `getAction` (a pager, its `active`) only while the root admits it. On every factory but `pager`, `pointer: "caller"` leaves a control's pointer taps and holds to the caller's own gesture; keys still reach it. The owning root takes no hold on a caller-owned kit view and consumes its pointer clicks (nonzero `detail`) in document capture before the view's handler, so only the caller's gesture acts on a tap; keyboard and scripted clicks still reach the view. The view's `dispose()` also unbinds it.
- `bind(action, element)` binds a caller `RootAction` on an element that is not a kit control and returns its disposer. The action has `activate`, `available`, an optional `hold` override, `identity` (the binding by default), `ownAriaDisabled`, `beginPressFeedback` and `pointer`. The root answers its native clicks unless `click: "element"` says the element's own listener does. Only the nearest bound control acts on a click: a binding never answers a click whose target is inside a bound control nested in its element (bound in any root), so a keyboard, scripted or pointer click on Previous inside a bound dialogue panel activates Previous alone. `hitTarget: "self"` ignores presses on descendants, and `admitClick(event)` can refuse any other click before it activates. An element takes one binding, in any root.
- `bindView(view)` registers a kit view created elsewhere, such as a close control, keeping its native click handler. `bindView({ pointer: "caller" }, view)` leaves its pointer taps and holds to the caller's own gesture, such as a scene that reads presses on the view, as the factories' `pointer: "caller"` does. Its keys stay the view's own action, with its refusal and press cue. `bindHoldAction` is the `HoldActionBinding` for `LoadingFailureContext`, `CrashScreenOptions` and `GraphicsStatusOptions`; it binds with `click: "element"`.
- Late binding admits as the root-built factories do. A native click on an element whose own listener answers it (`bindView`, `bindActionView`, either `bindHoldAction` and `click: "element"`) passes the owning root's admission (`current`, every root's gate, `[hidden]` and `[inert]`) in document capture before that listener runs. The root that made a binding also refuses its clicks while no live root is above the element. A refused click is consumed (`preventDefault` and `stopImmediatePropagation`). The disposer returns the element to its own listener alone.
- `resolveHold(target)` and `resolveForeground(target)` return the current descriptors with the root's rule and admission. Pass `resolveForeground` and `guard` to the `ForegroundSurface` that covers the root. A native button's foreground action is `native`, so Enter and Space go through the browser's native button activation, which fires the click the root answers, as the [keyboard press cue](#standard-game-buttons) describes. Do not override `resolveForeground` to activate Space on keydown. Tests expect the action after Space's keyup, and since a synthetic key event runs no default activation, they dispatch the click themselves (`button.click()`) at that point.
- `assertBound(subtree = root)` throws unless every discrete control in the subtree, attached or not, has an action binding, from any root or root-free. A checkbox or radio counts through its bound `label`. Call it from tests after building each view as the guard against controls that bypass the root.
- `share(scope)` lets a scope inside a nested root belong to this root, and the controls in it with it. `actionRootOf(element)` returns the live root that owns an element by ancestry, as a press finds it.
- `dispose()` removes the listeners and every binding. A disposed root's factories, `bind` and `bindView` throw, the factories before they build a view. A nested root keeps its own until its owner disposes it.

**Click guard.** The root's `guardClicks(context.guard, root)` is the click guard of its whole subtree, root-built, bound and late-bound controls alike, and its hold dispatcher is the only one for those controls. It replaces a game's own `guardClicks`, a native input guard that composes it, and any hold adapter on the root or inside it: remove those rather than stacking them, since a second hold dispatcher fires a hold twice and a second click guard follows each press again. Pass the game's admission as `current` and `guard`, a contact admission as `holdGuard`, and a press the game must end as a hold fires as `beforeHold`. Game gestures that are not discrete actions, such as drags, keep their own pointer listeners. A nested root guards its subtree with its own gate in addition to the roots above it, which is the admission rule, not a second guard of the same gate.

Touch compatibility events retain the original gesture's guard across action roots and modal
changes. The root ancestry is read at pointerdown, including roots created detached and attached
before use. If an original guard invalidates or its root is removed, the compatibility sequence
cannot activate a newly exposed control. Keep the game's scope and readiness subscriptions. Remove
any duplicate touch-release compatibility guard after checking the consumer's native input routes.

```ts
const actions = createActionRoot(
  {
    current: (element) => ready() && inCurrentView(element),
    guard: { gate: scope.gate },
    holdMs: ACTION_HOLD_MS,
    slopPx: (element) => DRAG_THRESHOLD * readUnit(element),
  },
  layer,
);
const play = actions.button({
  appearance: { className: "game-button", layout: "caller" },
  content: { kind: "text", label: "Play" },
  getAction: () => ({ activate: startGame }),
});
```

## Action groups and UI theme

`runtime/ui/actionGroup` lays out a group of action faces and owns the spacing between them. `arrangeActions(context, items)` takes each face's outer ink bounds in whole game units with the lip included, from the game's size data or measured labels plus padding. Fitting uses full font sizes. A row that does not fit `width` stacks, and a stack wider than `width` throws `RangeError`. Hidden items keep their identity, take no space and do not count. Secondary actions keep the caller's order and at most one visible primary goes last, rightmost in a row and at the bottom of a stack. A sole visible action is centred. Results stay in the caller's order with each visible action's `face`, `press`, `outset` and visual `order`.

- **Gaps.** `gap` is `"standard"` (`BUTTON_GAP` across, `STACK_BUTTON_GAP` stacked), `"small"` (`SMALL_BUTTON_GAP` both ways) or a named override `{ name, row, stack }` for an exempt layout. Action gaps are separate from layout tree `gap` and `padding`.
- **Press areas.** `press` is the hit rule (default `HIT_RULE`, its margin rounded up and grown to `minTarget`) or `{ margin }`. Toward a neighbour an outset is clamped to its share of the space between the faces, so press areas meet without overlap and never change layout. A clamped press area can be smaller than `minTarget`. With `pressOverlap: "nearest"` each `press` keeps its full size and may overlap a neighbour's. `pressedAction(arrangement, point)` routes a press to the action whose face centre is nearest, the earlier in the caller's order on a tie (`hitAreas` `pressedArea`). Each `outset` is then the part of the press area where its face is nearest along the axis, cut at a whole unit, so the DOM group's hit testing routes the same way. Toward a footer's middle slot outsets clamp in both modes.
- **Whole units.** Every input and output is a whole unit. Where a length splits unevenly, the odd unit goes right or below. Centring puts it after the content and the later of two neighbours takes it of the space between them. `project: { x(edge), y(edge) }` maps edges to the caller's space, such as integer device pixels, and must be nondecreasing with whole results. Neighbours share projected edges. `origin` offsets the group.
- **Stacks.** Faces stretch to the widest face (`stackWidth: "content"`, the default) or the whole room (`"fill"`). `locked: true` keeps an art-locked face at its size, centred in the column.
- **Rows inside a stack.** Use `allocateActionRowWidths({ width, gap }, minima)` from `runtime/ui/actionGroup` when supplying measured action widths to a projected row. It fills the row after gaps, preserving minima and growing the smallest widths first. An `undefined` result leaves the existing fallback to the caller. For a DOM layout tree use `kind: "columns"` with `sizing: { mode: "fill" }` inside a bounded stack. The row grows from each child's max-content width within the stack width established by the parent or another row. It retains overflow for the existing fallback when the minima exceed the available width. Use `arrangeActionGrid` or DOM `arrangeGrid` with `cellWidth: "row-fill"` for a projected grid. Multi-button rows use the same allocator, and single buttons stay centered. Narrow grids still reduce their column count. Keep independent pagers outside those rows.
- **Footer.** `variant: "footer"` pins secondary actions from the left edge and the primary at the right edge, with an optional `middle` slot (such as a pager) centred in the room, each at least the row gap apart. Without a middle slot, a sole action is centred, and two actions are centred as one group the row gap apart, the primary on the right (the other first if neither is primary), as a group places them. Pass `align: "edges"` to keep two actions at the edges. The default is `"auto"`. Three or more actions, or any with a middle slot, stay at the edges. Pass `align: "centre"` to centre every visible action as one group the row gap apart at any count, secondary actions in the caller's order and the primary on the right; with a middle slot or a visible action edge it throws `RangeError`. A footer that does not fit stacks with the middle slot first. `align` outside a footer throws `RangeError`.
- **Footer edges.** A footer action takes `edge: "start" | "end"` (`ActionEdge`), such as Previous and Next: a `"start"` action sits from the left edge and an `"end"` action ends at the right edge, alone or together, at any count and whatever its role. Start actions run from the left in the caller's order and end actions end at the right in the caller's order. When any visible action has an edge the row takes the edge-pinned layout under `align` `"auto"` or `"edges"`: start actions, then unedged secondary actions, from the left, the middle slot centred, and an unedged primary before the end actions on the right, each at least the row gap apart. A sole action with an edge sits at its edge. A footer without a visible edge is placed as above. `order` and the stack fallback follow the same visual order: the middle slot first, then start actions, unedged secondary actions, the unedged primary and end actions, top to bottom. A hidden action's edge does not count. `edge` outside a footer, including a grid and a pager's parts, or an unknown value, throws `RangeError`.
- **Text.** `placeText(face, item)` receives each projected face and its result is returned as `text`. Without it text placement stays with the game.

`runtime/web/ui/dom/actionGroup` applies an arrangement in base px at `--ui-unit` with `actionGroup.css`. The game appends its action elements, such as `createButton` views, to `element` in any order. `arrange(context, actions)` takes `{ element, role, size, edge?, locked? }`, reads `element.hidden`, and places each direct child absolutely by its face. The group owns its children's order: each `arrange` and `arrangeGrid` puts the actions and a footer's middle slot in screen order, so keyboard focus follows what shows. A row runs left to right, a stack top to bottom with a footer's middle slot first, and a grid row by row. A footer's middle slot takes its place by position, after the actions that start before it. A hidden action follows the visible action before it in the caller's order, or comes first when none does. Only children out of order move: a group already in screen order is not mutated, other child nodes never move, and the child holding focus stays put while the others move around it, so it keeps focus and its focus ring. Moves use `moveBefore` where the browser has it, which keeps a moved element's state, and `insertBefore` otherwise. Classes and identities stay the game's. Each action's `::before` is its press area, outset by the arranged amounts, so the browser's hit test takes it as the action. A clipping ancestor clips outsets that reach past it. `measure(elements)` returns natural face sizes in whole base px, rounded up, at max-content, and `{ height: 0, width: 0 }` for an element without a layout box, such as a hidden one.

```ts
import { createActionGroup } from "@andornaut/game-kit/runtime/web/ui/dom/actionGroup";

const group = createActionGroup(document);
group.element.append(back.element, resume.element);
const [backSize, resumeSize] = group.measure([back.element, resume.element]);
group.arrange({ width: CARD_CONTENT_WIDTH }, [
  { element: back.element, role: "secondary", size: backSize! },
  { element: resume.element, role: "primary", size: resumeSize! },
]);
```

A hidden action needs no `size`, in the DOM and the pure arrangement alike, so the game neither measures it nor gives it a placeholder. The arrangements take `ArrangeAction` (DOM) and `ArrangeItem<K>` (pure), a `DomAction` or `ActionItem<K>` whose `size` may be left out; `DomAction` and `ActionItem<K>` keep `size` required, so a list of them passes unchanged and its sizes read directly. A modal frame's `parts.footer.actions` (and a modal card's parts) take `ArrangeAction`s too, so a footer passes a hidden action without a size. A hidden action's `size`, when given, may be zero, as `measure` gives a hidden element in a browser, so a list measured whole passes with its hidden actions; a shown action's size is at least 1 by 1. A shown action without one throws `RangeError`. `rowWidth(gap, widths)` from `runtime/ui/actionGroup` is a row's width, its faces plus the row gap between each pair (`gap` undefined is standard).

**Fitting to the room.** `bindActionGroupFit(options, group, actions)` measures and arranges a group in its room, the parent's width, and does it again on each window `resize`, each event named in `options.events` (such as the game's view scale event), each time the document's fonts finish loading (`document.fonts` `loadingdone`) and after a change in or over the group (`watchRefits`, below), until `dispose()`, which removes every listener it added. Bind once per group for the group's life and call `fit()` from the game's layout passes, rather than binding per pass. A group holds one live binding: a second throws until the first is disposed, and the group's `dispose()` disposes its binding. Call `fit()` after other changes to its room, such as a class that shows the group. `actions()` lists `FitAction`s (`{ element, role, edge?, locked?, measure?, size? }`) in the caller's order at each fit. Each shown face measures `measure` (the element by default, or a part such as its native button) at max-content, unless `size` gives it, and a hidden action is not measured; `measureFitActions(group, actions)` gives those sizes in the actions' order (`undefined` for a hidden one) without arranging. `fit()` returns the arrangement, or `undefined` with nothing changed while `shown()` is false, the parent has no layout box or a shown face measures empty.

**Refits.** `watchRefits(fit, subtree)` from the same module is the change trigger of `bindActionGroupFit` and `mountModalCard`, and of a game's own measured layout. It calls `fit` each time the document's fonts finish loading and after each change that can move the subtree's layout: an element in it, or the subtree or an ancestor, shown or hidden (the `hidden` attribute), a node added to or removed from it, its text changed, or the subtree added to the document. It returns its removal. One observer of the document delivers each batch of changes together and fits each watched subtree the batch touches once, outer subtrees before the subtrees inside them, then each outer one again, innermost first, after those inside it, so a card measures the groups arranged inside it. A font load fits every watched subtree in that order. The changes the fits make are dropped, so a refit never triggers another, and a subtree that is not in its document is not fitted. A fit's error is rethrown after the batch's other fits have run. Style and class changes are not watched: call `fit` after them. `watchRefits({ triggers: "fonts" }, fit, subtree)` fits on font loads alone, for a measured layout whose own renders rewrite its subtree, such as a map that draws its field on each render; call `fit` when it is shown. `triggers: "all"` is the default. `refitWithin(root)` fits every watched subtree in `root`, its own included and whatever its triggers, now and in the same order, such as after the game's view scale changes; changes not yet delivered join that batch.

- **Room.** `room: "content"` (the default) is the parent's content width, `"padding"` keeps the padding, and a function takes the room from the shown faces' sizes. Each is whole base px at the group's `--ui-unit`, rounded down. The parent's room is `layoutRoom` from `runtime/web/ui/dom/layoutSize`, read from its fractional layout width, so a parent sized to a face's whole units holds that face at a non-integer unit.
- **Width.** `width: "room"` (the default) makes the group the whole room wide, so a sole action or a pair centres in it. `"row"` makes it as wide as its row, at most the room, and the whole room with a middle slot or a shown footer edge. With `context()` forcing `axis: "row"` a `"row"` group is its row's width whatever the room. The group is never narrower than its widest face.
- **Context.** `context()` gives the rest of the arrangement context (`variant`, `align`, `gap`, `press`, `stackWidth`, `middle`) at each fit, and `grid()`, while it gives one, arranges as `arrangeGrid` at the room.
- **Wrapping and adjusting.** With `wrap: true` a shown face wider than the room takes the room across at the height its `measure` element has with the face held at that width, its label wrapping. `adjust(measured, room, heightAt)` returns the caller's `axis`, `gap` and `sizes` from the measured sizes (`undefined` for hidden actions), the room and `heightAt(index, width)`. `wrapFaces(group, room, faces)` from the same module is the same wrap for a caller that arranges a group itself at a room it knows: each face (`{ element, measure?, size? }`, `size` undefined while hidden) wider than `room` comes back `room` across at the height `group.measure` gives with the face held at that width, and every other face keeps its size. It measures through the view's `measure`, so a modal frame's `footer` measures before its first layout.

```ts
import {
  bindActionGroupFit,
  createActionGroup,
} from "@andornaut/game-kit/runtime/web/ui/dom/actionGroup";

// A card footer: as wide as its row, Previous and Next at the edges, refit on view scale.
const footer = createActionGroup(document);
footer.element.append(previousFace, closeFace, nextFace);
const fitting = bindActionGroupFit(
  {
    context: () => ({ press: { margin: 0 }, variant: "footer" }),
    events: [VIEW_SCALE_EVENT],
    width: "row",
    wrap: true,
  },
  footer,
  () => [
    { edge: "start", element: previousFace, measure: previous.element, role: "secondary" },
    { element: closeFace, measure: close.element, role: "secondary" },
    { edge: "end", element: nextFace, measure: next.element, role: "primary" },
  ],
);
fitting.fit();
```

**Projection in the DOM.** `arrange` and `arrangeGrid` also take the pure context's `project`, with `origin` the group's corner in the game's units (`origin` takes `project`), for a game that places its kit on its own pixel grid. The group then takes `data-ui-action-projected` and writes its box, each face, the middle slot and each press outset in whole CSS px between projected edges (`--ui-action-length: 1px`) instead of base px at `--ui-unit`, from the group's projected corner, `arrangement.group.x` and `.y`, where the game places the element. Neighbours share projected edges, so press areas still meet without overlap. Arranged without `project`, the group is in base px again.

**Grids.** `arrangeActionGrid(context, items)` lays actions out in rows of at most `columns`, such as two-column cards, with the same items, gaps, `press`, `pressOverlap`, `origin`, `project` and `placeText`. Cells share one width, either the widest face (`cellWidth: "content"`, the default) or the room split evenly (`"fill"`). `"row-fill"` splits the room across each row that holds more than one action (`allocateActionRowWidths`) and keeps a single action at its own width, centred. A `locked` face keeps its size, centred in its cell. Visible actions fill the rows in visual order with the primary last, rows the stacked gap apart and columns the row gap apart. A short last row is a centred row of its faces, so a sole action is centred. There is no start-aligned option. A grid that does not fit `width` at full size takes fewer columns, down to one, and a column wider than `width` throws `RangeError`. Press areas clamp toward every neighbour along and between rows, so they meet without overlap. The result has `axis: "grid"` and the `columns` and `rows` placed. `pressedAction` takes it as it takes a group's. The DOM group's `arrangeGrid(context, actions)` places it as `arrange` does.

**Press clamping between groups.** `separatePressAreas(members)` clamps the press areas of neighbouring members toward each other by the rule a group uses inside. Each takes its share of the space between two faces, the earlier (left or top) the lower half and the later the odd unit, so press areas from different groups, or from a group and a box that is its own press target (a form row), meet without overlap and need no stacking order or inset. Members are arrangements and boxes in one space (arrange each at its `origin`, with the same projection). A box keeps its area, and inside a member nothing changes, so `pressOverlap: "nearest"` keeps routing its own actions. Faces of two members that overlap, such as content scrolled under a footer, stay as they are. In the DOM, `createPressContext(root)` holds the members. Use `add(group)` (a view that wraps a group, such as a modal frame's `footer`, is that group) and `add(element)` for an element whose box is its press target, such as a form row. `apply()` measures each shown member's layout position under `root` in whole base px at its `--ui-unit`, its box as drawn in the page frame's axes (unturned in a turned frame) less the CSS `translate` of the member and of each ancestor below `root`, so a refusal shake or press shift that is playing moves no clamp, and writes each group's clamped outsets. A member group's `arrange` and `arrangeGrid` apply it again. Apply after anything else moves a member, such as a frame's `layout`. `remove(member)` restores a group's own outsets. With projected groups, `apply()` measures nothing. The members are in the projection's space, each group as arranged and each element at its placed form row box (a placed list's row), and every group must be projected with the same projection (`RangeError` otherwise).

```ts
import {
  createActionGroup,
  createPressContext,
} from "@andornaut/game-kit/runtime/web/ui/dom/actionGroup";

const menu = createActionGroup(document);
menu.element.append(achievements, settings, cheats, home, resume);
menu.arrangeGrid({ cellWidth: "fill", columns: 2, width: CARD_CONTENT_WIDTH }, [
  ...[achievements, settings, cheats, home].map((element) => ({
    element,
    role: "secondary" as const,
    size: TEXT_BUTTON_SIZE,
  })),
  { element: resume, locked: true, role: "primary", size: resumeSize },
]);

const presses = createPressContext(frame.card);
presses.add(unlocks);
presses.add(invincibility.element);
presses.add(frame.footer);
frame.layout(context, parts);
presses.apply();
```

`runtime/ui/uiTheme` and `runtime/web/ui/dom/uiTheme` with `uiTheme.css` supply the theme. `setUiColours(colours, root)` writes role-named colour slots (`cardFace`, `frame`, `textPrimary`, `textSecondary`, `accent` and the button face and text states) from `0xRRGGBB` numbers or `#rrggbb`/`#rrggbbaa` strings as `--ui-colour-<role>` and marks `root` with `data-ui-theme`. Inside it, standard button faces take the idle, primary, selected, pressed and disabled slots (a HUD disc's face only their text colours). Keyboard focus shows as the focus ring. Press and selection change only fill and text colour. `--ui-button-press-dip` (base px, default 0) moves a pressed face and a disabled face never dips. Forced colours use `ButtonFace` idle, `SelectedItem` and `SelectedItemText` selected (`Highlight` where the browser lacks them), `ButtonText` and `ButtonFace` swapped pressed, and `GrayText` disabled. `setTextRoles(roles, root)` writes `{ size, lineHeight, weight }` in base px for the `ui-text-body`, `ui-text-heading`, `ui-text-label` and `ui-text-supporting` classes. `setGameTextRoles(roles, root)` writes a game's own roles beyond those four, by lower camelCase name (`dialogueName` writes `--ui-text-dialogue-name-size` and so on), and refuses a kit role's name. `setTextRole(role, element)` gives an element one role, a kit role's class or, for a game role, the `ui-text-role` class with references to its lengths, so a change on the root reaches every element of it. A game role inherits its colour. `ui-button-reset` removes user-agent button styling. Every rule in `uiTheme.css` has zero specificity, so a game's component classes always win, and the stylesheet holds no colour literals.

**Focus ring.** Kit controls follow the shared [controls and input policy](https://github.com/andornaut/games-workspace/blob/8442c6ceae710a9c74614af607596ef1f83dc57f/docs/design/game-policies.md#controls-and-input): an outline or ring means keyboard focus and nothing else.

- **Hosts.** Every Kit control draws the ring on `:focus-visible` and on no other state: standard, icon, primary and framed buttons and form rows (on the face, the button itself where it is its face), the close button, HUD discs and the navigation entry (on the disc's button, drawn by `hudDisc.css`, so `--ui-hud-disc-opacity` can fade the face without fading the ring), pager buttons, slider rows, the crash screen's buttons and details summary, Retry on the loading failure card and the graphics status copy action.
- **Bands.** The ring is up to three bands outside the control's edge, from the edge out, drawn as spread shadows on the host's `::after`. It follows the host's border radius (a rectangle, a round or rounded-square close face, a circle round a disc), takes no layout space and adds to the host's own shadows. Each band is `--ui-focus-ring-<n>-colour` and `--ui-focus-ring-<n>-width` (base px at `--ui-unit`, `n` 1 to 3).
- **Defaults.** The theme root defaults to one band of 2 logical px (`FOCUS_RING_WIDTH`), using `focusRing`, then `textPrimary`, then `Highlight`. Bands 2 and 3 are empty. Use a single colour that stays visible against the control and its surroundings. Use 1 logical px only where compact spacing requires it and the ring remains easy to see at the smallest supported scale. Add a dark edge only where light or variable artwork needs the contrast.
- **Setting bands.** `setFocusRing(bands, root)` writes all three slots from `{ colour, width }` bands (`focusRingProperties` in `runtime/ui/uiTheme`). No bands, more than three, a width that is not finite and positive or a malformed colour throws `RangeError`.
- **Edges.** A host with a border of its own sets `--ui-focus-ring-edge` (its border width, a single length, default `0px`) on itself so the ring starts outside it, as the crash buttons do. A border whose width differs by side sets `--ui-focus-ring-edge-top`, `-right`, `-bottom` and `-left` instead, each defaulting to `--ui-focus-ring-edge`, as a face that is a button frame does. A sprite face drawn as a nine-slice border sets each side to that side's whole-pixel slice width (`slice(edge)` in `runtime/web/ui/dom/viewUnits`), so the ring sits on the sprite's edge. A visible face smaller than its host, such as tile art inside a larger press box, sets each side to the negative of the face's offset from the host's edge (`--ui-focus-ring-edge-top: -6px`), so the ring follows the face outside it, and inside it under the inset ring. The ring keeps the host's border radius on every side.
- **Forced colours and modal cards.** Forced colours draw the ring's whole depth as a `Highlight` outline. A modal card that holds the focus itself draws the whole depth inside its edge in band 1's colour, as an outline.
- **Other states.** Keyboard focus changes nothing else by default: standard faces, text and icon opacity stay unchanged, and HUD discs keep their own optional focus artwork. Pointer, touch and a freshly loaded screen show no ring: a script's focus goes through `focusTarget`, and a screen's default control through `focusDefault`, which on a touch device (`(pointer: coarse)`) focuses nothing before a key, and in a modal card focuses the card itself (see [integration contracts](integration-contracts.md)). Pressed, held, active and selected states never draw an outline, border ring or ring-shaped shadow: a press shows by the press dip or face fill, text or icon colour, and a selection by fill, text or icon colour. Ordinary borders present in every state stay.
- **Clipping.** The ring uses each host's `::after`, and a host that clips its overflow clips the ring, so a game skin keeps both free on Kit controls. A scroller or other ancestor that clips its overflow cuts a ring drawn outside a control at its edge. Give a scroller [ring room](#scrollers) to keep the outside ring, or mark it with `setFocusRingInset(true, scroller)` (`FOCUS_RING_INSET_ATTRIBUTE`, `data-ui-focus-ring-inset`, from `runtime/ui/uiTheme`). Every Kit ring under it then draws the same bands inside the control's edge, from the edge in, over the face, so the clip never cuts them, starting at a smaller face where a side's edge is negative; forced colours draw the whole depth inside the edge as a `Highlight` outline. It covers standard, icon, primary and framed buttons, form rows, close buttons, pager buttons, slider rows, HUD discs and the graphics status copy action. `setFocusRingInset(false, scroller)` restores the outside ring.

The kit screens outside the UI layer follow the same roles and slots where a game sets them on an ancestor, such as `setTextRoles(roles, document.documentElement)` and `setUiColours(colours, document.documentElement)`, with role lengths at the `--ui-unit` the screen inherits (1 where none is set). The crash screen (`crash.css`, CSS only, so it needs no game code to have run) takes `heading` for its title, `body` for its text, `label` for Reload and Copy and `supporting` for the dev stack. It uses `textPrimary`, `frame` and `cardFace` for its text, panel border and face. Its buttons use the button, primary and pressed slots. The dev stack takes `textPrimary` on `cardFace`, the panel body's pair, so a text slot in the ink colour still reads. Each falls back on its own to the screen's text on `CrashColours.ink`, so a game that sets `textPrimary` sets `cardFace` with it. Its buttons and details summary take the [focus ring](#action-groups-and-ui-theme) on keyboard focus, in the screen's text colour where no theme sets one. A pressed button swaps `ButtonText` and `ButtonFace` in forced colours. The loading failure and capability error card (`mountLoadingFailure`, and `prepareBrowserLaunch`'s unsupported card) takes `heading`, `body` and `label` for its title, text and Retry. It uses `cardFace`, `textPrimary` and `frame` for its panel, text and borders, and the primary and pressed button slots for Retry. Each value falls back to the screen's own `CrashColours` and its 22, 16 and 12 px monospace type, or the card's `presentation` sizes and palette, else its native system fallback. A page that sets none uses those fallbacks and the focus ring. Lip, shadow, highlight and shade colours, the panel geometry and forced-colours fills take no slot.

**Button frames.** The opt-in `buttonFrame.css` gives a nine-slice frame of any size the button state rules. The face itself, or a layer inside the button, with the `ui-button-frame` class (`BUTTON_FRAME_CLASS`). It follows the button's `data-ui-button-role="primary"`, `data-ui-selected`, `data-ui-pressed` and disabled state, the last matching state winning in that order. The game points `--ui-button-frame-image`, `--ui-button-frame-slice` and `--ui-button-frame-width` (a whole-pixel length, as `--ui-frame-width`) at its idle frame's properties, and the same three for `primary`, `selected`, `pressed`, `primary-pressed` and `disabled` (such as `--ui-button-frame-primary-pressed-image`). One left unset takes the idle frame's, a primary pressed one the primary's. Inside the theme root, a press keeps the frame's edges and fills its inside from the pressed slot. A frame that is its button's face sets each side of the focus ring's edge (`--ui-focus-ring-edge-top` and so on) to its frame width, so the [focus ring](#action-groups-and-ui-theme) starts outside its edge. A frame whose width differs by side, such as `4px 2px 6px 2px`, also gives each side's width as `--ui-button-frame-width-top`, `--ui-button-frame-width-right`, `--ui-button-frame-width-bottom` and `--ui-button-frame-width-left`, which place the ring in every state; a side left unset takes the state's frame width, which must then be a single length. A disabled frame keeps its own centre. Content marked `ui-button-frame-content` moves down `--ui-button-frame-pressed-shift` base px while pressed and `--ui-button-frame-disabled-shift` while disabled, both 0 by default. Forced colours draw a `ButtonText` or `GrayText` edge with `ButtonFace` inside, `SelectedItem` selected and `ButtonText` pressed. Every rule has zero specificity and the stylesheet holds no colour literals.

## Scrollers

`runtime/web/ui/dom/scroller` gives every Kit scroller keyboard reach: a modal frame's body and lead column, a dialogue panel's columns, a layout node with `bounds: "scroll"` and the crash screen's details text. Each marks itself the same way, and a game's own scroller, such as a map panel or a help page, uses the same calls.

- **Marks.** `markScroller({ fit? }, scroller)` marks a scroller whose content is taller than it with `SCROLLS_ATTRIBUTE` (`data-ui-scrolls`, from `runtime/ui/focusKeys`) and returns whether it scrolls. It measures without the reserve first, then with it, and calls `fit` after each change of the reserve, such as a stack fitted to the scroller's room. `clearScroller(scroller)` removes the marks from one that no longer scrolls natively.
- **Reserve.** `ui.css` gives a marked scroller `--ui-scroll-reserve` base px at `--ui-unit` (0 by default) as its end padding, for a scroll track that overlays the content. Set the track's width and gap there and leave that padding to the Kit.
- **Tab stop.** A marked scroller with no control in the Tab order of its own, such as text alone, takes `tabindex="0"` and loses it once it fits. One that holds a control in the Tab order takes `tabindex="-1"`, which keeps it out of the Tab order in Chromium, Firefox and WebKit alike (Firefox otherwise gives a scroll container a stop of its own), since focusing the control scrolls it into view. It loses that once it fits and swaps it for `0` once it holds no such control. A control is in the Tab order when it is focusable (a button, a link, a form field, `summary`, an editing host or an element with a `tabindex`), is not disabled, has no negative `tabindex`, and has no `hidden` or `inert` element between it and the scroller. A row at a negative `tabindex`, such as a refused button or a roving list's rows, counts out, since native Tab, the modal layer and the foreground router all pass over it, so a list of only those takes the scroller's own stop. A `hidden` or `inert` element around the scroller, such as a dialog inert until its art paints, takes the scroller out with its controls and decides nothing. `bindScroller` sets the stop again after an element in the scroller changes `contenteditable`, `disabled`, `hidden`, `href`, `inert`, `tabindex` or `type`, so rows enabled, shown or given a `tabindex` after the first mark move it to `-1`. A pointer's press on it outside its controls focuses it and draws no ring. A `tabindex` the game sets is left alone.
- **Keys.** While a marked scroller holds the focus itself, Up and Down scroll it: the modal layer and the foreground router leave them to the browser (`scrollsFocused(key, target)` in `runtime/ui/focusKeys`) instead of stepping the focus. Tab, Left and Right still step the focus, and Page Up, Page Down, Home and End scroll natively.
- **Focus ring.** A key's focus draws every band of the [focus ring](#action-groups-and-ui-theme) inside the scroller's edge, from the edge in (band 1 at the edge, as the inset ring), on the scroller's `::before`, a ring layer the Kit owns. The layer fills the scroller's padding box and paints over the scroller's own background and border image and under its content, so a game face drawn as a `border-image` fill never hides the bands and the bands never cover a letter. A scroll-driven translate by the scroll offset on each axis keeps it put while the content scrolls, inside the scroller's own clip, in Chromium, Firefox and WebKit. While the ring shows, the scroller isolates its stacking context (`isolation: isolate`) and takes `position: relative` unless a game rule positions it, so it holds the layer; keep the scroller's `::before` free. On a scroller whose content runs flush to its edges, such as a text column, the inner bands lie under the first and last letters of each line; give it ring room (below) to move the bands off the content. A scroller whose own padding is at least the ring's depth (`--ui-scroll-ring-room`) already keeps its content off the bands. A pointer's or a script's focus draws none. Forced colours draw the whole depth inside the edge as a `Highlight` outline. A game's own scroll region that takes the focus itself, such as a help body, a results viewport or a place panel, gets the same ring and tab stop from `bindScroller` and needs no tabindex toggling or ring rule of its own. Ring room is opt-in: it grows the scroller's box and scrollport outward and moves absolutely positioned content by its depth, so a scroller placed flush against a clipping edge, or holding content it places itself, keeps the ring inside its edge.
- **Controls inside.** A control in a marked scroller takes the focus ring's whole depth as its `scroll-margin`, so Tab, and any focus that scrolls it into view, shows an outside ring whole.
- **Ring room.** `markScroller({ ringRoom: true }, scroller)` (or `bindScroller`) marks the scroller with `SCROLL_RING_ROOM_ATTRIBUTE` (`data-ui-scroll-ring-room`) before it measures, so a ring outside a row at the list's edge is never clipped, such as a list of form rows ringed directly outside their faces. The scroller's own focus ring then fills the room around its content box in the outside ring's order (band 1 innermost, next to the content box or the game's padding), where a control's ring would be, so nothing lies over it until the content scrolls into the room. `ui.css` gives it the focus ring's whole depth (`--ui-scroll-ring-room`, the sum of the band widths at `--ui-unit`, which the scroller's own ring and its controls' `scroll-margin` share) as room on every side, the reserve after it at the end, and grows its box outward by as much through a negative margin, so its content box stays where the game places it: place the scroller at the list's view and its rows in flow from the content box's corner. The Kit owns a ring room scroller's padding and `box-sizing` (`!important`), so they always match the margin: its padding on every side is the room plus `--ui-scroll-padding`, a length the game sets for its own padding (`0px` by default), and its `box-sizing` is `content-box`, so its width, height and their minimum and maximum size its content box. A game scroller with padding of its own adopts ring room by setting that padding as `--ui-scroll-padding` and its sizes as content sizes; one placed by its insets alone keeps its content box with no other change. The ring's bands fill the room at the edge, the game's padding inside them. A game rule that sets the scroller's `margin` replaces the outward growth, and the room then moves the content box in by its depth. Focusing a row by Tab, or by `focusTarget` after a key, scrolls it into view with its whole outside ring inside the clip in Chromium, Firefox and WebKit, with no script of the game's. `ringRoom: false` removes the mark, an omitted `ringRoom` leaves it, and `clearScroller` keeps it. A list the game scrolls itself (a transform in its own clip) reveals a row in its own units with `scrollToShow` (`runtime/input/listScroll`) over the row grown by the ring's depth (`insetRect` in `runtime/rect`).
- **Refits.** `bindScroller({ fit?, refit? }, scroller)` marks now and again on the window's `resize`, on each `refit` event (`{ target, type }`, such as a `details` element's `toggle`), each time the document's fonts finish loading and after nodes or text in it change or an element in it or above it is shown or hidden (`watchRefits`). Its `fit()` marks again after a style or class change, and `dispose()` stops listening. A modal frame marks its lead column, and its body while the layout's `scrolls` is true and `parts.scroll` is not `"game"`, on each `layout`, so lay it out again after its content changes. A layout tree marks each `bounds: "scroll"` node after each `update`.

## Modal stack

`createModalLayer(root, foregroundInput?, { drawOrder? })` from `runtime/web/ui/dom/modalLayer` keeps the game's open modal cards as one explicit stack over `root`, whose element children are the game's UI layers. Open every card on it: sub-cards, pause and menu cards, conversation cards and the update offer card.

- **Open and close.** `open(options, dialog)` puts the card on top, where it takes the focus and the keys. Closing the top card returns the focus to the element focused before it opened where that is in the card beneath, else to `restore()` on the same terms, else into the card beneath; with no card left, to the opener or `restore()`. Closing a card lower down moves no focus, and the card above it then closes into the lower card's opener.
- **Isolation and keys.** `open(options, dialog)` sets `aria-modal="true"` on the dialog (and `tabindex="-1"` where it has none), makes every other child of `root` `inert` (leaving ones the game made inert) and focuses `options.focus` or the dialog. `options.live` names elements under `root`, outside the dialog's layer, that stay live while the card is on top: the manager marks the siblings along the path from `root` to each `inert` instead of the whole layer, a live element under an element the game made inert stays inert, and the marks follow the top card, so a card opened over it without `live` makes them inert again. With a foreground router the modal surface carries them as `live`, so its pointer and key admission and its arrow targets include them. Only the top card takes keys, through `runtime/ui/focusKeys`. Tab and the arrows step the focus through `focusTargets(dialog)` (matching `focusModality`'s `FOCUSABLE_SELECTOR`: links, buttons, form fields, `iframe`, `summary`, editing hosts and elements with a `tabindex`; not disabled, without a negative `tabindex` and outside `hidden`, `inert` and `data-ui-pending` subtrees), then through each live element's targets (the element itself first where it is focusable) in `live` order, wrapping. Enter and Space call `click()` on the focused control, in the card or a live element, once per press. Escape and P call `options.close` wherever the focus is. Handled keys are prevented and stopped at the document, so `window` listeners such as Phaser's keyboard never see them. Focus that leaves the top card and its live elements returns to the card. Every focus move goes through `runtime/web/ui/dom/focusModality`'s `focusTarget`, and the layer tracks its document's input modality from creation without disposing it. Without a foreground router the layer leaves a key with Alt, Ctrl or Meta held, and one a listener already handled (`defaultPrevented`), to the browser and the page. `dispose()` removes its listeners and inert marks, and `aria-modal` from the cards still open. The layer does not use `<dialog>.showModal()` or popover, which render outside a turned page frame.
- **Pinned.** `pinned: true` keeps a card on top, such as the update offer card. A card opened while a pinned card is open goes directly beneath the lowest pinned card, without the focus; it takes the pinned card's opener, and the pinned card closes into it. A frame's `modalInput` scope opens beneath the pinned card's scope in the same way (`gate.open({ pinned })`), so the pinned card keeps the input.
- **Back.** `back()` calls the top card's `close`, so back closes the top card, or cancels the update offer when that is on top, and returns whether a card was open.
- **Draw order.** `drawOrder: "stack"` makes the stack alone set the draw order of `root`'s children: an opening card's child of `root` moves, where it is not already in place, directly after the child holding the card beneath it, or directly before the child holding the lowest pinned card. A moved child keeps its focused element. The focus never changes the draw order. `"game"`, the default, leaves the children where the game puts them. Give the layers one stacking level (such as the same `z-index`) so document order decides.
- **One dim.** Each child of `root` holding an open card other than the top card's child carries `data-ui-modal-covered` (`MODAL_COVERED_ATTRIBUTE`). Drop the game's own dim there, such as `.game-modal[data-ui-modal-covered] { background: transparent }`, so one dim shows, under the top card. `modalFrame.css` drops a covered frame backdrop's `--ui-modal-backdrop`. Cards in one child share that child's dim.
- **Open state.** `dialogs()` lists the open dialogs from the bottom of the stack, `isOpen()` reports any, and `subscribe(listener)` calls the listener now and after every change of the stack, once the focus has moved, and returns the unsubscribe. Hide a card's host from these instead of a count of the game's own. Which open cards pause play is the game's rule: derive pause state from the game's own cards, such as from the dialogs on the stack.
- **Types.** `createModalLayer` returns a `ModalStack`, a `ModalLayer` with these members. `modalFrame` and the update offer card take the narrower `ModalLayer`, so a game's own wrapper that forwards `open` options keeps working.

## Modal frame

Use Cancel for a cancellable action confirmation, Back for an inspection that returns to its
parent, and Close for a standalone inspection. Give a detail frame the inspected entity's
name as its title, omit description or body copy that repeats it, and keep action buttons
separate from dismissal. Route the X and allowed backdrop dismissal through the same close
callback so the modal stack restores focus and the suspended parent view.

`runtime/ui/modalFrame` places a modal frame in whole game units, every length measured from the card's outer edge, so a skin never moves content. `modalFrameRooms(context)` gives the widths the game lays its parts out in (`card`, `title`, `body`, `footer`). `placeModalFrame(context, sizes)` places the `card`, `header`, `title`, optional `start` slot, scroll `body` with its `bodyInset`, optional `footer` room and `close` face, press target and outsets, and reports whether the body `scrolls`. Invalid input throws `RangeError`.

- **Card.** `families` (the game's width families as data, such as `{ large: 688, medium: 500, small: 400 }`) and `family` set the width, clamped inside `margin` (16) of the game's `content` rect. Height follows content up to the content rect less the margin above and below, past which the body scrolls. The card is centred both ways. The odd unit goes right and below.
- **Full screen.** `variant: "fullScreen"` makes the frame the content rect, its close control anchored to the view's corner and its body the height the header and footer leave.
- **Close.** `close.face` and `close.press` are corner rects, `x` in from the right edge and `y` down from the top. The press target must contain the face and defaults to `HIT_RULE` centred on it. It is never clamped or shifted and may reach past the card.
- **Header.** The title box is the card width less a reserve on each side. The reserve is the whole close target from the right edge plus the gap, or the padding without a close, and with start content at least the padding, the start's width and the gap. The wider is mirrored, so the title stays centred on the card. The header is the title's height plus its `inset` (default the padding) above and below, at least the close target's bottom plus the gap and `bodyOutset`, and at least start content's height plus the padding above and below. The title is centred in it, then moved by the game's whole-unit `inkOffset`.
- **Start content.** `context.start: { width, height }` (whole units) is caller content on the header's start side, such as resource balances. Its `start` rect sits the padding in from the card's left edge and is centred down the header, the odd unit below. Start content no wider than the close clearance less the padding and gap (26 with a 24 face 6 in) leaves every other rect unchanged. Wider content shrinks the title's room by twice the difference. Content that leaves the title less than one unit throws the existing `RangeError`, as an oversized close does, also for an untitled frame. Omit `start` and the header reserves nothing for it.
- **Body and footer.** The body runs from the header to the gap above the footer, with the padding at its sides. Without a footer the bottom padding is inside the body. The footer is the padding in from the card's sides and bottom, its height the footer action group's.
- **Projection.** `project` maps every edge as in `arrangeActions`.

`runtime/web/ui/dom/modalFrame` with the opt-in `modalFrame.css` builds the frame as a full-area `element` holding the `backdrop` and the `card` (`role="dialog"` or `"alertdialog"`, `id`, `aria-labelledby` its `<id>-title` and, with `description`, `aria-describedby` its `<id>-text`). The card holds a `skin` layer for the game's CSS face or nine-slice `.ui-frame` (`skinClassName`), the header with an optional `startSlot` and the `title` (`ui-text-heading`), the scroll `body` with its `content` box the game appends to, the footer `createActionGroup` (`footer`), whose actions and middle slot take screen order, and the game's close control, kept last in focus order after the header's start slot, the content and the footer. `layout(context, parts)` measures any start content, the title at its room, the content and the footer actions (sizes from `footer.measure`), arranges the footer with `variant: "footer"`, each action's `edge` and the caller's `parts.footer.context` (`ModalFooterContext`, such as `align` and `middle`), and places every part at `--ui-unit`. Lay out again after content, fonts or the content rect change. The close control's box is its face and its `::before` the press target. Every rule has zero specificity. The colours are `--ui-modal-backdrop`, the dim over covered chrome, unset by default, and inside a theme root the `cardFace` slot on the skin layer, inside any border so a nine-slice frame's clear corners stay clear (clear where unset). Modal cards and the update offer card are modal frame cards and take it (a hosted dialogue panel sits in the game's own card); a game's skin class that sets its own background wins. A press that starts on the frame, its backdrop or its card never reaches the canvas engine's window listeners (`keepPressesFromCanvas`, below) until `dispose()`.

`open({ layer, close, focus, input, live, outsideTap, pinned, restore })` with `layer` opens the card on the game's [modal stack](#modal-stack) in dialog isolation with the backdrop as its only outside target. Covered chrome is inert under the backdrop, and the focus returns to the opener on close. `close` is the game's one-layer dismissal, the same action as the close control. Escape, P and back call it, and with `outsideTap: { tapMaxDistance, tapGuard? }` a backdrop tap does too. `input` takes a `modalInput` scope for the session. `pinned` passes to the modal stack and to the scope. `close`, `live`, `outsideTap` and `pinned` require `layer`. `live` names companion controls of the same screen drawn outside the card, which stay live after the card's controls in the focus order (the modal layer's `live`). Each must sit above the backdrop to take presses, such as appended to `element` after the card with `pointer-events: auto`, since the frame root takes none. The returned session's `close()` ends it.

The session is the frame's press gate (`accepts()`, `capture()`) and its lifecycle:

- **Open order.** `open()` puts the card on the modal layer (a page: shows it), moves the focus into it (`focus`, else the card), then opens the `input` scope, whose gate notifies its listeners. A listener reading `document.activeElement` at open, or at a later `setShown(true)` or `setInert(false)`, finds the new card, and the opener stays the focused control the layer restores on close. The frame dispatches no event of its own.
- **Reveal.** `reveal` (an `imageReady` `Reveal`) and `onPaint` hold the card inert, hidden from assistive technology and off the modal layer until the reveal settles revealed and the browser paints once more. The `input` scope still opens at `open()`, so the gate notifies while the card is pending and the focus is where it was. After the paint the card goes on the layer and takes the focus, then `onPaint` runs. A reveal settled false leaves the card without input. `close()` cancels the reveal.
- **States.** `setShown(false)` hides the frame root, `setInert(true)` keeps it visible, and both close the input scope. `setEnabled(false)` keeps the scope, so input under the frame stays blocked. While any holds, or while another scope on the same gate is on top, the card is inert and hidden from assistive technology, and a modal frame leaves the modal layer. It goes back on, and takes a new scope, when the state clears. A capture fails after any state change.
- **Non-modal.** Without `layer`, a card or full-screen frame opens as a page opens: off the modal layer, with its backdrop hidden for the session, so play around it stays live. A page is never modal and throws `RangeError` when given `layer`.
- **Live elements.** While the session takes no input, each `live` element is `inert` as the card is, and loses the focus. An element the game made inert stays as it is. `close()` returns each one the session marked.
- **Presses.** Each state change (`setShown`, `setInert`, `setEnabled`), each change of the input gate's stack and `close()` cancel the pending press and hold of the [action root](#game-action-root) that owns the card and each `live` element (`actionRootOf(element).cancel()`), which clears its `data-ui-pressed` paint, so no press completes across the change. The root and its hold dispatcher already end a press on window blur, a hidden page and `pagehide`, and the foreground router ends a key press on blur, a hidden page and when the card leaves the modal layer, so the session adds no listeners of its own and no second paint path.
- **Click guard.** `clickGuard: { tapGuard? }` applies `domPress` `guardClicks` to the card and each `live` element with the session as the gate.
- **Viewport backdrop.** `createModalFrame` option `backdropCover: "viewport"` fixes the backdrop over the whole viewport, letterbox bars included, instead of the frame root's box or `context.backdrop`. A turned page's transformed ancestor is the fixed containing block, so it follows the page in both orientations.

```ts
import { createModalFrame } from "@andornaut/game-kit/runtime/web/ui/dom/modalFrame";

const frame = createModalFrame(document, { id: "restart", skinClassName: "ui-frame", title });
frame.content.append(message);
frame.footer.element.append(cancel.element, restart.element);
modalRoot.append(frame.element);
const [cancelSize, restartSize] = frame.footer.measure([cancel.element, restart.element]);
frame.layout(
  { close: CLOSE, content: SAFE_AREA, families: MODAL_WIDTHS, family: "small" },
  {
    close: closeButton.element,
    footer: {
      actions: [
        { element: cancel.element, role: "secondary", size: cancelSize! },
        { element: restart.element, role: "primary", size: restartSize! },
      ],
    },
  },
);
const session = frame.open({ close: dismiss, focus: restart.element, input: gate, layer });
```

Group dialog-wide actions in one pinned `parts.footer.actions` group. Keep field and item controls beside their content in the scrollable body. Supply face sizes from padded labels and leave the action axis automatic. The group uses one row when the faces and standard gaps fit, with the primary action rightmost in the ordinary footer layout. At narrower widths it stacks the actions by default. Verify the rendered minimum targets and focus order at both widths. If a single action exceeds the footer width, remeasure its wrapped label or choose a wider card within the viewport.

When a full stack would leave too little height, set `parts.footer.fallbackGrid` to
`{ columns: 2, cellWidth: "row-fill" }` alongside `actions`. The automatic row still wins
when it fits. Otherwise `arrangeActionGrid` lays out the visible actions in screen order,
primary last, with the same gap and press settings. A single final action is centred.
The grid can reduce its column count to fit. Check that the header and pinned footer
still fit together at the narrowest supported width. Only the body scrolls.

`fallbackGrid.from`, a positive integer, also takes the grid while at least that many
actions are visible, even when the row fits; hidden actions do not count. Use it for a
footer whose faces fit one row in only some states, such as Ada's
`{ columns: 2, cellWidth: "fill", from: 4 }`, so the footer keeps one arrangement.

Use this option only with the automatic axis, without edge alignment, action edges or a
middle slot. With `align: "centre"` the centred row wins when it fits. Keep explicit stacks and pager layouts on their existing paths. Read the
pinned box from `layout().frame.footer` or its unprojected counterpart `layout().units.footer`.
The optional `layout().footer` arrangement is present only for a Kit row or stack.

### Pages, untitled frames and projection

Each of these options is opt-in.

- **Page.** `variant: "page"` is placed as a full-screen frame and is not modal. After a `page` layout the DOM frame hides its backdrop and `open({ focus, input, restore, reveal, onPaint, clickGuard })` takes no `layer`, `close`, `live` or `outsideTap`. It focuses `focus` or the card, sets no `aria-modal` and no `inert`, so covered chrome such as a top bar stays live, and closing returns the focus to the opener unless the player moved it to live chrome. A card or full-screen frame is modal only with `layer`.
- **Insets.** `insets: { side, bottom }` (each default the padding) set the body content's and footer's side inset and the footer's (or, without a footer, the body content's) bottom inset. The title keeps the padding.
- **Untitled.** Omit `sizes.title` for a frame without a title. Its header is the padding, or the close clearance when that is taller, and `title` is an empty box. In the DOM, omit `title` and pass `label`. The dialog takes `aria-label`, the title element is hidden and `setTitle` throws.
- **Backdrop.** `context.backdrop`, a whole-unit rect in the content rect's space, places the backdrop independently of the frame, such as over letterbox bars. Round a fractional cover outward. Omitted, the backdrop fills the frame root.
- **Projection in the DOM.** With `project`, the frame root takes `data-ui-modal-projected` and every placed length is whole CSS px on the game's grid (`--ui-modal-length: 1px`) instead of base px at `--ui-unit`, and the body's side and bottom insets are each projected. The game then supplies `parts.title.height` and `parts.body`. The frame does not measure across the projection. A kit footer (`parts.footer.actions`, sizes from data or `footer.measure`) is arranged on the frame's grid with the frame's own projection from the footer room's corner, so a projected page can use the footer action group.
- **Game-owned parts.** `parts.title.height` sets the title box's height for a title whose content the game places, such as ink-placed glyph runs inside `frame.title`. `parts.footer: { height }` reserves the footer room for the game's own footer, appended to `frame.footerSlot`. `layout()` also returns `units`, the layout before projection, so the game places its ink and controls from the same rects.
- **Game scroll.** `parts.scroll: "game"` stops the body's native scroll, clip and pan. The game moves and clips its content, such as by a scene-driven transform in its own clip.
- **Footer measure.** `frame.footer.measure()` shows the footer slot while it measures, so actions measure before the first layout.
- **Footer centre.** A centered unprojected Kit footer row, including any count under `align: "centre"`, aligns its face and press geometry to the card's horizontal midpoint, including when the available room leaves half a base pixel on each side. An edge-pinned row, a stack, a footer with a middle slot or a projected footer follows its own arrangement.
- **Start slot.** `parts.start: { content, width?, height? }` puts the game's element in `frame.startSlot` (`ui-modal-start`), the header's first child, before the title. The frame measures the slot at `max-content` in whole units for each size not given, and a projected frame takes both from the game. The slot is placed at the pure `start` rect and clips its content with `overflow: clip`, so content that grows after layout or is wider than a given width never paints or takes presses past it, and focus never scrolls it. Lay out again after the content changes. A later layout without `start`, or `dispose()`, takes the slot out of the header and the content out of the slot, leaving the frame's DOM as if it had never had one. A measured start that leaves the title no room throws `RangeError` and takes a newly added slot out again. `context.start` is refused in the DOM. The slot adds no colour, so forced colours behave as for the rest of the frame.
- **Start slot access.** The dialog stays named by its title (or `label`) and described by its description, so the slot's text is in neither. A focusable item in the slot is an ordinary card control in document order: the first tab stop, before the body, the footer and the close control, which stays last. The slot clips, so draw its focus ring inside the item's box, such as an outline with a negative offset.
- **Width.** `modalCardWidth({ families, family, margin? }, width)` is the card width `placeModalFrame` gives a content rect `width` units wide: the family's width, clamped to the width less `margin` (16) on each side. It throws as the frame does.
- **End slot.** `parts.end: { content, width?, height? }` (`context.end` in the pure layout) holds game content at the header's end, such as dialogue's Skip or a map's tools, in `frame.endSlot` (`ui-modal-end`) after the title. It is measured, placed and released as start content is. It sits the gap before the close control's press target, or the padding in from the end edge without one, centred down the header, which grows to hold it with the padding above and below. The title's clearance on each side grows by the end content's width and the gap. Skip and the X coexist as one top-right row: Skip, the gap, then the X's press target at the corner. Focus runs start content, end content, the body, the footer, then the close control, which stays last.
- **Title width.** `parts.title.width` sizes the title box to its content, such as a pill under a game skin: whole units, or `"content"` for its measured max-content width (given on a projected frame). The box is at most the room between the clearances and is centred on the card.
- **Title clearance.** `context.titleClearance` is the title's least clearance from each side, such as a page's Pause or Menu button over its start corner: the button's press target from the edge plus the gap.
- **Lead column.** `context.lead` (a width in whole units) with `parts.lead: { content, height? }` puts a column at the start side under the header, such as dialogue's portrait and words, in `frame.leadSlot` (`ui-modal-lead`). It runs from the header to the bottom inset, the side inset in from the left edge, and scrolls its content when that is taller. The body and footer take the room the gap after it, and a taller column lengthens the card up to its cap. Focus runs the column before the body.
- **Bleed.** `context.bleed: true` (full screen and page only, without a lead column) makes the body the whole frame with no insets, for a world view such as a map. The header, footer and close keep their places over it and take presses only on their own content (`data-ui-modal-bleed`).

```ts
// Archie's Pet shop page under its live top bar, on its device art-pixel grid.
const page = createModalFrame(document, { id: "shop", title: "Pet shop" });
const spans = titleLines.map((line) => createTextLine(document, line));
page.title.replaceChildren(...spans);
page.footerSlot.append(back);
layer.append(page.element);
const { units } = page.layout(
  {
    content: { height: 520, width: 360, x: 0, y: 40 },
    insets: { bottom: 12, side: 8 },
    project: { x: (edge) => gridX(scale, edge), y: (edge) => gridY(scale, edge) },
    variant: "page",
  },
  { body: listHeight, footer: { height: 48 }, scroll: "game", title: { height: 15, inset: 24 } },
);
titleLines.forEach((line, i) => placeText(bitmap, scale, units.title, spans[i], line));
placeBox(scale, units.footer, back, backRect);
const session = page.open({ focus: back });

// Ada's Station card with its Stardust and ore balances in the start slot.
const station = createModalFrame(document, { id: "station", title: "Station" });
station.content.append(stationBody);
layer.append(station.element);
station.layout(
  { close: CARD_CLOSE, content: SAFE_AREA, families: CARD_WIDTH_CAPS, family: "large" },
  { close: closeButton.element, footer: { actions }, start: { content: balances } },
);
// After the balances change: renderBalances(), then lay out again.

// Chibi's untitled card, its backdrop over the letterbox bars.
const card = createModalFrame(document, { id: "stages", label: "Stage select" });
card.layout(
  { backdrop: SCREEN_COVER, content: VIEW, families: CARD_WIDTH, family: "large" },
  { footer: { actions } },
);
```

### Self-fitting card and dialogue panel

`runtime/web/ui/dom/modalCard` `mountModalCard(context, frame)` lays a frame out as a card at the game's `content()` rect (undefined while it cannot be placed), `families` and `family`, with the rest of its context in `context.frame` and its parts from `context.parts()`. It fits again on each `refit` event, such as `{ target: window, type: "resize" }` and the game's view scale event, each time the document's fonts finish loading and after a change in or over the card ([`watchRefits`](#action-groups-and-ui-theme)). A fit that does not fit (`RangeError`) calls `onMiss` and places the last fit again. Without `onMiss` the error goes to `console.error`, once until a fit succeeds or its message changes. The returned `fit()` and `setFamily(family)` return the layout, `bodyRoom()` is the body height in units the card could take at the last fit, and `dispose()` removes the listeners.

Use `createHostedDialoguePanel({ previous, next }, host)` from `runtime/web/ui/dom/dialoguePanel` inside a game card or a modal frame's body. Load `modalFrame.css` and `actionGroup.css`. The game owns the header, footer, Skip and close control. The panel appends its element to `host`. By default, focus runs through the lead column, choices and paging row in that order.

The lead column holds a decorative portrait, the speaker's name and a politely announced paragraph (`words`). Set its text or supply phrasing nodes with `replaceChildren`. The panel leaves them intact. The speaker is a paragraph by default. Set `speaker: { level: 2 }` for a level-two heading. Levels outside 1 through 6 or nonintegers throw `RangeError`. Call `setSide("start")` (the default) or `setSide("end")` per page to place the portrait. Style the speaker and words using `data-ui-dialogue-side` on the lead column.

Call `layout({ width, lead, gap?, rowGap? })` in whole units at the host's `--ui-unit`. Give the panel the host's content width and the lead column its width. The column gap defaults to 8 and the gap below the choices defaults to the column gap. The returned paging arrangement places Previous (secondary) at the start and Next (primary) at the end. Hidden buttons take no space. If a face exceeds the row width, its label wraps and the row stacks Previous above Next.

Supply `pagingHost` to place the row elsewhere in the document order. Pass its width as `paging` on each layout. The lead can then span the panel with `lead: width` and `gap: 0`. Invalid lengths, insufficient paging room or providing only one of `pagingHost` and `paging` throw `RangeError`.

Set `region` to the game's focus target or let it default to the panel. The panel marks it with `data-ui-dialogue-region` for the modal card's keyboard-only inset ring, including in forced colours. Call `dispose()` to remove the mark, panel and paging row and release the group. The buttons remain game-owned.

**Choices.** `choices` takes the game's own content, or the choice stack: `setChoices(choices)` puts the page's choices, `FitAction`s (`{ element, role, measure?, size?, locked? }`, as `bindActionGroupFit` takes them) whose `element` is each choice's face, such as a `createButton` element, in an action group (`DIALOGUE_CHOICE_STACK_CLASS`, `ui-dialogue-choice-stack`) that the first call appends to `choices` and later calls refill. Each `layout` measures the shown faces at max-content and arranges them as the shared [content-sized stack](#action-groups-and-ui-theme): from the choices' start edge, each as wide as the widest and the group as wide as its faces, `STACK_BUTTON_GAP` apart, the secondary choices in the caller's order and at most one primary last, in focus order too. A face wider than the choices' room takes the room and wraps its label at the height it measures there. The stack also refits after a change in or over it, such as a choice shown or hidden (`watchRefits`), when the fonts load or the window resizes. `options.choiceStack` takes the stack's `gap`, `press` and `pressOverlap` (default the standard gap and `HIT_RULE`), such as `{ press: { margin: 0 } }`. Choices with a footer `edge` make `layout` throw `RangeError`. The paging row stays its own group: Previous and Next keep their own widths at its edges whatever the stack's width. `measureChoices()` gives the stack's natural size in whole base px, measured as `layout` measures it: as wide as its widest shown face at max-content and as tall as the shown faces stacked at that width with the stack's gap, the size `layout` arranges it at in a choices column at least that wide, such as a column the game sizes to its choices before laying the panel out. The column's room is its `layoutRoom`, so a column of exactly the measured width holds the widest face unwrapped at any `--ui-unit`. It is `{ width: 0, height: 0 }` with no shown choice and `undefined` before the first `setChoices`, while the choices have no layout box or while a shown face measures empty. A scrolling column's reserve and any ring room come on top.

```ts
const talk = createHostedDialoguePanel(
  { choiceStack: { press: { margin: 0 } }, next: next.element, previous: previous.element },
  card,
);
talk.setChoices(page.choices.map((choice) => ({ element: choice.element, role: "secondary" })));
talk.layout({ gap: 16, lead: 300, width: 600 });
```

**Scroll columns.** Each `layout` marks the lead column and choices as [scrollers](#scrollers): a column whose content is taller than it reserves `--ui-scroll-reserve`, and one with no control in the Tab order of its own, such as the lead column's words, takes a tab stop. The choices hold controls, so they stay out of the Tab order, and the choice stack refits in the room a scrolling column's reserve leaves. Lay out again after the page's text changes, so the marks follow it. A hosted panel's words run flush to its lead column's edges, so to keep the column's focus ring off them, give it ring room once, `markScroller({ ringRoom: true }, panel.lead)` after creating the panel: later layouts leave the mark, and the column grows outward by the ring's depth into the gap and the host's surroundings, which must not clip it.

The game's host CSS gives a compact panel its geometry, since every kit rule has zero specificity: the host's rect and face (such as a translucent box art), the portrait, the speaker's name tab and the words placed by `data-ui-dialogue-side`, and the Skip and paging containers. A part the game positions absolutely against the host, such as a name tab overhanging the panel's top, is not clipped by the scrolling lead column.

```ts
// Chibi's top panel at 120,76,480,60 in its 720x360 view, Previous and Next on the view's bottom
// row, x 16 to 704; Skip is the game's, in the view's top right corner. The conversation's dialog
// region takes the focus on open and the inset ring after a key.
const talk = createHostedDialoguePanel(
  { next, pagingHost: pagingRow, previous, region: conversation },
  panelHost,
);
talk.setSide(speaker.side === "left" ? "start" : "end");
talk.speaker.dataset.colour = speaker.colour;
talk.layout({ gap: 0, lead: 480, paging: 688, width: 480 });
focusTarget(conversation);
```

## Switch, form rows, pager and HUD disc

Each component keeps pure state and geometry in `runtime/ui/<component>` and its DOM part in `runtime/web/ui/dom/<component>` with an opt-in `<component>.css`. Every rule has zero specificity, lengths are unitless base px at `--ui-unit` from the game's tokens, colours are the `uiTheme` slots with system colours in forced-colours mode, `controls.css` owns the [focus ring](#action-groups-and-ui-theme), and every label is player text. Invalid input throws `RangeError`.

**Control glyphs.** `runtime/web/ui/dom/controlGlyph` `createControlGlyph(document, glyph)` draws `close`, `exit`, `menu`, `pause`, `sound-off` or `sound-on` as a decorative SVG (`ui-control-glyph`, `aria-hidden`) in a 16 unit view box: round-capped 1.5 unit strokes, and the pause bars and speaker filled, all in `currentColor`. It has no fixed size, so the control's face sizes it, and the control supplies its accessible name. `CONTROL_GLYPH_PATHS` holds the paths.

**Close button.** `runtime/web/ui/dom/closeButton` `createCloseButton(document, options)` is the modal close control: one standard button (`createButton`, caller layout, owned press feedback by default) named by `options.name` (Close or Back), with the button and hold options of `createButton` apart from `appearance` and `content`. Its face (`ui-close-face`, with the game's `faceClassName`) holds the kit X (`createControlGlyph(document, "close")`), or the game's decorative `glyph`. `shape` (`"round"` by default, or `"square"`) sets `data-ui-close-shape` and the outline of the face's fill. With the opt-in `closeButton.css`, imported after `uiTheme.css`, the idle face is clear and the glyph takes `--ui-close-ink`, else `textPrimary`. A press uses the pressed slots, with `Highlight` and `HighlightText` as the system fallback. The glyph takes the matching text colour at full opacity. Keyboard focus draws the [focus ring](#action-groups-and-ui-theme) around the face, following its border radius (round, or a game's rounded square); no other state adds an outline, border or shadow, and the face never dips. A disabled glyph takes the disabled text slot. Forced colours use `ButtonText` idle, `ButtonText` and `ButtonFace` swapped pressed, and `GrayText` disabled. `--ui-close-disc` (base px, default 0) draws a resting disc that size across, centred on the face, under the face's fills and glyph in every state, such as a full-screen map's close X on a HUD disc's face around a 24 base px face. It takes `--ui-close-disc-colour` (default clear) and under keyboard focus, unless pressed, `--ui-close-disc-focus-colour` (default the resting colour), and `ButtonFace` in forced colours, where focus shows as the ring. The disc paints past the face but takes no layout or presses, so the face rect and its press target stay the frame's. Pass its element as the modal frame's `parts.close`, which places it at the close face and keeps it last in focus order.

```ts
import { createCloseButton } from "@andornaut/game-kit/runtime/web/ui/dom/closeButton";

const close = createCloseButton(document, {
  getAction: () => ({ activate: dismiss }),
  name: words.close,
  rule: HOLD_RULE,
});
frame.layout(context, { close: close.element });
```

**Divider clearance.** `DIVIDER_CLEARANCE` and `dividerBandSize(thickness)` from `runtime/ui/controlPresentation` reserve 12 logical px on each side of a divider, perpendicular to the stroke: a one-unit stroke reserves 25 units and a two-unit stroke 26. Use the band as the between-row gap for placed forms with dividers. The caller measures adjacent painted groups, preserves the rule span and accounts for any additional ink inset when fitting content. Text within those groups keeps its alignment. `createPageDivider(document, { clearance: true, orientation })` from `runtime/web/ui/dom/controlPresentation` reserves the same band in normal DOM flow. Use `orientation: "vertical"` for columns, and leave clearance off when the parent already reserves the band. The theme supplies stroke width and colour through `setPageDivider`.

**Form spacing.**

- `FORM_ROW_SPACING` is the shared form spacing. It prefers 25 logical px between painted groups. For a compact fit, reduce `rowGap` uniformly across the form.
- Target 8 logical px of visible clearance from label to note, and 8 from control to state. For painted switch-to-state spacing, round the scaled gap to the nearest device pixel.
- Keep fitted form controls at least `FORM_ROW_MIN_TARGET_CSS_PX` (24 CSS px) in both dimensions, and keep larger targets when they fit.
- A caller with measured text or bitmap ink can pass the CSS pixel insets to `FormRowView.setInkSpacing` after fitting the font. This keeps the paired gap relative to visible ink and lets an icon align to the first label without changing the alignment of the other columns. Call the method without arguments to clear the measurements.
- `FORM_ROW_ICON_TEXT_GAP` as `iconTextGap` adds 8 logical px between the icon slot and the text column for icon-led forms. `columnGap` still separates text from the value column. Keep slider track insets aligned with the same text start when the form uses aligned tracks.
- A placed row supplies its measured `valueHeight` in logical units after font, wrap and state fit. It may be fractional. The stack is centred before projection and placed again on the same row when the measurement changes. Omit it to keep the list-wide `value.height` behaviour.
- Placed rows can supply vertical painted bounds relative to their hit boxes. The stack spaces the painted groups and keeps control bounds independent. Optional dividers are decorative and centred in the projected space between adjacent visible rows.

**Form rows.** `createFormRows(document, layout)` makes the list. `createFormRow(document, options)` makes a row, one standard button (`createButton`), so the whole row is the press target with the kit's hold, availability and refusal paths. A row holds an optional `icon` (one state-free frame of the game's art), its `label` and optional `note` (its description: one string, or a list of lines, each a block `ui-form-row-note-line`, which `setNote` takes too), and a trailing value stack. With `switch: true` the row is `role="switch"` with `aria-checked` from `getState().checked`, and the stack shows the game's `ui-switch` art (`--ui-switch-on-image`, `--ui-switch-off-image`, such as a button skin's cut frames) over the state word `getState().value` (On, Off, Shown or Hidden). Without it `value` is a described value. The list is a grid whose icon, label and value columns every row shares as a subgrid, so the value column is the widest value stack (or `value.track`, a fixed width) with no script measurement. `runtime/ui/formRow` `formRowPresentation(layout)` turns the game's `FormRowLayout` into the list's properties for `height`, `columnGap`, `padding`, `align` (`"center"` or `"start"` with icon and value `offset`s), the `icon` slot and size, the art-locked `switch` size, and the state word's `value.state` (`"center"` centred on the switch, its ink centred there by `value.bearing`, or `"end"` with its ink's right edge on the switch's by `value.bearing`) and `value.gap`. Rows are `spacing.rowGap` apart, `ACTION_GAPS.standard.stack` without `spacing`. `spacing` (`FormRowSpacing`, preferred values `FORM_ROW_SPACING`) also sets `pairGap` between each label and its note and between the switch and its state word, in place of `value.gap`, and an optional `dividerThickness`. In the theme rows have a clear idle face and no press dip. State changes only the fill. A row with `pressDip` (whole units) moves its art, every child but a one-action row's face, down that far while pressed, never while disabled. The row and its press target stay put. A centred switch keeps whole-unit placement with the odd unit right when its column's right edge is whole, and its state word centres on the switch rather than the column, so the two share one centre whatever the spare width, in flowing and placed lists alike. A `track` keeps it independent of the words' widths. A row refuses as its button does. A refused row (`{ kind: "refused" }`), value or switch, plays `refusal` on Enter, Space, pointer presses and holds, and with `{ refuse, reducedMotion }` calls the game's `refuse(reducedMotion, control)` with the row's button and never the kit cue. Pointer refusal calls only `onPointerRefusal`, never `refusal` or the kit cue, so a game plays its own cue there, such as `onPointerRefusal: () => playRefusal(reducedMotion(), row.element)`.

```ts
import { createFormRow, createFormRows } from "@andornaut/game-kit/runtime/web/ui/dom/formRow";

const rows = createFormRows(document, {
  columnGap: 8,
  height: 48,
  icon: { size: 16, slot: 24 },
  switch: { height: 16, width: 32 },
  value: { gap: 4 },
});
const fps = createFormRow(document, {
  getAction: () => ({ activate: toggleFps }),
  getState: () => ({ checked: settings.fps, value: settings.fps ? words.on : words.off }),
  icon: fpsIcon,
  label: words.fpsCounter,
  rule: HOLD_RULE,
  switch: true,
});
rows.element.append(fps.element);
```

**Switch glyph.** A switch row with `switchGlyph` draws that element in its track (`ui-switch`, marked `data-ui-switch-glyph`) instead of the `--ui-switch-on-image` and `--ui-switch-off-image` art. The glyph holds a `[data-ui-switch-state="off"]` and a `[data-ui-switch-state="on"]` part, and the row shows the part for `aria-checked`. `createSwitchGlyph(document)` is the kit glyph: a 32 by 16 unit rounded track with a round knob at its start when off and its end when on. Its track fills from `--ui-switch-track` (on: `--ui-switch-track-on`) and its knob from `--ui-switch-knob`, each else the row's ink. Forced colours draw the track in `ButtonText` off and `Highlight` on. A game's own glyph with the same state parts, such as its knob shading and marks, takes the same switching. The glyph is decorative, and a row that is not a switch refuses it.

**One-action rows.** `createFormRow(document, { action: { size, className, role }, label, icon, ... })` makes a row whose only content is one standard button face of `size` (whole units), in the game's `className` and `role`, centred in the whole row, the list's padding included, with the odd unit right and below. The face holds the optional `icon` and the `label`. `view.face` is the face. The row stays the button, so its press target is the whole row with no outsets, and it takes the list's gap and the press context like any row. The face takes the standard button face's theme fills and focus ring and dips by the theme's `--ui-button-press-dip`, which the list sets to 0 and the game may set on the row. A one-action row takes no `switch`, note or value. This is the smaller shape than per-edge press margins on rows because a form row is already one press target, so a face inside it covers the row without margins, clamps or a second hit area.

```ts
// Archie's Install row: the sole action's 145x33 face, the whole row its press.
const install = createFormRow(document, {
  action: { className: "adw-face", role: "secondary", size: { height: 33, width: 145 } },
  getAction: () => (accepts() ? { activate: startInstall } : null),
  icon: installIcon,
  label: words.install,
  rule: HOLD_RULE,
});
```

A row's `valueOffset` (whole units, start-aligned lists) replaces the layout's `value.offset` for that row, such as a switch aligned to its label's cap. A placed entry's `valueOffset` replaces it in `place`, and `formRowsGeometry` takes it per row.

In a flowing list with `align: "start"`, set `value.flowAlign: "center"` to center the whole value stack vertically in the row. This uses the centered position in place of `value.offset`. Labels and icons keep their start alignment, and `value.state` still controls the state word's horizontal placement. Placed lists retain their projected value geometry.

**Placed lists.** For a game that places its kit on its own pixel grid, `rows.place({ project, width, origin }, rows)` places the list through the game's projection (`ActionProjection`, as for `arrangeActions`) instead of CSS sizing. `rows` are the list's own kit rows (`createFormRow`, `createSlider`) in its order. The shown ones are each exactly their own height, each its gap below the one before from `origin`, `width` units wide. A row's height is an entry's own, `{ element, height }` in whole units, or a slider's `layout.height`, or the layout's `height`, so rows of different heights share one list. Its track, padding, icon, switch, lane, art and press dip follow that height. A row's gap is the layout's `spacing.rowGap` (`ACTION_GAPS.standard.stack` without `spacing`), or an entry's own. The entry `{ element, gap }` sets the whole units above that row, ignored on the first shown row. The list takes `data-ui-form-projected` and writes its grid as explicit CSS px tracks between projected edges (`--ui-form-columns` and `--ui-form-rows`). The padding, the icon slot's sides and the column gaps are tracks of their own and each row track is its pitch to the next, so the rows' subgrids share whole-pixel columns. Each row's padding, icon, switch, state word gap and bearing, and a slider's line, gap, insets, lane, track, caps, fill and thumb are written in whole CSS px between their projected edges (`--ui-form-length: 1px`). Text keeps its CSS alignment. With `artPixel`, the whole CSS px of one art pixel, art-locked parts keep their art size. Icons, switches, slider thumbs, track and fill heights, and caps use their size in units multiplied by `artPixel` from their projected corner, never stretched by snapping each edge, while rows, columns, the lane and the track's and fill's widths stay on projected edges. An icon starts at its column's left edge, and an end-placed state word's ink ends on the switch as drawn. A one-action row's face is centred in the whole row and placed by its projected edges, and a press dip is `pressDip` art pixels, or without `artPixel` the projected length from the row's top. The layout needs `value.track`. `value.height` gives a centred switch row's stack height (the switch's by default), and a slider's `layout.line` its first line's height, since a placed list measures nothing. The game puts the list element's corner at the projected `origin`. `place` returns `placed`, the projected layout, and `units`, the same layout in units (`runtime/ui/formRow` `formRowsGeometry`), for the game's own ink. `setLayout` places a placed list again. Place it again after rows show, hide or change their layout, or the projection changes. A placed row is a press context member at its placed box.

```ts
// Archie's Settings on its device art-pixel grid, its ink and art drawn from units: one list of
// 82 and 48 unit rows.
const grid = { x: (edge: number) => gridX(scale, edge), y: (edge: number) => gridY(scale, edge) };
const rows = createFormRows(document, {
  align: "start",
  columnGap: 4,
  height: 82,
  icon: { offset: 9, size: 16, slot: 16 },
  padding: { bottom: 0, left: 6, right: 8, top: 0 },
  // rowGap: a separator and its clearance between rows.
  spacing: { pairGap: SWITCH_STATE_GAP, rowGap: 17 },
  switch: { height: 16, width: 32 },
  value: { offset: 9, state: "center", track: 46 },
});
const music = createSlider(document, {
  ...musicOptions,
  layout: { art: SLIDER_ART, height: 56, inset: { left: 20, right: 0 }, line: 27 },
});
// Switch rows dip their art 1 unit while pressed.
const sound = createFormRow(document, { ...soundOptions, pressDip: 1, switch: true });
// Install's face is centred in its whole row, padding included.
const install = createFormRow(document, {
  ...installOptions,
  action: { role: "secondary", size: { height: 33, width: 145 } },
});
rows.element.append(sound.element, music.element, effects.element, motion.element);
rows.element.append(install.element, fps.element);
const { units } = rows.place(
  { artPixel: artPixel(scale), origin: { x: 8, y: 103 }, project: grid, width: 330 },
  [
    sound,
    music,
    effects,
    motion,
    { element: install.element, height: 48 },
    { element: fps.element, height: 48 },
  ],
);
// Cheats: adjacent switches touch, other rows the list's gap apart.
cheats.place({ artPixel: artPixel(scale), origin, project: grid, width: 344 }, [
  invincible,
  { element: ghost.element, gap: 0 },
  resetSave,
]);
placeBox(scale, ORIGIN, rows.element, units.list);
```

**Ink spacing and gap fit.** Form spacing is visible ink. `runtime/web/ui/dom/formRowInk` `measureFormRowPaint({ measure, unit, fontFace }, row)` measures a row's shown label, note (each line) and state word with a 2D context in each part's computed font. It takes the face's per-em `ascent` and `descent` and puts each line's baseline at `(lineHeight + (ascent - descent) * fontSize) / 2` in its line box. It returns `ink` for `row.setInkSpacing` (`labelNoteInsetPx`, the clear space under the label's last line plus over the note's first, and `controlStateInsetPx`, over the state word), `painted`, the row's ink, icon and switch bounds in whole units from the row's top (top rounded down, bottom up), and with a switch or a state word `valueHeight`, the value stack's height in units. Pass `painted` and `valueHeight` in the row's `place` entry. With a shown label it also returns `labelInkTopPx`, the label's first line's ink top in CSS px from the top of the row's padded content, where `setInkSpacing`'s `iconTopPx` places the icon, so `row.setInkSpacing({ ...ink, iconTopPx: labelInkTopPx - iconInsetPx })` top-aligns an icon whose art starts `iconInsetPx` into its box with the label's ink. `ink` never includes `iconTopPx`, so the icon stays where the list places it unless the game sets one. To snap that top to a device pixel in a turned frame, see `frameGridOrigin` in [view coordinates](mechanisms.md#view-coordinates). It reads one font face's metrics and takes a part's line count from its box height over its line height, with the first and last lines' ink measured over the whole text (a multi-line note's own lines), which can only overstate the paint. Measure again after `setInkSpacing` for bounds that include it. Boxes are measured in the page frame's axes (`runtime/web/view/dom/frameAxes`), so a row in a turned frame measures as it does unturned. `runtime/ui/formRow` `fitFormRowGap({ room, preferred, minimum }, stacks)` is one uniform `spacing.rowGap` for every stack of a form, such as its columns: the largest whole gap from `minimum` to `preferred` with which each stack's extent, as `formRowsGeometry` places it, fits `room`. `preferred` is `FORM_ROW_SPACING.rowGap` (25 logical px) by default, so a form keeps 25 where it fits and reduces the gap evenly to avoid scrolling. `minimum` defaults to the least gap that keeps adjacent rows' hit boxes disjoint, and the gap never goes below it. A form that still does not fit scrolls at that gap.

For a painted switch-to-state spacing check, the target is `Math.round(8 * renderedScale * devicePixelRatio)` device pixels. Measure between the visible edges of the switch and state text.

**Canvas switch pair.** Opt in through `createFormRow` with `switchStatusCanvas: { backdrop }` for the stock `createSwitchGlyph`. The backdrop callback returns the opaque effective colour behind both the track and the word. It receives `checked`, `disabled`, `focused`, `forcedColors`, and `pressed`. Return `undefined` when one colour cannot represent the visible backdrop. The renderer keeps the stock SVG geometry and reads its active fills from computed style.

For an art-backed row add `trackImage`, a callback with the same state input that returns the matching `HTMLImageElement` for the displayed art. Give it the actual state and theme variant, including any transparent padding. A ready image must cover the track box as the existing art does. The kit cannot reliably recover the visible raster from CSS background layers or infer a contrast backdrop through a game scene. If the image is loading, unreadable or unavailable, or the pair cannot fit and map to the device grid, both native paints stay visible. The kit observes image load and error events. Reuse image elements across refreshes.

The row preserves the native switch button and layout. The renderer draws the track and status into the same device-resolution Canvas and measures both rasters against the supplied backdrop at RGB difference threshold 16. The glyph's first visible row is placed at the track's trailing edge plus the shared gap. Call `row.refreshSwitchStatusCanvas?.()` after the final fit and after position-only or theme changes. Its return value indicates whether Canvas paint is active. State, sizes, loaded fonts, press, focus, forced colours and viewport changes schedule refreshes. Qualify the final paint, fit and contrasts in each game.

**Targets past paint.** `runtime/ui/formRow` `formRowTargets({ gap, minimumTarget }, paints)` stacks painted field groups (each a height in whole units) `gap` apart and gives each a press target from the previous target's bottom to the furthest of its paint's bottom, the midpoint of the gap below and its top plus `minimumTarget`. Targets extend into free space and never cover another row's paint: `fits` is false where one would. Its `rows` are `formRowsGeometry` rows for `spacing.rowGap: gap`, and `extent` is the list's height. `fitFormRowTargets({ room, minimumTarget, preferred?, minimum?, step? }, paints)` shrinks the gap from `preferred` (25) by `step` (1, or 2 for a divider's two clearances) down to `minimum` (0) and returns the first whose targets fit and whose extent fits `room`. Where none fits the room it returns the smallest gap whose targets fit, and where none does, the larger of `preferred` and `minimumTarget`, so the form scrolls rather than covering a field.

**Section headings.** `createFormHeading(document, { text, level?, className? })` from `runtime/web/ui/dom/formRow` is a section heading (`h3` by default, `ui-form-heading`, the `label` text role) across a form list's columns, the list's gap above and below it as a row's. In a placed list pass it as an entry, such as `{ element: heading.element, height: 24 }`. It is a row of that height, written as rows are, and takes no presses. `setText` changes its text.

**Pager.** `runtime/ui/pager` `arrangePager(context, sizes)` is the action group arrangement of Previous, the count and Next in one row, `PAGER_GAP` (8, a button and its copy) or another gap token on both sides of the count. The buttons' press areas clamp to half the gap toward the count, which takes no presses. `pagerState(page, pages)` says which steps are available, and `pagerSize(sizes)` sizes the pager as a footer's `middle` slot. `createPager(document, options)` builds it on `createActionGroup` with two standard buttons in the game's `appearance` with the count between them in focus order, announced politely, as `countText(state)` or with `dots: true` as decorative dots (`--ui-pager-dot-size`, `--ui-pager-dot-gap`. Accent for the current page, frame for the others) that take no focus. An unavailable step is disabled, or with `refusal` a pointer refusal that leaves the Tab order and is refused on a press. `pager.refuse(direction)` refuses a step for the game's key in the same way. With `refusal: { cue, reducedMotion }` a refusal plays `refusalCue` `refuse` on the step, leaving a cue already playing there to finish. `stopRefusal()` stops a playing cue, such as when the page or scene changes, and `dispose()` stops it too. With `refusal: { refuse, reducedMotion }` every pointer and key refusal calls the game's `refuse(reducedMotion, control)` with the refused Previous or Next button in place of the kit cue, its arguments in the kit `refuse`'s order, and the game owns its cue's replay and stopping. The pager never calls the kit cue, and `stopRefusal()` and `dispose()` leave the game's cue alone. `active()` is the caller's guard, for presses and `refuse` alike. `arrange({ width })` measures and places the parts. Pass `pager.element` and `pagerSize` as a footer group's `middle`.

Set `pressFeedback: "owned"` to opt both pager steps into [standard button press feedback](#standard-game-buttons). Use the existing resolvers with `pager.previous` and `pager.next`.

```ts
import { createPager } from "@andornaut/game-kit/runtime/web/ui/dom/pager";

const pager = createPager(document, {
  appearance: TEXT_BUTTON,
  countText: ({ page, pages }) => words.page(page + 1, pages),
  labels: { next: words.next, previous: words.previous },
  rule: HOLD_RULE,
  state: () => pagerState(page, pages),
  step: (direction) => showPage(page + direction),
});
card.append(pager.element);
pager.arrange({ width: CARD_CONTENT_WIDTH });
```

A game with its own refusal cue passes it as `refusal.refuse` and refuses its key steps through the pager as follows.

```ts
const pager = createPager(document, {
  // ...
  // playRefusal(reducedMotion, control)
  refusal: { reducedMotion: () => settings.reducedMotion, refuse: playRefusal },
});
onKey("ArrowLeft", () => (page === 0 ? pager.refuse(-1) : showPage(page - 1)));
```

**HUD disc.** `createHudDisc(document, options)` is one round standard button whose box is the face, at the size token `size` names in `sizes` (`{ face, icon }`, such as two sizes per game). Lay it out and give it its press area as an action group's action, alone or with neighbours (`gap: "small"`, and `pressOverlap: "nearest"` where presses must keep the full minimum target), or place it yourself, with a hit area (`setHudDiscHitArea`, below) where its press area must reach past its face, such as a touch Jump's toward the screen's corner. Inside a theme root the face takes the button text slots for its icon's default ink and the press dip, but no face fill, so the round box shows nothing outside the disc's art and fill layer. A pressed face takes the game's `--ui-button-press-dip`.

The face takes the game's face `art` and these custom properties:

| Property                                                                                        | Draws                                                                                                           | State variants                             |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `--ui-hud-disc-edge`                                                                            | An edge drawn in every state                                                                                    | None                                       |
| `--ui-hud-disc-image`                                                                           | An art face                                                                                                     | `focus`, `pressed`, `disabled`             |
| `--ui-hud-disc-fill`                                                                            | The face fill, inside the edge and under the art and icon; unset is clear                                       | `selected`, `focus`, `pressed`, `disabled` |
| `--ui-hud-disc-ring`, `--ui-hud-disc-ring-colour`, `--ui-hud-disc-ring-inset`                   | A ring this many base px wide, sitting this many whole base px inside the edge (0 by default), the fill between | Colour only: `focus`, `disabled`           |
| `--ui-hud-disc-rim`, `--ui-hud-disc-rim-colour`, `--ui-hud-disc-rim-inset`                      | An outer rim this wide at this inset (0 by default), with nothing painted beyond it                             | Colour only: `focus`, `disabled`           |
| `--ui-hud-disc-ink`                                                                             | The icon's colour; unset is the theme's text for the state                                                      | `selected`, `focus`, `pressed`, `disabled` |
| `--ui-hud-disc-pressed-strip`, `--ui-hud-disc-pressed-frames`, `--ui-hud-disc-pressed-duration` | The pressed animation strip, with `pressedStrip: true`                                                          | None                                       |

- **Variants.** A variant inserts the state after `--ui-hud-disc-`, such as `--ui-hud-disc-focus-fill` or `--ui-hud-disc-focus-rim-colour`. The last matching state wins in the order selected, focus, pressed, disabled. A ring or rim colour left unset, and every one while pressed or selected, keeps the idle one, so a press or selection never recolours the ring or rim.
- **Ring and rim.** The rim takes the outer part of the band between the disc's edge and the ring, so the ring inset is at least the rim inset plus the rim. A disc drawn 1 unit inside its face with a 1 unit rim and a 2 unit ring sets `--ui-hud-disc-rim-inset: 1`, `--ui-hud-disc-rim: 1`, `--ui-hud-disc-ring-inset: 2` and `--ui-hud-disc-ring: 2`, and needs no ring art.
- **Pressed strip.** A disc made with `pressedStrip: true`, which sets `data-ui-hud-disc-pressed-strip`, draws its enabled pressed face from the strip: `--ui-hud-disc-pressed-frames` equal frames (at least 2) side by side, each scaled to the face. A press plays the strip once over `--ui-hud-disc-pressed-duration` (a CSS time shared equally by the frames, so `180ms` over 3 frames shows each for 60 ms), then holds the last frame until release, and the next press restarts it. Under `prefers-reduced-motion: reduce` the last frame shows at once, as it does at a duration of `0s`, which a game can set for its own reduced motion setting. A disabled or refused disc shows its disabled face, and forced colours show the system fill. Without `pressedStrip` a disc ignores the strip variables: CSS cannot tell a set variable from an unset one, so the option marks the discs that animate.
- **Focus and forced colours.** Keyboard focus adds the [focus ring](#action-groups-and-ui-theme) around the disc. In forced colours the game's fill layer (fill, ring and rim), ink and art step aside for system fills.
- **Geometry.** State changes only the face fill or image and the icon colour, never the disc or press geometry. The `icon` (the game's SVG in `currentColor`, or art) fills its icon box, and `runtime/ui/hudDisc` `hudDiscIconOffset(size, bearings)` centres its ink, the box less its side `bearings`, on the face with the odd unit right and below. `hudDiscGeometry` projects both for a canvas.

```ts
import { createHudDisc } from "@andornaut/game-kit/runtime/web/ui/dom/hudDisc";

const pause = createHudDisc(document, {
  bearings: PAUSE_ICON_BEARINGS,
  getAction: () => ({ activate: openPause }),
  icon: pauseGlyph,
  name: words.pause,
  rule: HOLD_RULE,
  size: "large",
  sizes: HUD_DISC_SIZES,
});
hud.element.append(pause.element);
const { face } = pause.size();
hud.arrange({ gap: "small", width: face }, [
  { element: pause.element, role: "navigation", size: { height: face, width: face } },
]);
```

Ada's Pause plays its press frames and then its held pose, three 35 px frames of 60 ms each cut as one strip, with `pressedStrip: true` on the disc and this in its stylesheet:

```css
.ada-pause {
  --ui-hud-disc-image: url("/art/ui/pause-rest.png");
  --ui-hud-disc-pressed-strip: url("/art/ui/pause-pressed-strip.png");
  --ui-hud-disc-pressed-frames: 3;
  --ui-hud-disc-pressed-duration: 180ms;
}
```

**Disc faces.** `setHudDiscFaces({ reducedMotion }, faces, disc)` shows a disc's art faces as image URLs: `rest`, `focus`, `pressed` and `disabled` (`--ui-hud-disc-image` and its variants) and `pressedStrip` (`{ url, frames, durationMs }`, the `--ui-hud-disc-pressed-*` properties). A face left out shows the kit's for that state. With a strip the disc takes `data-ui-hud-disc-pressed-strip` and plays it, over `0ms` when `reducedMotion` is true; without one it presses in its pressed face or fill. Each call replaces the faces set before, and the returned function removes them and restores the strip mark the disc was made with. A strip of fewer than two frames or a nonfinite duration throws `RangeError`. Supply a prebuilt strip with equal-sized frames side by side. `runtime/ui/hudDisc` `pressedStripTiming(durations)` gives its `frames` and `durationMs`: every frame but the last must last as long as the first, since the CSS shares the time equally, and the last holds. The timing helper throws `RangeError` for fewer than two frames, unequal durations before the last frame, or any nonpositive or nonfinite duration.

**Held discs.** `bindHudDiscHeld({ onHeld, accepts?, pointerTypes? }, disc)` makes a disc a continuous control the player holds, such as a touch Jump or Use. `onHeld(true)` runs when the first pointer goes down on it and `onHeld(false)` when the last pointer holding it lifts or is cancelled, on `release()`, `dispose()`, window blur or a hidden page. Any number of touches may hold it, beside touches on other controls, and each holds it until it lifts, wherever it moves. The binding marks the disc `data-ui-hud-disc-held` (`HUD_DISC_HELD_ATTRIBUTE`), for which `hudDisc.css` sets `touch-action: none` on its button and its press area (its hit area, or its action group's `::before`), so the browser never takes the touch for a pan or zoom and cancels it, and the touch keeps its implicit pointer capture on the button; `dispose()` removes the mark. Other Kit presses keep their own rules: a discrete control's hold (`bindHoldActions`, the action root) ends once the press moves past its slop or the browser cancels it, a slider row leaves vertical pans to the browser (`touch-action: pan-y`), and buttons, form rows and other discs keep `touch-action: manipulation`. Touches, pens and the primary mouse button hold, whatever the primary pointer (`(pointer: coarse)` or fine), so a touch on a laptop with a touch screen and a trackpad holds as on a phone. `pointerTypes` (`HudDiscPointerType`s, every one by default) limits the types that hold, such as `["pen", "touch"]` where the game takes mouse buttons itself: a press of another type holds nothing and the disc leaves it alone, though the browser's hit test still puts it on the disc's button. Empty `pointerTypes` or an unknown type throws `RangeError`. `accepts()` (the game's readiness and modal guards), a disabled or `aria-disabled` disc or an inert ancestor refuses a new hold. The disc paints pressed while held, and a held press's release click is consumed, so a hold never also activates the disc's action. Keyboard and accessibility clicks keep the action. Leave a held disc out of the root's `bindHoldActions` resolver: the discrete hold rule applies to discrete controls, and a held disc is continuous. `held()` says whether it is held.

The Kit neither hides nor disables a disc by pointer: `hudDisc.css` has no pointer media query, and a disc the game hides (`hidden`) takes no press of any type, so a touch there reaches whatever is under it. A game that shows or hides touch discs by `coarsePointer` (`runtime/web/input/dom/coarsePointer`, the primary pointer) misses the touch screen of a device whose primary pointer is fine; `touchScreen(window)` from the same module is whether the device has a touch screen at all (`(any-pointer: coarse)` or `navigator.maxTouchPoints`), for keeping touch discs pressable there with `pointerTypes: ["pen", "touch"]`. Whether they also show stays the game's.

```ts
const jump = createHudDisc(document, { ...JUMP_DISC, getAction: () => null, name: words.jump });
const jumping = bindHudDiscHeld(
  { accepts: () => scene.playing(), onHeld: (held) => input.setJump(held) },
  jump,
);
scene.onPause(() => jumping.release());
```

**Hit area.** `setHudDiscHitArea({ top, right, bottom, left, round?, awayFrom? }, disc)` takes a `HudDiscHitArea` from `runtime/ui/hudDisc` and extends the press area of a disc the game places itself, outside an action group, past its face by each side's length in base px at `--ui-unit`, such as a touch Jump's to the screen's corner. It writes `--ui-hud-disc-hit-top`, `-right`, `-bottom` and `-left` (default 0), which `hudDisc.css` reads on the button's `::before`: an unpainted box that takes no layout, so a press there is on the button for the browser's hit test, `bindHudDiscHeld` and the action root's hold rule and slop alike, while the face, the press dip and the focus ring stay on the disc. The area is that rectangle by default. `round: true` makes it the ellipse inscribed in the rectangle, a circle where the reaches make a square, drawn as a polygon of `HUD_DISC_ROUND_SIDES` (96) sides with its corners on the ellipse. `awayFrom`, a neighbouring control's centre in base px from this disc's face centre, cuts the area along the line midway between the two centres and keeps the disc's side, so a diagonal pair such as Jump and Use, each given the other's centre, meet along that line and never overlap. A round or cut area is clipped to its outline with `--ui-hud-disc-hit-outline` (a `clip-path` polygon from the area's top-left corner in base px at `--ui-unit`), and the browser's hit test takes exactly that shape. The face always presses. `runtime/ui/hudDisc` gives the same shape without a DOM: `hudDiscHitOutline(size, area)` is the outline's corners in base px from the face's centre (undefined for a plain rectangle) and `hudDiscHitAreaContains(size, area, point)` says whether a point there presses, for a game's own pointer routing or tests; `checkHudDiscHitArea(size, area)` validates. Each call replaces the area set before, the disc's `setSize` sets it again at the new size, and the returned function removes it. A side that is not finite and nonnegative, a `round` that is not a boolean, or an `awayFrom` that is not finite, is the face's centre or is so near that the cut would cross the face throws `RangeError`, before any change; `setSize` to a face the cut would cross throws the same way. An action group's action keeps the group's press area and ignores the extension, so a group's areas never overlap. Outside a group the game keeps its discs' areas apart from each other and from other controls, as the [shared policy](https://github.com/andornaut/games-workspace/blob/8442c6ceae710a9c74614af607596ef1f83dc57f/docs/design/game-policies.md#controls-and-input) requires, with `awayFrom` where two would overlap: where two areas overlap, the later in paint order takes the press. A press area may reach into the safe-area band toward a screen corner, since the canvas stays full-screen there and only the drawn controls move inward. A clipping ancestor clips the extension. Set the area again whenever the game moves the disc.

```ts
// Jump's area reaches the view's bottom-right corner; Use's centre is 80 left of and above
// Jump's, and each area is cut along the line midway between the two.
setHudDiscHitArea(
  { awayFrom: { x: -80, y: -80 }, bottom: toCorner.y, left: 63, right: toCorner.x, top: 63 },
  jump,
);
setHudDiscHitArea({ awayFrom: { x: 80, y: 80 }, bottom: 62, left: 63, right: 62, top: 63 }, use);
```

**Navigation entry.** `runtime/web/ui/dom/navigationControl` makes the one entry control (Pause in game, Menu on the title, Exit where it closes the app, `NavigationMode`) with a look per mode: `{ name, glyph?, faces? }`, its player-text accessible name, decorative glyph (such as an SVG from the game's control glyphs, in `currentColor`) and a disc's faces. `createNavigationDisc(document, { ...hudDiscOptions, looks, mode, reducedMotion })` is a HUD disc and `createNavigationButton(document, { ...buttonOptions, looks, mode })` a square icon button in the caller's appearance and skin. `setMode(mode)` shows that mode's name, glyph and, on a disc, faces through `setHudDiscFaces` with `reducedMotion()` read then, and sets `data-ui-navigation` to the mode. Every glyph is added once into one decorative box (`ui-navigation-glyphs`, `NAVIGATION_GLYPHS_CLASS`) and only the current one shows, so a mode change never replaces an element a press is on. Load the opt-in `navigationControl.css` with `hudDisc.css` for a disc or `controls.css` for a button: the glyph box and each glyph fill the icon box (the disc's icon box, or the button's content slot, which the caller sizes), and every glyph but the current one is hidden. The user agent's `[hidden]` rule matches only HTML elements, so without the stylesheet every SVG glyph shows. `mode()` reads the current mode. A mode without a look throws `RangeError`. The action, availability, placement and which mode applies stay the caller's.

```ts
import { createNavigationDisc } from "@andornaut/game-kit/runtime/web/ui/dom/navigationControl";

const entry = createNavigationDisc(document, {
  getAction: () => ({ activate: () => openMenu(entry.mode()) }),
  looks: {
    menu: { faces: MENU_FACES, glyph: controlGlyph("menu"), name: words.menu },
    pause: { faces: PAUSE_FACES, glyph: controlGlyph("pause"), name: words.pause },
  },
  mode: "menu",
  reducedMotion: () => settings.reducedMotion,
  rule: HOLD_RULE,
  size: "navigation",
  sizes: HUD_DISC_SIZES,
});
onPlayStart(() => entry.setMode("pause"));
```

## Slider

`runtime/web/ui/dom/slider` `createSlider(document, options)` with `slider.css` (load it after `formRow.css`) makes a slider row for the `createFormRows` list. The first line uses the list's columns and holds the optional state-free `icon`, the `label` and optional `note`, and the value word `getState().value` (player text, such as 50% or Muted) in the value column, placed as the list places a state word (`value.state` and `value.bearing`, so `"end"` puts its ink's right edge on the column's). Under that line the lane spans the row's content, `layout.gap` below it and `layout.inset` in from its sides. The row is `role="slider"` with `aria-valuemin` 0, `aria-valuemax` `steps`, `aria-valuenow` the step and `aria-valuetext` the value word. ArrowLeft and ArrowRight move one step, as do the keys at A and H (left) and D and L (right) by `KeyboardEvent.code`, and Home and End move to the ends. Up and down keys stay with focus navigation. A mouse or pen press anywhere on the row drags the thumb's centre along the track. A touch drags once it travels `slop` base px sideways, a tap sets the step where it lifts, and a vertical travel is left to the browser's scrolling (`touch-action: pan-y`). `change(step)` sets the value and `commit(step)` follows a key change or an uncancelled drag or tap. With `getState().refused` the row is `aria-disabled`, keeps its focus and value, shows the disabled art and plays `refusal` on a press, a drag or a step key. `refusal` is a `SliderRefusal` (`ButtonRefusal<HTMLElement>`). The form `{ cue, reducedMotion }` plays the `refusalCue` `refuse` on the row, restarting a cue already playing there, and `{ refuse, reducedMotion }` calls the game's `refuse(reducedMotion, control)` in its place on every refusal, with `reducedMotion()` read at that refusal and the slider row, as the pager and standard buttons do. The slider then never calls the kit cue's `refuse`, `refusing` or `stopRefusal`, and the game owns its cue's replay and stopping. `active()` is the caller's guard.

The game's art keeps its locked size. The `layout.art` option gives the thumb's size and the track's height and three-slice caps (one art pixel per unit), and the game sets `--ui-slider-track-image`, `--ui-slider-fill-image` and `--ui-slider-thumb-image`, their `-disabled-image` variants and `--ui-slider-thumb-pressed-image`. The track is the lane's width rounded down to a whole unit and the thumb's offset a whole unit, a half rounding right. The fill runs to the thumb's right edge. `layout.height` sets the row's least height where it differs from the list's. In a placed list (`createFormRows` `place`), `layout.line` is the first line's height, which places the lane. The lane, track, caps, fill and thumb are whole CSS px between projected edges, the thumb and fill again at each refresh, and a press maps to units through the track as drawn, so it holds through a scaled root. Inside a theme root the row has a clear idle face and takes the pressed and disabled slots, filling the row only, with system fills in forced colours. `controls.css` draws the row's [focus ring](#action-groups-and-ui-theme), themed or not. `runtime/ui/slider` holds the pure steps and geometry in `sliderStepForKey`, `sliderThumbOffset`, `sliderStepAt`, `sliderLane`, `sliderGeometry` (projected through an `ActionProjection` for a canvas) and `sliderPresentation`.

```ts
import { createSlider } from "@andornaut/game-kit/runtime/web/ui/dom/slider";

const music = createSlider(document, {
  change: (step) => setMusicVolume(step / VOLUME_STEPS),
  commit: () => saveSettings(),
  getState: () => ({
    refused: settings.muted,
    step: volumeSteps(settings.musicVolume),
    value: settings.muted ? words.muted : words.volume(volumePercent(settings.musicVolume)),
  }),
  icon: musicIcon,
  label: words.music,
  layout: { art: SLIDER_ART, gap: SLIDER_GAP, height: SLIDER_ROW_HEIGHT, inset: { left: 2 } },
  // playRefusal(reducedMotion, control), the game's cue; or { cue: REFUSAL_CUE, reducedMotion }
  refusal: { reducedMotion: () => settings.reducedMotion, refuse: playRefusal },
  slop: TAP_MAX_DISTANCE,
  steps: VOLUME_STEPS,
});
rows.element.append(music.element);
```

## Crash screen actions

For the DOM action group's ordering rules, see [Action groups and UI theme](#action-groups-and-ui-theme). The crash screen places Reload after its optional developer details and centres Copy in its own row. With `reloadPlacement: "actions"` (`CrashReloadPlacement`, default `"panel"`), Copy leaves the details for one action row after them, Copy then Reload, centred as a group 16 px apart, and Reload sits alone and centred in that row without details. An unknown placement throws `RangeError` from `installCrashScreen`. A crash button shows its press only through `data-ui-pressed`, never `:active`, in normal and forced colours. Each button's action carries `beginPressFeedback`, which marks the button for each press the Kit's dispatchers admit: a mouse, pen or touch press through its hold binding, from pointerdown until the press ends, is cancelled, leaves the button or moves past the slop, and Enter or Space through `foregroundInput`, from keydown until the keyup and at least `KEY_PRESS_CUE_MS`. Without `foregroundInput`, Enter and Space stay native and show no press. Nothing else marks the button. The details summary stays native and has no press face; `:active` there only hides its focus ring. `CrashScreenOptions.words` defaults to `CRASH_TEXT` from `runtime/web/crash/crashModel`: "Something went wrong", "The game stopped. Reload to play again." and Reload. A game passes `words` only to word the screen otherwise.

## Explicit pointer-release actions

`runtime/web/input/dom/holdActions.bindHoldActions` accepts optional `activation: "pointer-release"` with `resolvePointer(event)`, `pointerTarget` and `onPressChange(actionOrNull)`. This mode owns both short-release activation and hold dispatch. Replace any parallel custom pointerup action listener. The default mode continues to add holds to caller-owned native clicks. Both use the caller's explicit `HoldRule`. There is no numeric duration default.

`allowNonPrimaryTouch: true` additionally admits nonprimary touch contacts with button zero, so a UI action can work while other fingers hold continuous controls. Omission or false retains primary-only eligibility. Nonprimary mouse or pen contacts and nonzero buttons remain excluded. Both modes retain one owned UI gesture, captured/current guards, cancellation and matching release-click suppression. The policy is validated and captured when binding.

`resolvePointer` supplies physical hit acceptance at down, move, release and hold dispatch using the latest pointer event. It must agree with `resolve(originalElement)` on the element and logical identity. `HoldAction.identity` uses `Object.is`. Omission uses the element. Change identity when a retained element represents a different logical control. The control remains inside the owned root, but an explicit document `pointerTarget` can observe coordinate-based regions whose DOM lets presses reach a canvas. Pointer observation does not prevent defaults, stop propagation or change pointer capture. Keep those policies in the caller. When a pointer-release touch tap moves focus and exposes a different target under that contact, the binding protects the restored focus from the matching touch-derived compatibility mousedown default in browsers that expose its provenance. Other inputs keep their normal defaults.

`HoldAction.ownAriaDisabled: "refusal-feedback"` explicitly permits the original callback or hold override through that control's own ARIA refusal state. Use it only when the callback explains refusal without accepting the blocked action. Omission retains own-ARIA blocking. Both the current logical descriptor and, in pointer-release mode, the physical descriptor must permit it at dispatch. Native disabled state, inert, any disabled ancestor and a disabled binding root remain hard blocks. Availability, identity, modal/readiness guards, cancellation and release-click suppression still apply. The attribute is never removed or rewritten.

The returned callable `HoldActionsBinding` disposes listeners. Its `cancel()` instead clears the current logical gesture, timer and pressed visual immediately while retaining only matching release suppression. Wire caller modal and readiness invalidation to `cancel`, rather than disposing and rebinding a persistent root. Captured/current guards and availability remain required. A notification source must actually report each invalidation. An `accepts` callback alone is not a subscription. Disposal ends interception, including suppression of subsequent clicks.

Short releases and holds consume their corresponding native compatibility click inside the owned root. A pointer-specific witness follows that owned gesture across native event tasks and ends on a new pointer down, the matching pointer click, blur or disposal. Pointer-release mode also clears it on page hiding. The pointerless MouseEvent fallback remains confined to the release task. Tie disposal to the owned root lifetime. Disposal ends interception. Detail-zero keyboard/accessibility clicks and unrelated controls or pointers retain their existing handlers. No click is synthesized. Coordinate routing preserves underlying continuous input. It does not claim that the underlying game must accept the action.

`LoadingFailureContext` and `CrashScreenOptions` optionally accept `bindHoldAction(action)`, where `action` supplies the original `element`, `available` and `activate` closure, and for crash buttons `beginPressFeedback`. The caller binds its guard and rule, passes `beginPressFeedback` on with the action (both Kit `bindHoldAction`s do), and returns a disposer. Retry retains its busy, state and generation checks and disposes the binding with its view. Crash Reload and developer Copy use their existing semantic callbacks and page lifetime. Native disclosure and text selection remain native. Omitted, both use the root-free `bindHoldAction` of `runtime/web/ui/dom/actionRoot`: Retry, Reload and Copy hold for the Kit's 500 ms with no action root above them, and a game root elsewhere that refuses presses does not stop them. Pass `(action) => bindHoldAction({ holdMs, slopPx }, action)` for the game's own rule. The [graphics status](#graphics-status) Copy binding has no default.

## Canvas press isolation

`keepPressesFromCanvas(element)` from `runtime/web/input/dom/canvasPresses` keeps each press that starts on page UI over or beside the canvas from the canvas engine's window listeners: it stops every `CANVAS_PRESS_EVENTS` event (`mousedown`, `touchstart`) from bubbling past `element`, which Phaser takes on the window for a press outside its canvas. The default stays, so focus, clicks and scrolling are unchanged, and capture-phase listeners, such as the Kit's, and pointer events still see the press. Releases are left alone, so a press that started on the canvas still ends there. It returns the removal. The modal frame applies it to its root.

## List drag guard

The release witness above covers its registered action element. A drag that starts on a disabled or refused row, or crosses rows, ends in a native click on the rows' common ancestor, which no action owns. `bindListDragGuard(options, list)` from `runtime/web/input/dom/listDragGuard` is the opt-in list-scoped witness for that click. A primary press anywhere in `list` that travels past `tapMaxDistance` base px, at the list's `--ui-unit` when it goes down, is a drag. The guard rejects the drag's click inside `list`: a click with a pointer ID matches the drag's pointer, and a click without one (a legacy MouseEvent) matches within `legacyMs` of the release on an element containing the release target or point. Both values come from the caller, with no defaults. The witness ends at the matching click, any new pointer down, blur, page hide or disposal.

Detail-zero keyboard and accessibility clicks, other pointers' clicks, clicks after a new press and taps within the distance pass. Pointer events keep their defaults and capture, so native and touch scrolling are unchanged. Holds stay with `bindHoldActions`, which still consumes its own release click. The returned function removes the listeners. Bind it on each list. Lists without it are unchanged.

```ts
import { bindListDragGuard } from "@andornaut/game-kit/runtime/web/input/dom/listDragGuard";

// Ada's Station: one guard per paged list, at its scroll drag threshold.
const unguard = [shopStock, jobList, projectList].map((list) =>
  bindListDragGuard({ legacyMs: LEGACY_CLICK_MS, tapMaxDistance: SCROLL.dragThreshold }, list),
);
```

## FPS readout

The Kit places and draws the FPS readout. `mountFpsReadout(options, document)` from `@andornaut/game-kit/runtime/web/ui/dom/fpsReadout` appends it to `<html>` after `<body>` and returns `{ setVisible, setLoopState, dispose }`. The options are `{ sample, intervalMs, format?, idleText?, theme }`: `sample()` reads the frame rate, such as `() => game.loop.actualFps`; the interval is a positive 32-bit integer in milliseconds; the default renders the rounded FPS as a number, and `format(roundedFps)` supplies units or text. `theme` is the game's look: `panel` and `text` colours (`0xRRGGBB`, `#rrggbb` or `#rrggbbaa`), the `label` text role's `{ size, lineHeight, weight }` and a CSS `fontFamily` list. The mount writes them on the readout as `--ui-fps-readout-panel`, `--ui-fps-readout-text`, `--ui-fps-readout-font-family` and `--ui-text-label-*`; the readout is outside the game's UI layer, so the lengths are CSS px. An invalid interval or theme throws `RangeError` before anything is added.

`ui.css` styles `FPS_READOUT_CLASS` (`ui-fps-readout`): fixed at the window's bottom-right corner, `calc(env(safe-area-inset-right, 0px) + 8px)` from the right and `calc(env(safe-area-inset-bottom, 0px) + 8px)` from the bottom, on the screen's own safe-area edges. The frame turn turns `<body>`, not the readout, and the play view does not move it, so it may sit over a letterbox bar. At `z-index: 2147483647` beside `<body>` it draws over every page layer, modal cards, the update offer card and the crash screen included; only the browser's top layer (a native modal dialog or a fullscreen element) covers it. It takes no presses (`pointer-events: none`) and is `aria-hidden`, since a diagnostic that changes several times a second is not announced.

Call `setVisible(setting)` with the initial setting and on changes. The readout starts hidden, samples immediately on show, and refreshes on the document's clock while shown. Repeated calls with the same visibility preserve the current interval. Call `dispose()` to stop sampling and remove the readout.

Pass each state from [frame demand](pwa-integration.md#frame-demand) to `setLoopState(state)`. `"idle"` shows `idleText` (`"Idle"` by default) at once, and `"hidden"` keeps the last text; neither samples. `"running"`, the state at mount, samples at once and on each interval.

```ts
import { mountFpsReadout } from "@andornaut/game-kit/runtime/web/ui/dom/fpsReadout";

const readout = mountFpsReadout(
  {
    format: (fps) => `${fps} FPS`,
    intervalMs: 500,
    sample: () => game.loop.actualFps,
    theme: { fontFamily: "monospace", label: LABEL_ROLE, panel: "#000000b3", text: PAGE_TEXT },
  },
  document,
);
readout.setVisible(settings.fpsCounter);
```

`FPS_COUNTER_TEXT` from the pure `@andornaut/game-kit/runtime/ui/fpsCounter` is the Settings toggle's shared copy: `label` ("FPS counter") and `note` ("Shows FPS in the bottom right."), the help text below the label. A game's settings model and layout import it there, outside its DOM layers.

## Graphics status

Use `mountGraphicsStatus({ bindHoldAction, build, getContext }, parent)` or `mountGraphicsStatus({ build, createCopyAction, getContext }, parent)` from `@andornaut/game-kit/runtime/web/view/dom/graphicsStatus` in Settings. `build` is the version or build label, text that the status wraps in a `game-kit-graphics-build` span or the game's own element, which it moves into the row and removes on `dispose()`. The row puts the build label first, the status second and Copy diagnostics third, in reading and focus order. Return the live context from the renderer, or `null` before it is ready. Call the view's `refresh()` when Settings opens and the renderer changes, then `dispose()` when the owner is removed. It reports the API separately from estimated acceleration. Explicitly identified GPU families report Hardware and known rasterizers report Software. Canvas 2D, loss, missing debug information and unrecognized names leave acceleration Unknown.

Pass exactly one of `bindHoldAction` and `createCopyAction`, so Copy always holds for the Kit's rule; passing neither or both is a type error. `createCopyAction({ label, activate })` returns an `element` and `dispose()`. Use the existing game button action binding to dispatch `activate` once. With `bindHoldAction` the Kit makes a native button. The status adds the `game-kit-graphics-copy` class to either, and `ui.css` draws it as an underlined text action in the surrounding font and colour. Keyboard focus draws the Kit focus ring and a press thickens the underline. The row (`game-kit-graphics-row`) inherits its container's font and colours and wraps at the available width; `GRAPHICS_STATUS_CLASSES` names these classes. The view exposes its parts in reading order, `build`, `summary`, `copy`, then `feedback` and `manual` (the manual copy field), for the game's layout, so a game reads them there rather than querying the status's markup.

`bindHoldAction` has no default, since `graphicsStatus` sits below `actionRoot` in the source bands. Pass `bindHoldAction`, the game action root's `ActionRoot.bindHoldAction`, to bind the Kit's copy button to that root, or the root-free `bindHoldAction` from `runtime/web/ui/dom/actionRoot` when the status is built before its root. Its holds, keys and native clicks then pass the admission of the action root above it at each press, so Copy refuses while a modal over the root, such as install steps, holds input, as every other Kit action does. The binding's `available` is false while a copy runs and after `dispose()`, which unbinds it. A `createCopyAction` control is the caller's to bind, for example with the root's `button`.

Copy diagnostics writes to the clipboard through `copyText` (`runtime/web/ui/dom/copyText`) and shows "Diagnostics copied." in `feedback` for 3 seconds, or reveals a read-only field for manual copy. The manual copy and failure messages stay until the next copy. If focus remains in the row, the fallback selects the text and scrolls the field into view. Driver text only appears in that user-initiated path. For callers that need the underlying reads, `readGraphicsStatus(context)` returns the API and acceleration and `formatGraphicsDiagnostics(context)` returns copy text. Neither sends telemetry.

## Safe-area edges

On a notched phone the canvas stays full-screen and only HUD and edge controls move inward. The turned-frame stylesheets `runtime/web/view/frameTurnLandscapeGame.css` and `frameTurnPortraitGame.css` set `--inset-top`, `--inset-right`, `--inset-bottom` and `--inset-left` on `:root` to the safe-area insets on the page frame's own edges, which the frame turn moves. Each is registered as a `<length>`, so it computes to CSS px. The frame, and the canvas in it, covers the whole screen turned and unturned; neither stylesheet pads it.

`ui.css` defines the offsets HUD and edge controls keep from the screen's edges on `:root`, from the frame's `--inset-*` or else `env(safe-area-inset-*)`:

- `--ui-edge-offset-left` and `--ui-edge-offset-right` are both the larger of the left and right insets, so the layout does not shift when the phone turns over.
- `--ui-edge-offset-top` and `--ui-edge-offset-bottom` are the top and bottom insets.

Add a control's own distance to its edge's offset, such as `right: calc(var(--ui-edge-offset-right) + 8px)`. `mountTopProgressBar` places its host `--ui-edge-offset-top` below its parent's top, and the [FPS readout](#fps-readout) keeps 8 px from the screen's own safe-area edges, unturned. The Kit places no other control at a screen edge: HUD discs, the navigation entry, touch controls and full-screen modal frames sit where the game puts them, so the game applies the offsets there. A full-screen modal frame's `content` rect is `safeRect(edgeOffsets(insets), margin, view)`.

For layout computed in script, such as HUD drawn in the canvas, `readFrameInsets(document)` from `runtime/web/view/dom/frameAxes` reads the frame's `--inset-*` in CSS px, and throws without a turned-frame stylesheet. Read it again when the frame resizes or turns, such as in a `followFrameTurn` refit. `followFrameInsets(document, listener)` in the same module calls `listener` with the insets now and whenever they change, rechecked on each window and visual viewport resize and frame turn mark, and returns an idempotent stop function. `runtime/view/playView` turns them into logical px (`safeInsets`) and applies the same rule (`edgeOffsets`, `hudRect`, `safeGameArea`); see [Play view](integration-contracts.md#play-view).

```ts
import {
  hudRect,
  logicalView,
  safeInsets,
  viewScale,
} from "@andornaut/game-kit/runtime/view/playView";
import { readFrameInsets } from "@andornaut/game-kit/runtime/web/view/dom/frameAxes";

const area = { align: "centre", base: { height: 360, width: 720 }, edge: 12 } as const;
const css = { height: canvas.clientHeight, width: canvas.clientWidth };
const hud = hudRect(
  area,
  safeInsets(viewScale(area.base, css), readFrameInsets(document)),
  logicalView(area.base, css),
);
```

Layout captures and layout fixtures use the base view and `NOTCHED_PHONE` from `runtime/web/view/layoutViews`. Rules that judge what the player can see on any supported screen use `largestLogicalView(orientation, base)` from the same module (see [Testing fixtures](../guides/development.md#testing-fixtures)).
