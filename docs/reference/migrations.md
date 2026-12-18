# Migration and release notes

Check the entries for the versions you are crossing. Historical entries use the public paths and behaviour of their release.

[Reference](README.md)

## Crash press faces in 0.181.0

- `crash.css` draws a crash button's press only from `data-ui-pressed`
  (`.crash-button[data-ui-pressed]`, in normal and forced colours) and no
  longer from `:active`. The touch-only press tracker is gone: each crash
  button's action now carries `beginPressFeedback`, and the Kit's dispatchers
  mark the button for every admitted press, mouse, pen and touch through the
  hold binding, and Enter and Space through `foregroundInput`.
- Delete game crash press rules that use `:active`, such as
  `.crash .crash-button:is(:active, [data-ui-pressed])`, or reduce them to
  `[data-ui-pressed]`. A `:active` that only hides a focus ring may stay.
- A custom `CrashScreenOptions.bindHoldAction` passes the whole action on, or
  spreads it, so `beginPressFeedback` reaches the Kit binding; one that rebuilds
  `{ activate, available, element }` shows no pointer press. `HoldActionBinding`
  actions now include the optional `beginPressFeedback`, which the root-free
  `bindHoldAction` and `ActionRoot.bindHoldAction` forward.
- Pass `foregroundInput` to `installCrashScreen` for an Enter or Space press
  face. Without it the keys stay native and show none.

## Form row gap, API names, build inputs and persistent storage in 0.180.0

- Remove `gap` from `FormRowLayout`. Set the row gap with
  `spacing: { pairGap, rowGap }` (`FormRowSpacing`, preferred values
  `FORM_ROW_SPACING`). Without `spacing`, rows sit
  `ACTION_GAPS.standard.stack` apart. `spacing.pairGap` also replaces
  `value.gap` and sets the label-to-note gap, so a list moving from `gap` to
  `spacing` passes its old `value.gap` as `pairGap`. A layout that already sets
  `spacing` only drops `gap`, which `spacing.rowGap` already overrode. In
  Archie, `src/home/settings.ts` deletes `gap: SEPARATOR_BAND` from
  `SWITCH_ROWS`, `gap: 0` and its comment from `settingsFormRows`, and the
  now unused `SEPARATOR_BAND` import; the placed geometry is unchanged.
- Call `formRowsGeometry(context, layout)`: the context (`width`, `rows`,
  `origin`, `project`, `artPixel`) now comes first.
- Import `readDrawnFrameTurn(document)` from
  `runtime/web/view/dom/frameAxes` for the turn `<body>` is drawn at, in place
  of that module's `readFrameTurn`. `readFrameTurn(root)` from
  `runtime/web/view/dom/watchFrameTurn`, the turn the watcher marked, keeps its
  name.
- Import `mountGraphicsStatus`, `readGraphicsStatus`,
  `GRAPHICS_STATUS_CLASSES` and their types from
  `runtime/web/view/dom/graphicsStatus`. `runtime/web/view/graphicsStatus` is
  no longer exported.
- Call `precacheFingerprint(policy, contentHashes, byteSizes?)` without a
  fourth argument. The build-side `verifiedJsonBodies` fingerprint input is
  gone; installed manifests that list `verifiedJsonBodies` remain readable.
- `precachePlugin` fails the build unless `policy.hashedAssetPrefix` is Vite's
  `build.assetsDir` as a root-relative directory, `/assets/` by default.
  It checks this first in `configResolved`, so a test that calls the hook with a
  fake resolved config must include `build.assetsDir`.
- `precachePlugin` and `hashedIconsPlugin` fail for a web app manifest that is
  not JSON, a manifest icon `src` that is not root-relative and a public file
  or icon URL outside the public directory. `build/precacheList`'s
  `webManifestIconUrls` throws a `TypeError` for such a `src` instead of
  skipping it.
- With `publicDir: false`, a linked public file counts as missing instead of
  being read from the file system root. Current Ada, Archie and Chibi build
  configurations need none of these changes.
- `requestPersistentStorage(manager)` from `runtime/web/pwa/storagePersistence`
  drops its `installed` parameter. It asks once at boot, installed or in a
  browser tab, unless `persisted()` reports the storage kept already, and no
  longer resolves `browserTab`. The build installer no longer calls
  `persist()`, and the launch's storage manager needs only `estimate()`. Use
  `NonNullable<Parameters<typeof requestPersistentStorage>[0]>` for a storage
  manager.
  - Call `void requestPersistentStorage("storage" in navigator ? navigator.storage : undefined);`
    in place of the two-argument call: Ada's and Chibi's `setupPhoneApp` in
    `src/pwa/index.ts` drop `pageRunsAsApp(window)` and its now unused import,
    and Archie's drops `installFlow.state() === "installed"`. Replace each
    call's "never in a browser tab" comment.
  - Ada's `src/pwa/index.test.ts` expects `requestPersistentStorage` called
    once with `undefined` for both the app and the tab.
  - Archie's `src/README.md` Persistent storage entry describes the ask at boot
    in every context and Firefox's prompt in a tab, in place of "A browser tab
    never asks".

## Layout and input type names in 0.179.0

Use the supported types or function results below for explicit annotations.

- `FormRowAlign` and `FormRowSides` come from `FormRowLayout["align"]` and
  `FormRowLayout["padding"]`. Use `NonNullable<FormRowLayout["value"]>["state"]`
  for `FormStatePlacement`.
- Use the return types of `followOnePress` and `sliderLane` for `OnePressStep`
  and `SliderLane`. Use `ModalFrameLayout["close"]` for `PlacedModalClose`.
- Narrow `ActionArrangement<K>["actions"][number]` by `hidden` for
  `HiddenAction`. Use `ActionGridContext["cellWidth"]` for `ActionCellWidth`.

Use `NonNullable` on optional properties when defining a required value.

## Build and browser helper types in 0.179.0

Remove named imports of `DirectiveName`, `AppPlatform`, `MediaQueryLike`,
`LaunchTimers`, `LaunchStorage`, `InstallStepsEntry`, `LocalStorageHost`, and
`StoredSwitch`. Explicit annotations can use the following types.

- `keyof Directives` and `keyof typeof APP_WINDOW_CLOSES`
- `ReturnType<InstallHost["matchMedia"]>`
- `LaunchPage["timers"]` and `LaunchPage["storage"]`
- `InstallStepsText[keyof InstallStepsText]`
- `Parameters<typeof pageLocalStore>[0]` and `ReturnType<typeof encodeSwitch>`

## Default jump scripts in 0.179.0

Omit `jumps` from movement-map options to use the built-in jump scripts.
Read the resolved scripts from `map.options.jumps` when inspecting an
existing map. The standalone `DEFAULT_JUMP_SCRIPTS` export is private.

## Build and storage type names in 0.179.0

Remove named imports of `GameViteOptions`, `StorageManagerLike`, and
`StoragePersistence`. Use `Parameters<typeof gameViteConfig<Modules>>[0]`
for build options, `NonNullable<Parameters<typeof requestPersistentStorage>[1]>`
for a storage manager, and `Awaited<ReturnType<typeof requestPersistentStorage>>`
for the request result.

## Terrain type names in 0.178.0

Remove named imports of `MapRange` and `TraversalWork`. For explicit
annotations, derive the range from `MapEdge<Id>["launch"]` and the
work counters from `TraversalResult<Id>["work"]`.

## Movement-map track climbs in 0.178.0

Remove `trackStart` from movement-map build options and remove
`"track-climb"` comparisons from edge filters. Keep filtering `"climb"`
where ordinary climbs are disallowed. Maps built without `trackStart`
keep their routes and canonical hashes. A build that opted in loses
those rise-and-drop edges and can produce different routes, edge IDs
and hashes.

## Storage fixture options in 0.177.0

Remove named imports of `StorageFailures` from `test/storageFixture` and
`test/dom/failingLocalStorage`. Both fixtures still infer the same options.
For an explicit shape, use `NonNullable<Parameters<typeof storageFixture>[0]>`
or `NonNullable<Parameters<typeof failingLocalStorage>[0]>`.

## Phaser fixture types in 0.177.0

Remove named type imports from `test/phaser/sceneStub` and
`test/phaser/loaderStub` and let the fixture calls infer their shapes. For
explicit scene annotations, use `ReturnType<typeof sceneStub>` or
`ReturnType<typeof sceneStub<Overrides>>`. Read the spy and options types
from parameters 0 and 2, using `NonNullable` for the options when required.
Derive member types from the scene result, such as
`ReturnType<typeof sceneStub>["children"]["list"][number]`.

Use `ReturnType<typeof loaderStub>` for the loader and
`ReturnType<ReturnType<typeof loaderStub>["file"]>` for its file record.

## FPS counter copy in 0.176.0

Import `FPS_COUNTER_TEXT` from `runtime/ui/fpsCounter`. Keep importing
`mountFpsReadout` from `runtime/web/ui/dom/fpsReadout`.

## Camera and HUD import paths in 0.175.0

Import `readCameraFit` from `runtime/view/renderScale` and `HudDiscHitArea`
from `runtime/ui/hudDisc`. Keep importing the camera binding from
`runtime/view/phaser/cameraFit` and DOM HUD controls from
`runtime/web/ui/dom/hudDisc`.

## Input and font type names in 0.175.0

Remove named imports of `ListDragGuardOptions`, `LineType` and
`ForegroundSemanticKey`. Keep passing the same options to
`bindListDragGuard`, the same line metrics to `capTop`, and the same
`classifySemanticKey` callback in `ForegroundInputOptions`. TypeScript
infers these shapes from their callers.

## Modal title icons in 0.174.0

Remove `titleIcon` from `createModalFrame` options and remove selectors or
styles for its former title icon and text slots. Use the existing header start
slot for separate decorative content. Read the heading through `frame.title`
or `.ui-modal-title`. Ordinary titles keep their heading and labelled-by link
when `setTitle` changes their text.

## Movement query diagnostics in 0.174.0

Pass a `MapMask` to movement queries and remove the `onWork` callback and
imports of `MapQueryContext` or `MapQueryWork`. Query results and canonical
map hashes keep the same format.

## Phaser analyzer and animation types in 0.172.0

Use `phaserBuildProblems` and `shippedModules` from `build/phaserUses` for
reduced Phaser build checks. The named `flagBlocks` and `phaserUses` parsers
are internal.

Remove named type imports of `SheetAnimationOptions`, `FrameAtOptions` and
`FrameRepeat`. Inline animation options are still inferred from
`createSheetAnimations` and `frameAtMs`. The `frameAtMs` overloads and all
option and return shapes are unchanged.

## Save count validation in 0.171.0

Use `isNonnegativeSafeInteger` from `runtime/json` for nonnegative
safe-integer counts. Keep field-specific bounds and diagnostics.

## Map initializers in 0.170.0

`getOrInsertComputed(key, create, store)` passes the key to `create` on a miss.
Zero-parameter arrow callbacks still work. If an existing initializer observes
optional or default parameters, rest parameters or `arguments`, wrap it in
`() => create()` to keep calling it with no arguments.

## Precache graph helpers in 0.170.0

Remove imports of `bundleRoots`, `staticBundleDependencies` and
`deferredBundleFiles`. Replace preliminary precache hooks with the
[classification callbacks](#precache-classification-in-01680) introduced in
0.168.0. `bundleDependencies` remains available for independent walks with
caller-selected roots.

## Build implementation exports in 0.169.0

Use `contentHash(bytes)` for the eight-character build hash. `HASH_LENGTH`
is now internal. Remove named type imports of `LackingNames`,
`BundleOutputFile` and `PublicDirectory`. Their structures are still inferred
from `phaserUses`, `bundleRoots` and the `precachePlugin` publicFiles callback.

## Array removal in 0.169.0

`removeItem(item, items)` leaves the array unchanged if the item is absent.
It still removes the first matching item.

## Precache classification in 0.168.0

Both `updateGroup` and `groupedFirstInstall.archiveOnly` now receive
`(classification, url)`. For URL-only policy, use `(_classification, url)`
or wrap a named callback as `(_classification, url) => classify(url)`.

Remove preliminary bundle hooks that only collected these memberships:

- Archie can use `({ isEmittedOutsideStaticClosure }, url) =>
url.startsWith("/assets/art/") && isEmittedOutsideStaticClosure(url)` for
  `archiveOnly`. This includes runtime-loaded emitted art outside the import graph.
  Keep `deferDynamicImports: true` and adapt the existing update group callback.
- Chibi can take `{ isDynamicOnly }` in `updateGroup` and use `isDynamicOnly(url)`
  after the Phaser prefix check and before the archive-only art check. Adapt the
  URL-only art function with `(_classification, url) => archiveOnly(url)`.
- Ada can ignore the classification argument in both callbacks and keep its
  existing URL policies.

Both predicates use exact root-relative output filenames and the plain
`bundleRoots` graph at entry to the final precache hook. The grouped install
safety checks still use their expanded roots, including web manifest icons.

## Verified JSON families in 0.167.0

Remove `verifiedJsonBodies` from `precachePlugin` options. Newly produced
builds use ordinary per-URL JSON entries. Existing manifests and cached
families remain readable.

## Phaser loader progress in 0.167.0

Call `waitFor()` without a label and omit the type argument from
`watchLoader` and `LoaderWatch`. The wait trigger still selects the current
or next run for progress reporting. The unused `waited()` accessor is gone.

## Whole-build archive production in 0.167.0

Remove `wholeBuild: true` from `precachePlugin`. Use `updateGroup` for
static update groups or omit both options for per-file updates. Previously
produced whole-build archives and stored builds remain readable.

## Switch status placement in 0.166.0

Canvas switch status refreshes after synchronous form-row placement and
ink-spacing writes finish. Keep the ordinary layout calls together so their
writes share one paint. The explicit refresh remains available for caller
writes that the row does not observe.

## Internal defaults and lookups in 0.165.0

The security directive order, default public-file scan options, installed
display query and navigation mode list are internal constants. Existing
configuration options and exported type shapes are unchanged.

## Progress markup units in 0.165.0

Pass `unit: { x, y }` to `progressBarMarkup` when the markup uses scaled
coordinates. Use the same CSS length on both axes to replace a string unit.

## DOM control constants in 0.164.0

Fourteen implementation constants for glyphs, form notes and headings, HUD
disc size, pager parts, slider parts and modal elements are now private. The
rendered class names and attributes still work in existing stylesheet selectors.

## Form, loading and progress types in 0.163.0

Derive form-row presentation from `formRowPresentation` and DOM placement input
from `FormRowsView["place"]`. Derive the loading-attempt context from
`createLoadingAttempts` and the markup options and unit from
`progressBarMarkup`.

## Form-row types in 0.162.0

Derive heading options and views from `createFormHeading`. Derive gap and target
inputs from `fitFormRowGap`, `formRowTargets` and `fitFormRowTargets`. Use
`Parameters<typeof fitFormRowGap>[1][number][number]` for the row shape.

## Frame, input and presentation helpers in 0.160.0

Use `gateFrame` to apply the draw cadence and `outsidePressDown` to admit an
outside press. Use `arrangePager` and `pagerSize` for pager geometry and
`sliderPresentation` or `sliderGeometry` for slider art validation. Use
`crashGate` for crash admission and `appCannotClose` or `canExitApp` for
installed app window behavior.

## Achievement, line and save types in 0.159.0

Derive the award result from `Awaited<ReturnType<typeof manager.award>>` on your
achievement manager. Derive a preview from `previewAchievements`, a save load result
from `loadSave`, and line parts and parser options from `lineParts`. Use
`CompactCountOptions["units"][number]` for a compact count unit.

## Terrain, asset loading and utility scoring types in 0.158.0

Derive crumbling step inputs from `beginCrumblingStep` and `endCrumblingStep`,
and get support and contact types from `CrumblingWorld`. For image and font
types, derive options and results from the existing decoder, cache and font
factories. Use `Parameters<typeof curveValue>[0]` for a score curve and derive
scoring inputs and reason values from `scoreActions` and `ScoreDecision`.

## Build implementation types in 0.157.0

Derive a plugin's options from `Parameters<typeof plugin>[0]` using the
generated stylesheet, hashed icons, public files, security headers or web
manifest factory you call. Use `NonNullable` for optional options or nested
fields, such as `scan` on the public files options. Derive the hashed icons
result and Git source state from the return types of `hashIcons` and
`gitSourceState`.

## Hash and motion type names in 0.156.0

Use `ReturnType<typeof fnv1a64Hasher>` for the streaming hasher type and
`Parameters<typeof segmentAt>[0]` for a motion segment.

## Hosted dialogue exports in 0.155.0

Derive options from `Parameters<typeof createHostedDialoguePanel>[0]` and layout
context from `Parameters<HostedDialoguePanelView["layout"]>[0]`. Derive speaker
options and choice context from the corresponding option properties. Use
`HostedDialoguePanelView` for access to the panel parts.

Use the emitted `ui-dialogue-*` classes and `data-ui-dialogue-region` attribute
as CSS selectors. `DIALOGUE_CHOICE_STACK_CLASS` remains available.

## Loading failure text style names in 0.154.0

Use `LoadingFailurePresentation["text"]["body"]` for title or body text style
and `LoadingFailurePresentation["text"]["action"]` for Retry text style.

## Graphics diagnostics type names in 0.153.0

Derive `GraphicsStatus` and `GraphicsStatusView` from the return types of
`readGraphicsStatus` and `mountGraphicsStatus`. Derive `GraphicsCopyAction` and
`GraphicsCopyControl` from the parameter and return type of
`NonNullable<GraphicsStatusOptions["createCopyAction"]>`.

## Pager and layout type names in 0.152.0

Use `Parameters<PagerView["arrange"]>[0]` for pager arrangement options.
Use `LayoutComponentPorts<Schema>[Key]` for a component port in a layout schema.

## Close press colours in 0.151.0

Replace `buttonFocusFace` and `buttonFocusText` with `buttonPressedFace` and
`buttonPressedText` for custom pressed Close colours. The CSS aliases
`--ui-button-focus-fill` and `--ui-button-focus-text` are removed. Close uses
`Highlight` and `HighlightText` when explicit pressed colours are absent.

## Landing page, build and test exports in 0.150.0

### Build and test modules

- Import `LayoutView`, `layoutViews` and `NOTCHED_PHONE` from `runtime/web/view/layoutViews`
  in tests and production. The `test/layoutViews` path is removed.
- In `build/phaserUses`, use `phaserBuildProblems` to check shipped modules.
  `FLAG_FEATURES`, `flagGatedNames` and `lackingNames` are now private.
- In `build/groupArchive`, use `Parameters<typeof encodeGroupArchive>[1][number]`
  for `GroupArchiveMember` and `ReturnType<typeof encodeGroupArchive>` for `EncodedGroupArchive`.
- Replace `StorageFixture` and `FailingLocalStorage` with `ReturnType<typeof storageFixture>`
  and `ReturnType<typeof failingLocalStorage>`. Both fixture modules still export `StorageFailures`.

### Landing page install button

Replace `wireInstallButton` from the removed `runtime/web/pwa/dom/installButton` path
with `setupLandingPage({ installId, stepsId, serviceWorkerUrl, register }, window)`
from [`runtime/web/pwa/dom/landingPage`](pwa-integration.md#landing-page).
Call it as the page script loads. It watches for the native prompt and wires the
manual steps dialog. Set `register: false` to skip router registration.

## Keyboard focus in 0.149.0

Remove calls to `setFocusFill` from `runtime/web/ui/dom/uiTheme` and imports of
`FOCUS_FILL_ATTRIBUTE` from `runtime/ui/uiTheme`. The Kit ignores `data-ui-focus-fill`.
Keyboard focus uses the ring without repainting standard faces, dimming icons or
swapping Retry colours. Keep `setFocusRing` and any HUD disc focus artwork.

The theme still accepts `buttonFocusFace` and `buttonFocusText` as fallback colours
for a pressed Close button. Set `buttonPressedFace` and `buttonPressedText`
explicitly before dropping those fallbacks.

## Hosted dialogue and view lengths in 0.148.0

- `runtime/web/ui/dom/dialoguePanel` removes `createDialoguePanel`, `DialoguePanelOptions`,
  `DialoguePanelContext`, `DialoguePanelParts` and `DialoguePanelView`. Use
  [`createHostedDialoguePanel({ previous, next }, host)`](ui-controls.md#self-fitting-card-and-dialogue-panel)
  in your card or a `createModalFrame` body. Place Skip and close in the frame yourself.
  Call the panel's `layout({ width, lead })` with its available width and lead width.
  For a separate paging row, supply `pagingHost` and pass its width as `paging`.
- `runtime/web/ui/dom/viewUnits` removes `units`. Use `0px` for zero and multiply other
  lengths by `var(--ui-unit)` in CSS, for example `calc(var(--ui-unit) * 8px)`.
  Keep `slice(edge)` for whole-pixel nine-slice edges.

## Bitmap text measurement in 0.147.0

Replace `bitmapMeasure(font)` from `runtime/text/textFit` with
`const measure: TextMeasure = (style, line) => inkWidth(font, style.scale, line);`
Import `inkWidth` from `runtime/text/bitmapFont` and keep `TextMeasure` from `runtime/text/textFit`.

## Air map exports in 0.144.0

`runtime/terrain/airMap` removes three functions.

- For `nearestReachableAir`, iterate `reachableAir(map, mask, from)` and minimize the Euclidean
  distance from each node's hitbox centre to the target. Break ties by lower node id and
  return `undefined` for an empty set.
- For fixtures that depend on `airMapCanonical` or `airMapHash`, keep the previous serializer
  and dependency key function in your tests. Hash the canonical text with
  `runtime/fnv1a64`'s `fnv1a64`. Ground-map `mapCanonical` and `mapHash` are unchanged.

## View and control exports in 0.143.0

The following exports were removed. The module paths remain available.

- `runtime/view/renderScale` removed `canvasBounds`. Combine `canvasSize(fit)` with
  `viewPoint(fit, { x: 0, y: 0 })` for the backing bounds in logical view coordinates.
- `runtime/ui/buttonLayout` removed `layoutButton`, `ButtonLayoutContext`, `ButtonLayout`
  and `withoutCurrentNavigation`. Keep group sizing in `buttonGroupSize`. Place buttons
  with `runtime/web/ui/dom/buttonLayout` and caller layout. Filter navigation in the
  caller, excluding only navigation entries with a defined section matching the current one.
- `runtime/web/ui/dom/controlPresentation` removed `bindButtonAvailability`. Use
  [standard game buttons](ui-controls.md#standard-game-buttons) with `getState`,
  a reason element and optional `onUnavailable` feedback.
- `runtime/web/ui/dom/hudDisc` removed `cutPressedStrip` and `PressedStripFrame`.
  Pass a prebuilt strip to `setHudDiscFaces` with timing from `runtime/ui/hudDisc`'s
  `pressedStripTiming`, or omit the strip to use the pressed face.
- `runtime/web/ui/dom/viewUnits` removed `fromEdge` and `sliceWidths`. Express offsets
  in CSS with `--ui-unit`. Compose `slice(edge)` lengths in top, right, bottom, left
  order, using `0px` for missing sides.

## Progress exports in 0.142.0

Removed `indeterminateSegment` and the unused type name `ProgressBarState`.
Use `indeterminateTravel` for whole-pixel segment length and step count.
The DOM progress bar continues to animate from its stylesheet.

## Placed switch row balance in 0.141.0

Call `balanceFormRowLeading(context, rowGap, rows)` from
`runtime/web/ui/dom/formRowInk` after final list placement and any compaction.
Pass the fitted logical gap and all visible switch rows in order. Apply the
returned `leadingOffsetPx` alongside each row’s existing ink insets, clearing
the old offset when omitted. Keep the unshifted paint measurements as layout
inputs. The offset moves the icon and label group together.

`requiredClearanceFeasible` reports whether measured clearance can meet the
requested gap and divider clearance at that placement. If false, check the
layout separately. The solver preserves baseline clearance where feasible.

## Legacy Back state helpers in 0.140.0

Removed `BACK_GUARD_GESTURES`, `backGuardState` and `isBackGuardState`.
Use the page Back controller to own navigation. It manages its own history
entries and input listeners.

## Page Back controller in 0.139.0

Replace direct imports from `runtime/web/pwa/dom/backNavigation` with
`createPageBackNavigation({ stateKey, onBack }, window)` from
`runtime/web/pwa/dom/pageBackNavigation`. Read exit eligibility and call
`canLeave()` and `leave()` on the returned controller. Use
`currentPageBackNavigation(window)` from other modules and dispose the controller
when its page owner ends. Remove any `bindExit` option and use the returned
controller for confirmed exit.

## Launch defaults in 0.138.0

`createLaunch` defaults to the shared router URL and makes `onUpdateState`
optional. Existing explicit overrides and observers still work. Code that reads
a `LaunchOptions` value must handle omitted options. In tests that expect an
observer, assert it is present before invoking it.

## Font and layout type names in 0.138.0

Game Kit no longer exports `LaidGlyph`, `AtlasGlyph`, `PixelFontRegistration`,
`LayoutAlignment` and `LayoutBounds` by name. Infer the same types from
`laidGlyphs`, `PixelFontAtlas.glyphs`, `registerPixelFont` and the relevant
`LayoutNode` properties. The functions and data shapes stay the same.

## Frame-turn export retirement in 0.137.0

Replace imports from `runtime/web/view/frameTurn` with
`readFrameTurn(document.documentElement)` from `runtime/web/view/dom/watchFrameTurn`.
The reader returns the turn marked by the watcher and defaults to zero.

## Standard control focus in 0.136.0

- The shared standard-control ring is hidden during presses and after pointer or touch input, even if the browser keeps the control focused. The document's modality tracker clears the pointer marker on keyboard input. Focus, activation and restoration continue through the existing controls.

## Text overflow diagnostics in 0.136.0

- Removed the unused batch text-fit diagnostics `overflowingTexts` and `fitOverflow`, along with their `TextRole` and `TextOverflow` types. `runtime/text/overflow` still provides `overflowOf` for reporting overflow from measured text.

## Frame-turn reader in 0.136.0

- Use `readFrameTurn(document.documentElement)` from `runtime/web/view/dom/watchFrameTurn` to read the turn marked by the watcher. It returns zero for an absent root or an unrecognised marker.

## Update offer held until loading finishes in 0.135.0

Adopt 0.134.0 first or in the same commit.

- Update offer hold (breaking): `followUpdateOffer` and `mountUpdateOfferCard` take a required `loading` (`Pick<RequiredLoading, "state" | "subscribe">`, the game's `createRequiredLoading` registry; `RequiredLoading` is exported from `runtime/load`), and leaving it out is a type error and throws. An offer staged while it is not ready is held with no card, pause, dim or Back interception, and opens once it is ready if still current (a withdrawn offer never shows; a replaced one shows as its replacement). Offers after ready open at once. If required loading starts again while the card is open, the card closes and the offer reopens when loading finishes. An empty registry is ready, so observe the boot resources on it (or hold a lease until play starts) before an offer can arrive. Delete the game's own boot-time offer gating. Back no longer meets an offer during loading, since such offers no longer show.

## Update offer, FPS readout and deferred foreground registration in 0.134.0

Adopt 0.133.0 first or in the same commit.

- FPS readout (breaking): the Kit owns its placement. `runtime/web/ui/dom/fpsReadout` no longer exports `bindFpsReadout`; replace the game's readout element with `mountFpsReadout({ sample, intervalMs, format?, theme: { panel, text, label, fontFamily } }, document)` and call `setVisible(setting)` with the initial setting and on each change. The Kit appends the readout after `<body>`, and `ui.css` fixes it 8px in from the screen's own bottom and right safe-area edges (outside the game viewport where the view is letterboxed), not turned with the frame, above every page layer, `aria-hidden` and taking no presses. Delete the game's FPS placement CSS (position, insets, z-index, panel and font rules) and its host or parent argument. `runtime/ui/uiTheme` exports `uiColourValue`.
- Update now (breaking): pressing Update now closes the card, releasing its dim and pause, and the switch (save, activate, reload) runs with no card; back stays swallowed meanwhile and the switch cannot be cancelled. A failed switch kept for a retry (`failure: "retry"`) opens the card again with the failure title and its controls enabled. `UpdateOfferCard.setEnabled` is removed: a `followUpdateOffer` card drops it, and its `close()` and `open(title, reveal)` cover the switch and the retry. `mountUpdateOfferCard` callers need no source change; a game that keeps a scene or state alive while the offer is `visible` checks that it holds no play or input during the switch.
- Update offer back (breaking): `followUpdateOffer` and `mountUpdateOfferCard` require `back` (the target `createPageBackNavigation` dispatches `PAGE_BACK_EVENT` on, such as `window`); leaving it out is a type error and throws. The Kit intercepts Back on `back` (`interceptPageBack`) from follow or mount until `dispose()`: `createPageBackNavigation` routes each kept Back through `routePageBack`, which asks the Kit before the game's `onBack` or its `PAGE_BACK_EVENT` dispatch, so no game back listener sees a Back the offer takes, whenever and however (capture or not) the game registered it. While the card is open back cancels the offer, including while the game loads, while the card waits for its dim (the reveal is cancelled) and while the game's input gate holds it; back is swallowed while Update now switches. `follower.dismiss()` cancels on the same terms. The dismissal button reads Cancel. A test or game code that stands in for a Back calls `routePageBack(window)` (`runtime/web/pwa/dom/pageBackNavigation`) instead of dispatching `PAGE_BACK_EVENT` itself, which bypasses the offer. Remove any game back fence.
- The foreground router never calls a surface's callbacks during `register()`, so a game may register before it declares the state its callbacks read. A new surface joins at the next microtask or the next key or pointer event, `refresh()` ignores it until then, and a held press it covers loses its action at that point (keeping its owner until release) instead of inside `register`. No consumer change is needed; a game that awaits between `register` and declaring its state is still exposed.

## Modal stack, open order and runtime layout views in 0.133.0

Adopt 0.132.0 first or in the same commit.

- Modal stack (breaking): `createModalLayer(root, foregroundInput?, { drawOrder? })` returns a `ModalStack` (`dialogs()`, `isOpen()`, `pauses()`, `subscribe()`); `drawOrder: "stack"` moves each opening card's layer after the card beneath it and before the lowest pinned card, and focus never sets draw order. `ModalOptions` and `ModalFrameOpen` take `pinned` (default false) and `pausesPlay` (default true); a non-pinned card opened while a pinned one shows goes directly beneath it without taking focus. `ModalInputGate.open` takes `{ pinned }`. Layers holding a card below the top one carry `data-ui-modal-covered` (`MODAL_COVERED_ATTRIBUTE`); a covered frame's backdrop paints no dim, and games drop their own dim with the same attribute. `mountUpdateOfferCard` opens pinned by default (`pinned: false` opts out): a game whose gate wrapper ignores `open({ pinned })` forwards it or passes `pinned: false`, or the offer goes inert under a card opened while it shows. Closing the top card focuses its opener or `restore()` only when that is in the card beneath, else the card beneath; closing a lower card hands its opener to the card above. Delete game draw-order, pinned re-layering, pinned-back and `:has` single-dim code; cards that do not pause play pass `pausesPlay: false`, and pause and dim follow `subscribe()`/`pauses()`.
- Layout views: `runtime/web/view/layoutViews` exports `LayoutView`, `NOTCHED_PHONE`, `layoutViews(orientation, base)` and `largestLogicalView(orientation, base)` (the largest width and height among the supported views' logical views). Production code imports the layout views from it; `test/layoutViews` re-exports `LayoutView`, `NOTCHED_PHONE` and `layoutViews` as the same objects, so test imports keep working. `runtime/view` also exports `logicalView`.
- A modal frame session moves the focus into the card (on the modal layer, or shown for a page) before it opens its `input` scope, at `open()` and on `setShown(true)` or `setInert(false)`, so `ModalInputGate` listeners read the focus in the new card, and closing restores the focus to the exact control below. With a pending `reveal` the scope still opens at `open()` with the card inert and the focus unchanged; after the paint the card takes the focus before `onPaint` runs (previously `onPaint` ran first). The update offer card's `pause()` and `dim()` still run before it opens, with the focus on the opener: a game that raises the layer holding the focus does so after the card opens, or raises the card's host itself.

## Scroller tab stops that follow their controls and fractional room in 0.132.0

Adopt 0.131.0 first or in the same commit.

- Room: `bindActionGroupFit`'s `room: "content"` and `"padding"`, and the dialogue choice stack's column room, come from the fractional layout width through the new `layoutRoom(box, unit, element)` in `runtime/web/ui/dom/layoutSize`, not whole-px `clientWidth`, with a 1/16 CSS px allowance. At a non-integer `--ui-unit` a room can differ by one unit from 0.131.0, and a choices column sized to `measureChoices().width` no longer wraps its widest choice. No game change is required.
- Scrollers: a marked scroller takes `tabindex="-1"` only while it holds a control in the Tab order (not disabled, no negative `tabindex`, and no `hidden` or `inert` element between it and the scroller); a `hidden` or `inert` ancestor of the scroller no longer decides it. A scroller holding only controls at a negative `tabindex` (refused buttons, roving rows) now takes `tabindex="0"`. `bindScroller` sets the stop again when an element inside it changes `contenteditable`, `disabled`, `hidden`, `href`, `inert`, `tabindex` or `type`, so a scroller marked while its page was inert no longer keeps a stale `0`. No game change is needed; to keep a script-reached list's scroller out of the Tab order, set its `tabindex` yourself.

## Scroller ring layer and ring room padding in 0.131.0

Adopt 0.130.0 first or in the same commit. Breaking for scroller styling.

- A keyboard-focused scroller's ring is drawn on its `::before`, a Kit-owned layer over the scroller's own background and border image and under its content, held in place while scrolling by a scroll-driven translate. A game face drawn with a `border-image` fill no longer hides it, and a game `box-shadow` on the scroller no longer replaces it. Keep the scroller's `::before` free. While the ring shows, the scroller gets `isolation: isolate`, and `position: relative` unless a game rule positions it, so absolutely positioned children of a static scroller are placed relative to the scroller. Capture focused scrollers with animations allowed (Playwright `animations: "disabled"` draws the layer in the wrong place after a scroll). In Chromium at DPR 1 a focused scroller's text draws with greyscale smoothing.
- Ring room owns the scroller's padding and `box-sizing`: padding on every side is the ring depth plus `--ui-scroll-padding` (the game's own padding, default `0px`), with `box-sizing: content-box`, so a game with its own padding adopts ring room with no shift. A game `padding` or `box-sizing` rule on a ring-room scroller is ignored: set its padding through `--ui-scroll-padding` and give sizes as content sizes.

## Build identity attestation, scroller tab stops in every engine and the required graphics Copy hold in 0.130.0

Adopt 0.129.0 first or in the same commit. Breaking for `mountGraphicsStatus` types only.

- Build identity: a build without a readable Git repository (such as a game container that masks `.git`) attests its source with `GAME_KIT_SOURCE_REVISION` (the full commit) and `GAME_KIT_SOURCE_CLEAN` (`true` or `false`), exported as `SOURCE_REVISION_VARIABLE` and `SOURCE_CLEAN_VARIABLE` from `build/buildVersion`. Git state still wins when readable; a clean, valid attestation that matches `WORKERS_CI_COMMIT_SHA` (when set) yields `buildId`, and malformed values yield none. Export both in the container's bundle step from `CHECK_REVISION` and `CHECK_SOURCE_DIRTY` (inverted) before `vite build`, so hosted builds stop reporting no build id.
- Scrollers: a scrolling marked scroller that holds a shown, enabled focusable control takes a Kit-owned `tabindex="-1"`, removed once it fits, so it stays out of the Tab order in Firefox too. Clicking it outside its controls focuses it without a ring, and Up and Down then scroll it. Update tests that expect no tabindex on such a scroller to expect `"-1"`. A game tabindex is unchanged.
- `mountGraphicsStatus` takes exactly one of `bindHoldAction` (the root's `actions.bindHoldAction`, or the root-free `bindHoldAction` from `runtime/web/ui/dom/actionRoot`) or `createCopyAction`; neither or both is a type error (and a `TypeError` at mount from plain JavaScript), and the click-only default Copy is gone. Ada, Archie and Chibi already pass one.

## HUD disc press-area cuts, touch screens, scroller rings, held keys, font refits and the update offer follower in 0.129.0

Adopt 0.128.0 first or in the same commit. Additive except the scroller focus ring, which changes how it draws.

- Scroller focus ring: a keyboard-focused scroller draws every focus ring band (the control ring's bands and tokens) as inset shadows inside its edge, under its content, instead of a band-1 outline over it. With `ringRoom` the bands fill the reserved room around the content box, so a flush text column keeps its ring off its text: mark such columns once with `markScroller({ ringRoom: true }, scroller)` (for example a hosted panel's `lead`). Visual change; a game rule that sets `box-shadow` on a scroller now suppresses the ring, and tests asserting the scroller's `outline` assert `box-shadow` instead.
- Dialogue panels: `measureChoices()` on the framed and hosted panels returns the choice stack's natural size (widest shown face, faces stacked with the gap); `measureFitActions(group, actions)` is exported from `runtime/web/ui/dom/actionGroup`. Delete game measurement of the Kit stack's faces.
- Update offer: `followUpdateOffer(context, offer)` (`runtime/web/pwa/dom/updateOfferCard`) follows an `UpdateOfferState` for a game-drawn card: pause, dim reveal, failure title, no input while switching, `dismiss()` and `accept()` gated on `acts()`, and dismissal on `PAGE_BACK_EVENT` through `back`. The game supplies the card (`open`, `close`, `accepts`, `setEnabled`, `setTitle`, optional `refresh`). A game with its own card deletes its offer-following code. `mountUpdateOfferCard` is built on it and adds optional `back` (drop game back listeners for the card) and `card.parts()` (title inset and ink offset, `bodyOutset`, footer context) so the card matches the game's other Kit modal cards. Existing callers need no change.
- Held keys: `createHeldKeys` takes `press(event)`, called once on the key down that newly holds its key, and the `bindHeldKeys` context takes `press(event)`, called when `down()` returns true; delete game wrappers around `down()` that act on a first press. `createHeldKeys` takes `focusAdmission`, the rule `focus()` uses to release held keys (default `admission`'s): pass `admission: { activators: "reject" }` and `focusAdmission: {}` to keep held keys when focus moves to a button while a key pressed on the button stays the button's, and drop target checks from `accepts`. A held key's auto-repeat is checked against `focusAdmission`.
- `watchRefits({ triggers: "fonts" }, fit, subtree)` refits on font loads only (default `"all"`); `refitWithin` still fits such watches. Replace watches placed on an unchanging child to avoid render-triggered refits.
- Scrollers: `markScroller` and `bindScroller` take `ringRoom: true` (`SCROLL_RING_ROOM_ATTRIBUTE`, `data-ui-scroll-ring-room`). The scroller keeps the focus ring's whole depth (`--ui-scroll-ring-room`) as padding on every side and grows outward by as much (`box-sizing: content-box` and a negative margin), so its content box stays where the game placed it. Place it at the list's view with its content in flow, and keyboard focus scrolls each row into view with its whole outside ring in Chromium, Firefox and WebKit. Delete game clip growth, content offsets and focus-scroll scripts for ringed native lists. Additive.
- HUD discs: `setHudDiscHitArea({ ..., awayFrom, round })` cuts a diagonal pair's press areas along the line midway between the two discs (`awayFrom` is the neighbour's centre in base px from this face's centre) and `round: true` makes the area the ellipse inside the rectangle. `hudDisc.css` clips the press area to `--ui-hud-disc-hit-outline`, and the browser hit test follows it exactly; `runtime/ui/hudDisc` exports `hudDiscHitAreaContains`, `hudDiscHitOutline` and `checkHudDiscHitArea` for game routing and tests. The disc's `setSize` re-applies the area and throws if a cut would cross the face. Delete game `clip-path` rules on the press area and game press-outline code. Rectangles are unchanged.
- `bindHudDiscHeld` takes `pointerTypes` (all types by default), and `runtime/web/input/dom/coarsePointer` adds `touchScreen(window)` (any coarse pointer or touch points, whatever the primary pointer). A game that hides touch discs by `coarsePointer` makes them pressable by `touchScreen`, passing `pointerTypes: ["pen", "touch"]` where it handles mouse buttons itself.

## Hosted dialogue panel, root-free holds, boot read share and shared Size in 0.128.0

Adopt 0.127.0 first or in the same commit. Additive except where noted (root-free bindings now hold without a root).

- Launch progress: `launchProgressSink(progress, { bootReadShare })` (0 to 1, default 1) and `boot.ready()`. With a share below 1, boot's reads fill that share and the run stays active and determinate (no lower layer shows through) until the game calls `sink.boot.ready()` at its first screen; the bar then completes, holds full and fades. Delete workarounds that end a lower progress layer when the launch run takes over. Without the option nothing changes. A custom `LaunchProgressSink` or a test fake of `boot` adds `ready()`.
- Dialogue panels: a Previous or Next wider than the paging row wraps at the row width and stacks the row instead of throwing `RangeError`, through the action group rule now exported as `wrapFaces(group, room, faces)` (`runtime/web/ui/dom/actionGroup`). Delete game width caps or guards for that case. `createHostedDialoguePanel` `layout` takes `rowGap` (the gap between the choices and the paging row, default `gap`, written as `--ui-dialogue-panel-row-gap`); replace game `row-gap` overrides on `.ui-dialogue-panel` with it.
- Root-free `bindAction`, `bindActionView` and `bindHoldAction` (`runtime/web/ui/dom/actionRoot`) hold with no live action root above them, at `DEFAULT_HOLD_MS` (500) and `DEFAULT_SLOP_PX` (10), or at the binding's own context-first `{ holdMs, slopPx }`; a live root above still applies its own rules, and a press holds once. `installCrashScreen` and `mountLoadingFailure` default `bindHoldAction` to the root-free one, so Reload, Copy and Retry hold with no game root. Delete game recovery hold binders and omit the option, or pass `(action) => bindHoldAction({ holdMs, slopPx }, action)` for a different rule. `mountGraphicsStatus` still takes an explicit `bindHoldAction` or `createCopyAction`.
- `runtime/rect` exports `Size` (`Readonly<Pick<Rect, "height" | "width">>`), the type the play-view and render-scale functions take; delete local size types.
- `createHostedDialoguePanel` takes `region`: the panel, or the named region, carries `data-ui-dialogue-region` (`DIALOGUE_REGION_ATTRIBUTE`) and shows the modal card's inset ring after a key. Delete game rules that remove the outline on that region.
- Both dialogue panels take `speaker: { level }` (a whole number from 1 to 6, else `RangeError`) to make the speaker name a heading; the default stays a paragraph. Delete game `role="heading"` and `aria-level` writes on the speaker.
- `words` is a paragraph the game fills with text or nodes (such as a span carrying a trimmed line); the panel never writes its children.

## HUD disc press areas, dialogue choices, scrollers, refits and held-key focus repeat in 0.127.0

Breaking where noted below (refit triggers and errors, scroller keys, held-key repeats). Adopt 0.126.0 first or in the same commit.

- `watchRefits`, and so `bindActionGroupFit`, `mountModalCard`, the dialogue choice stack and `bindScroller`, also refits on added or removed nodes, text changes, a subtree or ancestor shown or hidden, and a subtree attached to the document. Nested watched subtrees run outer first, then inner, then outer again; changes the fits make are dropped and detached subtrees are skipped. A fit error in an automatic refit is rethrown after the batch's other fits run. New `refitWithin(root)` (`runtime/web/ui/dom/actionGroup`) runs every watched fit under `root` in that order. Drop explicit `fit()` calls that only follow such changes (keep them after style or class changes) and delete game layout registries.
- `mountUpdateOfferCard` takes an optional `dim()` returning `{ ready, release }` for a canvas world dim: the card stays hidden and takes no input until `ready` settles, and `release()` runs after it closes. Without `dim` nothing changes; a DOM dim stays `--ui-modal-backdrop`.
- Scrollers: `runtime/web/ui/dom/scroller` (`markScroller`, `bindScroller`, `clearScroller`; `SCROLLS_ATTRIBUTE` and `scrollsFocused` from `runtime/ui/focusKeys`). Modal frame bodies and lead columns, dialogue columns, layout `bounds: "scroll"` nodes and the crash details text carry `data-ui-scrolls` while they overflow, reserve `--ui-scroll-reserve` (default 0) and take `tabindex="0"` when they hold no focusable control. Up and Down scroll a focused scroller in the modal layer and the foreground router. Keyboard focus rings it inside its edge, and controls in it get the ring depth as `scroll-margin` so a ring scrolled into view stays whole. Delete game overflow tabindex toggling, scroll-reserve padding and scroller ring rules, and bind game scrollers with `bindScroller`. The inset ring honours negative `--ui-focus-ring-edge-<side>` (a ring on a face smaller than its press area); delete game face-box ring overrides.
- gc-0064: the foreground router routes every auto-repeat of a held focus-move key (arrows, W/A/S/D, H/J/K/L, and Tab where a surface traps it) as a fresh press, so focus moves on each repeat, including repeats whose first press the router did not own (a key held while a surface opens). A repeat that reaches a slider's horizontal key adjusts the slider. Activation keys and Escape still act once per press. Delete local code or tests that suppress or assert consumed focus-move repeats. No option.
- Focus ring edges per side: every Kit ring reads `--ui-focus-ring-edge-top`, `-right`, `-bottom` and `-left`, each defaulting to `--ui-focus-ring-edge`. `buttonFrame.css` sets the four sides from `--ui-button-frame-width-<side>`, else the state frame width, and no longer sets `--ui-focus-ring-edge`. A frame whose width differs by side sets the four `--ui-button-frame-width-<side>` tokens and deletes any rule that overrode the ring `inset`; a sprite button that is its own face sets the four `--ui-focus-ring-edge-<side>` to its slice widths. Hosts that set a single `--ui-focus-ring-edge` need no change.
- Dialogue panels: `setChoices(choices)` (with the `choiceStack: { gap?, press?, pressOverlap? }` option and `DIALOGUE_CHOICE_STACK_CLASS`) arranges choices as a content-sized stack through `bindActionGroupFit`; delete game choice stacks and their fit wiring. A named exit in Next's place keeps one stable Next: `next.setContent({ kind: "text", label })`, a new action identity from `getAction`, then `layout()`.
- `FormRowPaint.labelInkTopPx` gives the label's first ink line from the row's padded content top; `frameGridOrigin(turn, rect)` (`runtime/view/pagePoint`) gives a turned frame's grid origin for `deviceGrid`. Delete local copies.
- A disc bound with `bindHudDiscHeld` carries `data-ui-hud-disc-held` (`HUD_DISC_HELD_ATTRIBUTE`) and `touch-action: none` on its button and press area (from `hudDisc.css`), so a browser pan no longer cancels a held touch that moves off the disc. Load `hudDisc.css` for held discs and remove game-side `touch-action` workarounds.
- Extend a HUD disc press area past its face with `setHudDiscHitArea({ top, right, bottom, left }, disc)` (`runtime/web/ui/dom/hudDisc`, `--ui-hud-disc-hit-*` in base px) where the game places the disc itself; a disc in an action group keeps the group press area. The face, press dip, focus ring and layout are unchanged, and no existing disc changes. Delete game press shapes and canvas touch-role routing for discs this covers.

## Safe-area edges, play-view geometry, action root ancestry and press cue in 0.126.0

Breaking. Adopt 0.125.0 (with its Delivery Kit 10.0.0 coupling) first or in the same commit.

- `bindActionGroupFit` takes one live binding per group: a second throws until the first is
  disposed, and the group's `dispose()` disposes its binding. Bind once per group and call
  `fit()` from the game's layout passes; a game that bound and disposed a fit per pass binds once.
- `createActionRoot`: a `bind` listener on an ancestor no longer answers a click whose target is
  inside a bound control nested in its element; only the nearest bound control acts. A game
  deletes an `admitClick` that refused those clicks; `admitClick` still refuses other clicks.
- `ModalFrameParts.footer.actions` takes `ArrangeAction`s, so a hidden footer action needs no
  `size`. A game deletes the placeholder size it gave hidden footer actions.
- Native buttons confirm through the browser's button activation: Enter on keydown, Space on
  keyup. Do not override `resolveForeground` for this; update tests to the native timing.
- Import `runtime/web/ui/dom/navigationControl.css` with `hudDisc.css` or `controls.css` wherever
  you use `createNavigationDisc` or `createNavigationButton`: it sizes the mode glyphs to the icon
  box and hides every glyph but the current one. Delete local `.ui-navigation-glyphs > svg` sizing
  and `[hidden]` rules.
- The turned-frame stylesheets no longer pad the turned `<body>` with `--inset-top`: the frame and
  canvas cover the whole screen (gc-0063). Delete local overrides such as
  `html > body { padding-top: 0 }` and any canvas or `#game` inset. `--inset-*` are registered
  `<length>` properties, so a `var(--inset-*, fallback)` fallback no longer applies where a
  turned-frame stylesheet loads.
- `ui.css` sets `--ui-edge-offset-left/right/top/bottom` (left and right both the larger side
  inset). Place HUD and edge controls with them, for example
  `right: calc(var(--ui-edge-offset-right) + 8px)`, and delete local `env(safe-area-inset-*)` or
  per-side `--inset-*` offsets and turn remaps. `mountTopProgressBar` sits `--ui-edge-offset-top`
  down.
- `runtime/view/playView` adds `viewScale`, `logicalView`, `safeInsets(s, insets)`, `edgeOffsets`,
  `safeRect`, `placeArea`, `playView(area, insets, view)` with `"centre"`, `"top"` or `"safeTop"`,
  `safeGameArea` and `hudRect`; `readFrameInsets` and `followFrameInsets` are in
  `runtime/web/view/dom/frameAxes`; `test/layoutViews` exports `NOTCHED_PHONE` and `layoutViews`.
  Delete local copies. `hudRect` and `safeGameArea` apply `edgeOffsets`, so a one-sided inset
  clears both sides alike.
- New `runtime/json` exports parsed-JSON guards: `isRecord`, `asRecord`, `isFiniteNumber`, `isPositive`, `isNonnegative`, `isFraction`, `isNonEmptyString`, `isHexColour`, `hasFiniteFields`, `isFinitePair` and `readPoint`. Delete local copies (Ada `src/lib/json.ts`, Chibi `record` and `duration` in `progress/save/stats.ts`, Archie `isNumber`, `isRect` and `isSize` in `ui/dom/sheetFrames.ts`). `isRecord` rejects arrays and `readPoint` returns a readonly `Point`. The button skin rejects Aseprite exports whose `frames` is an array (the hash format is the contract).
- Every keyboard activation (Enter, Space, the default E and F aliases) paints `data-ui-pressed` on actions with press feedback. An activated key press keeps its cue until keyup and for at least `KEY_PRESS_CUE_MS` (100 ms), even when the action moves focus, covers the surface or refreshes. Tests that expect the cue gone right after keyup or after an invalidation that follows activation advance `KEY_PRESS_CUE_MS` first.
- A modal frame session cancels the pending press and hold of the action root that owns its card and live elements on every state change, input gate change and close; delete game code that cancels the root for these events. Live elements are inert while the session takes no input, and `close()` restores them.
- Loading bar: `createDomProgressBar` and `mountTopProgressBar` keep a finished bar full through its hold and fade, then show the latest progress or hide; a load that starts meanwhile appears only after the fade. `launchProgressSink.failed()` (used by `onFailure`) holds the run at its last value (0 before any report) under Loading failed instead of ending it, and Retry carries on from that value; update tests that expect the run to go idle on failure. A game whose lower progress layer stays pending after the launch run finishes (such as a module-startup operation that lasts until the first render) finishes that layer when the run takes over, or the moving segment shows again after the fade.
- `arrangeActions`, `arrangeActionGrid`, action group `arrange` and modal frame footers accept a hidden action measured at 0 by 0 (a hidden element has no layout box), and `createDialoguePanel` and `createHostedDialoguePanel` lay out a page whose Previous or Next is hidden. Delete placeholder sizes given to hidden actions measured with `measure()` or `frame.footer.measure`, and any dialogue panel layout rebuilt to work around a hidden Previous.
- Inside a theme root a HUD disc face takes no button face fill, and the opt-in focus fill and icon dim skip it: its fills come only from `--ui-hud-disc-fill` and its state variants (clear when unset), and its icon ink still defaults to the theme text slot for each state. Delete local `background-color: transparent` rules on `.ui-hud-disc-face`; a game that relied on the theme fill on a disc sets `--ui-hud-disc-*-fill`.
- Inside a theme root the modal frame skin layer fills from `cardFace` inside its border, so every Kit card (modal cards, `createDialoguePanel`, the update offer card) does. A skin that sets its own background still wins; check translucent skins. Delete local `cardFace` backgrounds on card skins.
- New `setSide(side)` on the framed and hosted dialogue panels; the lead column carries `data-ui-dialogue-side` (`"start"` by default), so a game keys its portrait, name tab and words placement on it instead of its own side attribute. New `createHostedDialoguePanel` option `pagingHost` with `layout` field `paging` (the row width) puts Previous and Next outside the panel; with a paging host the lead may take the full width (`gap: 0`, `lead` equal to `width`).
- `createActionRoot` owns controls by DOM ancestry at press time: a control bound before its root, or moved under another root, acts through the nearest live root above it (its `holdMs`, slop, admission and click guard) instead of being refused. A root binding outside every live root never acts. `assertBound` no longer throws "bound to another action root"; releasing a `share(scope)` hands the scope controls to the nested root. `holdMs` stays one number per root.
- New root-free `bindAction(action, element)`, `bindActionView(view)` and `bindHoldAction` in `runtime/web/ui/dom/actionRoot` bind controls built before their roots; delete game registries, `registerGameButton`-style wrappers and recovery hold binders. Pass the root-free `bindHoldAction` to `mountGraphicsStatus` when the status is built before its root, and delete Copy overrides that only added admission.
- `bindView` and `bindActionView` take `({ pointer: "caller" }, view)` for a view whose pointer presses the game scene handles; delete game scene-pointer registries. A root-built control with `pointer: "caller"` no longer activates from a pointer tap click (only keys and scripted clicks reach it).

## Cloudflare build, focus ring and shared game APIs in 0.125.0

Breaking. Land Game Kit 0.125.0, `cloudflare.config.ts` and the Delivery Kit 10.0.0 delivery
workflow pin in one commit; do not bump Game Kit alone.

- `gameViteConfig` builds every game's site and any Worker with `@cloudflare/vite-plugin` into the
  Cloudflare Build Output at `.cloudflare/output/v1/`. It no longer writes `dist/`.
  `WORKER_ENVIRONMENT` is exported from `build/gameConfig`, beside `outsideEnvironment`. Every
  game writes `cloudflare.config.ts` at its repository root with `defineConfig` from
  `@cloudflare/config/public`, moving `accountId`, the Worker `name`, `compatibilityDate`,
  `domains`, `workersDev`, `previewUrls` and `observability` from `wrangler.jsonc`; a game with a
  Worker also sets `entrypoint` and `env: { ASSETS: bindings.assets() }`. A build without the file
  fails and names the expected path.
- `@cloudflare/vite-plugin` 2.0.1 and `@cloudflare/config` 1.0.0 are required peers; install them
  as exact devDependencies.
- Ignore `.cloudflare/` in Git, Prettier and ESLint in place of `dist/`, and point bundle checks,
  `clean` (`rm -rf .cloudflare .wrangler`) and `preview` (`npm run build && vite preview`) at
  `.cloudflare/output/v1/`; site files are in `workers/default/assets/`.
- Deploy through Delivery Kit 10.0.0's default `build_output` (`.cloudflare/output/v1`), passing
  only `worker_name`; remove `output_directory` and `wrangler_config`. A game that built its
  Worker with its own Vite plugin deletes that plugin, `.assetsignore` and the Wrangler `main`
  and `assets` settings.
- Every Kit control draws the focus ring on keyboard focus (`:focus-visible`) and on no other
  state: up to three bands outside the control's edge, following its shape, drawn on the ring
  host's `::after` as spread shadows and as a `Highlight` outline in forced colours. New theme
  tokens `--ui-focus-ring-<n>-colour` and `--ui-focus-ring-<n>-width` (`n` 1 to 3, widths in
  base px); band 1 defaults to 2 base px in the new `focusRing` colour slot, else `textPrimary`,
  else `Highlight`. Set bands with `setFocusRing(bands, root)` (`focusRingProperties` in
  `runtime/ui/uiTheme`). A host with its own border sets `--ui-focus-ring-edge` to that width.
  A game skin that sets `outline: none` on a Kit control's `:focus-visible` can drop it; one that
  uses the host's `::after` or clips its overflow hides the ring.
- The focus fill is opt-in. Keyboard focus no longer fills a face from `buttonFocusFace`,
  `buttonFocusText` or `--ui-button-focus-fill`, or dims icon artwork, unless
  `setFocusFill(true, root)` sets `FOCUS_FILL_ATTRIBUTE` (`data-ui-focus-fill`) on the theme root
  or an ancestor. Under it a press always shows over focus. The close button no longer dims its
  glyph either way.
- Forced colours show selection with `SelectedItem` and `SelectedItemText` and a press with
  `ButtonText` and `ButtonFace` swapped. Focus there shows only as the ring.
- The HUD disc drops `--ui-hud-disc-selected-ring-colour`, `--ui-hud-disc-selected-rim-colour`,
  `--ui-hud-disc-pressed-ring-colour` and `--ui-hud-disc-pressed-rim-colour`: a press or
  selection keeps the idle ring and rim and shows by fill, ink, image or dip. Unset focus fill
  and ink keep the idle ones. New `--ui-hud-disc-opacity` fades the face without fading the
  focus ring, which the disc's button draws as a circle.
- A centred state word (`value.state: "center"`) centres on its switch rather than across the
  value column, so with an odd spare width it moves half a unit left to share the switch's
  centre, and `value.bearing` now centres its ink there. Placed lists write the new
  `--ui-form-switch-start` beside `--ui-form-switch-end`. Remove any game offset that nudged the
  word onto the switch.
- New `focusDefault` in `runtime/web/ui/dom/focusModality`. The modal layer, a modal frame's
  non-modal open and the crash screen focus their default control through it, so on a touch
  device nothing (in a modal layer card, the card itself) is focused until a key is pressed.
- `groupedFirstInstall.archiveOnly` is optional; `deferDynamicImports: true` archives every listed
  file the site reaches only through a dynamic import. `deferredBundleFiles(bundle, roots)`
  (`build/precacheList`) and `bundleRoots(bundle)` (`build/precachePlugin`) expose the same sets.
  A game deletes its own deferred-chunk scan. A stylesheet only a lazy chunk imports is deferred
  with its `url()` files. The grouped bootstrap check follows `url()` links in stylesheets a page
  links or a statically reached chunk imports, so such a file chosen as archive-only fails the
  build. `bundleDependencies` and `staticBundleDependencies` follow stylesheet `url()` links, so
  the precache list also holds bundle files the game page's stylesheets name.
- `gameViteConfig` takes `chunkGroups: { name, test }[]` (`ChunkGroup`), added after the Phaser
  group in the client environment. A game that patched Rolldown's `codeSplitting.groups` deletes
  that plugin.
- `publicFilesPlugin` fails the build for a URL with a file extension that a page or stylesheet
  names when neither the output nor `public/` holds it. Routes and URLs only a script names are
  still skipped. Named URLs are read without query or fragment.
- `webManifestPlugin`'s `token` defaults to `DEFAULT_WEB_MANIFEST_TOKEN` (`"%HOME_DESCRIPTION%"`).
- `mountUpdateOfferCard` (`runtime/web/pwa/dom/updateOfferCard`) is the in-session update card,
  with `UPDATE_OFFER_TEXT` (`runtime/web/pwa/updateOfferText`) for its words; a game moves its
  pause and wake-lock handling into `pause` and deletes its own update dialog.
- `createHeldKeys` (`runtime/input/heldKeys`) and `bindHeldKeys` (`runtime/web/input/dom/heldKeys`)
  replace a game's held gameplay-key set; pass the modal input gate as `accepts` or `subscribe`.
- `setFocusRingInset(true, scroller)` (`FOCUS_RING_INSET_ATTRIBUTE`) draws the focus ring inside
  the control edge under a scroller that clips overflow.
- `bindActionGroupFit` and `mountModalCard` refit when fonts finish loading and when an element
  inside them is shown or hidden; `watchRefits(fit, subtree)` does the same for a game's own
  measured layouts. Remove the game's own refits around Kit groups and cards.
- `easeProgress` adds `"quadIn"` and `"quadOut"`; `viewPoint(fit, point, view?)` inverts
  `viewShift`; `createFrameCuts()` caches `cutFrame` results.
- `keepPressesFromCanvas(element)` (`runtime/web/input/dom/canvasPresses`) stops `mousedown` and
  `touchstart` from bubbling to the canvas. `createModalFrame` applies it to its root, so a
  bubble-phase `mousedown` or `touchstart` listener on window or document no longer sees a press
  that starts on a modal frame. Remove a game's own propagation stops on Kit modal frames.
- `createActionRoot`: a control bound with `bindView`, `bindHoldAction` or `click: "element"` now
  refuses clicks the root does not admit, as a root-built control does. The root's click guard and
  hold dispatcher replace a game's own on surfaces the root covers; a second hold dispatcher fires
  holds twice.
- `FPS_COUNTER_TEXT` is in `runtime/ui/fpsCounter` for non-DOM layers; `runtime/web/ui/dom/fpsReadout`
  still re-exports it.
- `mountGraphicsStatus` takes `bindHoldAction`: pass the root's `actions.bindHoldAction` so the
  default Copy refuses under modals.
- Kit form rows and press contexts measure in the turned frame's axes. `readFrameAxes(document)`
  and `frameBox(axes, element)` (`runtime/web/view/dom/frameAxes`) measure a game's own layout the
  same way; a game deletes its own rotated-frame measurement and adopts `measureFormRowPaint`.
- `createHostedDialoguePanel({ previous, next }, host)` mounts the dialogue panel's parts and paging
  inside an existing card body, with no header, footer or close; call `layout({ width, lead })`.
  A game deletes its own in-card dialogue panel.
- `--ui-close-disc`, `--ui-close-disc-colour` and `--ui-close-disc-focus-colour` draw a resting
  disc around the close face; a game deletes its own disc style.

## Shared game APIs in 0.124.0

Mostly additions for games to adopt in place of local copies. These changes can affect an
existing game:

- Shortcut admission and foreground input default to `TEXT_ENTRY_RULES`, where the nearest
  element with a `contenteditable` attribute decides, so a `contenteditable="false"` island
  inside editable content takes keys. `TEXT_ENTRY_SELECTOR` remains for a game's own rules.
- `hashedIconsPlugin` fails the build for an icon a page links or the web manifest names that
  its list leaves out.
- `securityHeadersPlugin` fails the build when two file rules set the same header on
  overlapping paths. Remove the game's own `/.game-kit/archive-*` or other rules that repeat
  `TRANSPORT_FILE_RULES` or `GAME_FILE_RULES`.
- `rootRelativeUrls` also reads single-quoted and spaced attributes and CSS `url()`, so
  `precachePlugin` checks those links in the game page too.
- `gameViteConfig` sets `test.maxWorkers: 4` and inlines `@andornaut/game-kit` in Vitest. A partial
  `vi.mock` of a Kit module now also replaces the Kit's own import of it: spread
  `await importOriginal()` into partial mocks of Kit modules. A no-op mock of a Kit focus helper
  such as `focusTarget` also disables the Kit's own focus moves, such as modal Tab handling.
- `build/eslintBoundaries.mjs` needs the new optional peer `eslint-plugin-import-x` `^4.18.1`, which the games already pin.
- `gitHead(dir)` returns a trimmed hash.
- `ModalFrameSession.scope` is `ModalInputScope | undefined` rather than optional.
- The crash screen takes its clipboard from `document.defaultView`; `CrashPage` no longer has
  `navigator`, and "No clipboard here" and "Copy failed" are one message.
- The Kit slider steps with A, D, H and L as well as the arrows, and Up and Down move focus off it.
- The close button fills its face on focus and press and no longer dims its glyph.

## Shared convergence helpers in 0.123.0

Additions only. When adopting `TRANSPORT_FILE_RULES` from `build/securityHeaders`, remove the
game's own rules for `/.game-kit/build.json`, manifests, packs, groups and archives, so each
path keeps one `Cache-Control`.

## First-install failure state in 0.122.0

Added `createLaunchFailureState()` to `runtime/web/pwa/dom/launch`. Pass its
`reportFailure` as the launch `onFailure` and subscribe a view to its `{ state, retry }`
snapshots instead of a game-owned attempt counter and Retry target.

## Frame-driven progress retirement in 0.121.0

Removed `createProgressDisplay` from `runtime/progressState` and
`progressDisplayLayout` and `ProgressDisplay` from `runtime/progress`.
Use `createDomProgressBar` with progress snapshots for a loading display.
`createLayeredProgress` and the measured `progressBarLayout` remain available.

## Public helper changes in 0.120.0

- Removed `splitBalancedGraphemes` from `runtime/lines`. Use `wrapWords` for whole-word layout.
- Removed `createDisclosure`, `disclosurePath`, `DisclosureStyle` and the decorative chevron CSS. The control presentation modules still provide availability and dividers.
- Use `fillNamesWith(resolve, line)` from `runtime/lines` for lazy placeholder lookup or caller-owned coercion. Existing `fillNames(line, values)` calls continue to work.

## Turned slider coordinates in 0.119.0

Pass `frameTurn: () => turn` to the DOM slider to interpret pointer steps
and drag slop along the track in a turned frame. The turn defaults to zero.
A changed turn cancels the current press. The game supplies its actual
frame turn and qualifies browser scrolling and gesture handling with its
touch-action styles.

## Phaser camera fitting in 0.118.0

Use `readCameraFit(base, scale)` and `bindCameraViewport` from
`runtime/view/phaser/cameraFit` to read the live scale manager and apply
caller-selected viewport, zoom and scroll. Call `refresh()` for a game-owned
mode change. The camera binding removes its listener on scene shutdown or
explicit disposal.

## Edge box overlap in 0.117.0

Use `edgeBoxesOverlap(a, b)` from `runtime/rect` when the caller already
stores left, right, top and bottom edges. It compares the supplied edges
strictly and preserves their precision without allocating or converting to
origin and size.

## Raw page visibility events in 0.116.0

Use `watchVisibilitySignals({ visibilityTarget, pageHideTarget }, onSignal)`
from `runtime/web/pwa/dom/visibility` for code that must handle every actual
visibility event. Pass a page-hide target only if the same callback also
handles `pagehide`. Keep save, input and frame-reset decisions in the caller,
and dispose the subscription with its owner.

## Decoded image cache in 0.115.0

Use `createDecodedImageCache(document)` from `runtime/web/ui/dom/imageReady`
when a canvas crop needs the decoded image. Share one loader per document
lifetime. Concurrent reads share a promise, and the next read retries a failed
URL. Continue using `createImageCache` for settle-only reveal readiness.

## Shared controls and retired entry points in 0.114.0

Use `ButtonContent` with `kind: "compound"` for a visible, accessible label
made from several DOM nodes. An optional `admitNativeClick` lets a spatial
pointer owner reject compatibility clicks while preserving the native
keyboard action. See [standard game buttons](ui-controls.md#standard-game-buttons).

Use `FormRowLayout.value.flowAlign: "center"` to center the value stack in
a start-aligned flowing row. Projected rows keep their measured placement.

### Removed package paths

- `runtime/load/fileShare`
- `runtime/web/pwa/buildIdentity`
- `runtime/web/pwa/dom/buildInstaller` and `runtime/web/pwa/dom/buildStore`
- `runtime/web/save/sessionStore` and `runtime/web/save/storage`
- `runtime/progress/phaser/drawProgressBar`
- `runtime/art/rgbaImage`

Import `isBuildId` from `build/buildVersion`. For Phaser load progress,
`runtime/load/phaser/watchLoader` already measures the share for waited runs.

Use `runtime/web/save/dom/pageSessionStore` for guarded page session storage
and `runtime/web/save/dom/localSaveStorage` for the page's save storage. For
custom save backends, implement the `SaveStorage` port from
`runtime/save/storage`.

Use `prepareBrowserLaunch` and `createLaunch` from
`runtime/web/pwa/dom/launch` for browser installation and updates. The
prepared context supplies the installer and build store.

For progress UI, use `runtime/web/progress/dom/progressBar`. Custom renderers
can draw from `progressBarLayout` and `progressDisplayLayout` in
`runtime/progress`. Import `RgbaImage` from `@andornaut/art-kit/build/rgbaImage`.

## Shared layout, input and texture options in 0.113.0

Use `bounds: "scroll"` on the child of a bounded layout stack that should
scroll. Keep fixed controls such as a pager in a separate sibling. Use
`bounds: "shrink"` for a child that can fit without its own scroll region.

Use `classifySemanticKey` to choose physical confirmation aliases and
`resolveKey` when keyboard actions have a different resolver from pointer
actions. Existing bindings keep their defaults. See
[Foreground input](ui-controls.md#foreground-input).

Use `setTextureFilters({ textures, skipUnchanged: true }, filters)` for
loaded image and atlas passes that can skip verified unchanged sources.
Keep the default call for passes that must reapply the filters after a
render texture resize.

## Retired interfaces in 0.112.0

### Phaser UI overlay

The experimental `runtime/view/phaser/uiCommands`, `uiComposite`,
`uiProjection` and `uiSubmitter` entry points are retired. Use the
[DOM UI controls](ui-controls.md) for interfaces over the game canvas.

The `build/phaserSource`, `runtime/view/fitCheck`, `runtime/view/settleFit`
and `runtime/view/phaser/snapshotRemap` entry points become private.
Use `build/phaserBuildPlugin` for reduced Phaser builds,
`runtime/web/view/phaser/followFrameTurn` for frame fitting, and
`runtime/view/phaser/modalBackdrop` for remapped modal backdrops.

### Origin packing and update group recipes

Remove `emitUpdateGroupRecipes` and serve the prebuilt archives emitted by
`updateGroup`. Remove origin routes that consume `updateGroupRecipesPath` or
`runtime/web/pwa/dom/updateGroupArchiveReader` once any retained deployment
that needs them has been replaced. Group URLs and decoded archive identities
are unchanged for existing prebuilt configurations.

The standalone `build/originMemberPacks`, `runtime/web/pwa/originMemberIndex`
and `runtime/web/pwa/dom/originMemberReader` exports are retired. To serve
original member URLs from a prebuilt deployment, use `groupedFirstInstall`
with `runtime/web/pwa/dom/groupArchiveMemberReader`, or keep the assets
directly hosted. See [Serving group archive members at the origin](pwa-integration.md#serving-group-archive-members-at-the-origin).

Centered unprojected Kit modal footer rows now align their face and press
geometry to the card midpoint when the leftover width is odd.

## Shared build and browser lifecycles in 0.111.0

Additive. Use `build/mapBounded` for ordered results from bounded asynchronous
work. Pass the build's existing concurrency limit.

Use `runtime/web/ui/dom/fpsReadout` to bind sampling to an existing counter
element. Pass the caller's interval and optional text formatter.

`watchPageHideSignals` in `runtime/web/pwa/dom/visibility` delivers each hidden
visibility change and each pagehide. Use it for actions such as save flushing
and input invalidation. Keep `watchVisibility` for deduped visibility state.

## Pager press feedback and RGBA helpers in 0.110.0

Set `pressFeedback: "owned"` on a Pager to use the existing press feedback
of both step buttons. Route each button through the current input resolvers.

`runtime/rgba` accepts `remapRgb({ remap, preserveTransparentRgb: true }, pixels)`
to leave alpha-zero pixels intact.

Game Kit's `build/rgbaImage` is retired. Import `blankImage` and `blitExtruded` from
`@andornaut/art-kit/build/rgbaImage`. `blankImage(width, height)` keeps the same signature.
Change `blitExtruded(source, from, extrude, target, at, bounds)` to
`blitExtruded({ from, extrude, at, bounds }, source, target)`. Omit the `bounds` field
to keep its default of `from`. The shared `RgbaImage` type remains available from
`@andornaut/game-kit/runtime/art/rgbaImage`.

## Semantic foreground press feedback in 0.109.0

Additive. A semantic foreground action can forward the opted-in control's
`beginPressFeedback` callback and retain its current guarded keydown activation.
The router clears the cue on release or ownership invalidation. Native Enter
and Space retain their browser timing.

## Owned control press feedback in 0.108.0

Additive. Set `pressFeedback: "owned"` on a DOM button or form row and return
its `holdAction()` and `foregroundAction()` from the existing input resolvers.
Use `[data-ui-pressed]` for the cue and scope native `:active` styling away
from `[data-ui-press-feedback="owned"]`. Keep the current guard and readiness
notifications. See [standard game buttons](ui-controls.md#standard-game-buttons).

## Fill rows inside action stacks in 0.107.0

Additive. `allocateActionRowWidths({ width, gap }, minima)` in `runtime/ui/actionGroup`
allocates a full row or returns `undefined` if it cannot fit. Use `cellWidth: "row-fill"`
on action grids to fill multi-button rows and keep single buttons centered. DOM layout tree columns
can use `sizing: { mode: "fill" }` for the same responsive behavior with natural
child widths. A parent or sibling establishes the stack width. Keep the caller's existing overflow
fallback. Other column modes, action group defaults and independent pagers are unchanged.

## Measured form value stacks in 0.106.0

Additive. Each row passed to `formRowsGeometry` or `FormRowsView.place` can supply a
fractional `valueHeight` in logical units. Update it after measuring the current state
and re-place the existing row. Stack centering keeps that precision until projection.
The row's hit area and legacy list-wide stack sizing are unchanged.

## Divider clearance in 0.105.0

Additive. `runtime/ui/controlPresentation` exports `DIVIDER_CLEARANCE` and
`dividerBandSize(thickness)` for 12 logical px of clearance on each side of the stroke.
The DOM `createPageDivider` accepts `{ clearance: true, orientation: "vertical" }`.
Horizontal remains the default orientation. Use the standalone size for callers that
lay out their own divider bands. Existing callers retain their current footprint.

## Form icon-to-text spacing in 0.104.0

Additive. Import `FORM_ROW_ICON_TEXT_GAP` from `runtime/ui/formRow` and pass it as
`FormRowLayout.iconTextGap` for the shared 8 logical px between the icon slot and text.
This applies to both flowing and projected forms. Existing `columnGap` still separates
text from the control and remains the icon gap fallback. Iconless rows keep their insets.

## Shared form spacing in 0.103.0

Additive. Pass `FORM_ROW_SPACING` from `runtime/ui/formRow` as the stack's `spacing`.
It prefers 25 logical px between painted groups and keeps both visible paired gaps at 8.
Use one reduced `rowGap` for compact fit. Verify targets against
`FORM_ROW_MIN_TARGET_CSS_PX` on both axes. Placed rows accept measured `painted` bounds
and an optional stack `dividerThickness` centers the rule between adjacent shown rows.
The DOM row's `setInkSpacing` applies measured text and icon offsets after caller fit.
Existing callers opt in when ready.

## Footer action edges in 0.101.0

Additive. A footer action takes `edge: "start" | "end"` (type `ActionEdge`), also through the
DOM group and the modal frame footer. It sits at that side at any count and whatever its role,
so uncounted Previous (`"start"`) and Next (`"end"`) keep their edges alone or together. Any
visible edged action puts the row in the edge-pinned layout: start actions, other secondary
actions, the middle slot, the unedged primary, then end actions. `edge` outside a footer throws
`RangeError`. Footers without an edge are unchanged.

## Action group focus in screen order in 0.100.0

Behaviour change. The DOM action group now owns its children's order: each `arrange` and
`arrangeGrid` moves the actions and a footer's middle slot into screen order (a row left to
right, a stack top to bottom, a grid row by row), so focus follows what shows. A hidden action
stays right after the visible action before it in the caller's list. A group already in screen
order is not touched, other child nodes never move, and the focused child keeps focus. Games
that relied on their own append order for focus now get screen order.

Hand-written DOM test doubles that exercise these groups need indexed, iterable `childNodes`
and `nextSibling` that reflects the current node order, returning `null` at the end. For
reordering, implement `insertBefore(child, reference)` as a move within the parent. Provide
`moveBefore` only if the fake implements it, since Game Kit prefers it when present. The
focus-preserving path reads `ownerDocument.activeElement` and checks each action's `contains`.

## Centred two-action footers in 0.99.0

Behaviour change. `arrangeActions` with `variant: "footer"` and no middle slot now centres
exactly two visible actions as one group, the row gap apart, the primary on the right. A sole
action stays centred, and three or more actions or a middle slot stay at the edges. The new
`align: "auto" | "edges"` (default `"auto"`) also passes through `ModalFooterContext`; pass
`align: "edges"` to keep two actions pinned at the edges. `align` outside a footer throws
`RangeError`.

## Modal header start slot in 0.98.0

Additive. `placeModalFrame` and `modalFrameRooms` take `context.start: { width, height }`,
and the DOM frame takes `parts.start: { content, width?, height? }` in `frame.startSlot`.
Start content sits the padding in from the card's left edge and is centred down the header.
The title stays centred, each side reserving the wider of the close clearance and the
start's, and the slot clips its content. Frames without start content are unchanged.

## Animated HUD disc pressed faces in 0.97.0

Additive. `createHudDisc` takes `pressedStrip: true`. Such a disc's enabled pressed face
plays `--ui-hud-disc-pressed-strip`, a horizontal strip of `--ui-hud-disc-pressed-frames`
equal frames, once over `--ui-hud-disc-pressed-duration`, then holds its last frame until
release. Reduced motion or a `0s` duration shows the last frame at once. Discs without the
option are unchanged.

## List drag guard in 0.96.0

Additive. `bindListDragGuard({ tapMaxDistance, legacyMs }, list)` from
`runtime/web/input/dom/listDragGuard` rejects the click a drag produces inside a list,
including drags that start on a disabled or refused row or cross rows and click through
their common ancestor. It matches by pointer ID, or for a click without one, within
`legacyMs` on the release point. Lists without it are unchanged.

## Grouped startup after force reload in 0.95.2

An installed grouped build can make one ordinary reload when a force reload bypasses its
router and the tab can record the attempt. If the reload fails to restore control, startup
uses the existing Retry screen. The launch API is unchanged.

## Browser Back corrections in 0.95.1

The shared Back guard handles desktop Firefox toolbar Back on its exact owned entry pair.
Firefox reports the same event for untagged scripted Back on that pair. After a Game Kit-owned
first-install reload, the guard can arm when the earlier document proved it was at the end of
history and the reloaded entry matches. Consumers keep the same guard API.

## Confirmed platform exit in 0.95.0

Use [the scoped Back guard](pwa-integration.md#platform-back-and-confirmed-exit) when a game
needs to release platform navigation after confirmation. The page-lifetime `guardBackNavigation`
interface is still available for existing callers.

## Turned action sizing in 0.94.2

`createActionGroup().measure()` measures the layout border box before a frame turn. Button
sizes still round up to whole base units, including at fractional fit scales.

## Migration to 0.92.0

The precache plugin now rejects `fetch-json-data-v1` with grouped or whole-build archive
updates. Use per-file updates to keep that profile. For archive updates, use the URL-array
form only for JSON families that meet its URL-independent response contract.

## Placed row heights and one-action centring in 0.91.0

- Additive. A placed form row list takes a height per row through `rows.place(context, [{ element, height }])` or `FormRowsRow.height` in `formRowsGeometry`. Heights use whole units. A row without one is a slider's `layout.height` or the layout's `height`. Each row's track, padding, icon, switch, lane, art-locked sizes and press dip follow its own height, so rows of different heights share one list instead of one list per height. Lists without per-row heights render as in 0.90.0.
- Changed. A one-action row's face is centred in the whole row, the list's padding included, with the odd unit right and below. It was centred inside the padding. A one-action row in a list with unequal left and right, or top and bottom, padding moves its face, and the face must fit the row rather than its content. In CSS the row takes no padding, and on a placed list `--ui-form-action-top` is from the row's top. A game that gave its one-action row an unpadded list of its own can place it in the shared list. Rows without an action are unchanged.

## Migration to 0.78.0

Breaking. `runtime/web/pwa/dom/launch` no longer exports the deprecated
`browserLaunchContext`. Call `prepareBrowserLaunch({ parent, onUnsupported }, policy)`
and pass a `supported` result's `context` to `createLaunch`, as in
[Production startup](pwa-integration.md#production-startup). An `unsupported` result has already shown
the shared error, so the game does not start. `createLaunch`, its options and
its behaviour are unchanged.

## Decoded group copies and DecompressionStream in 0.74.0

`precachePlugin({ omitDecodedGroupCopies: true })` stops emitting the decoded
`/.game-kit/archive-<sha256>-0.bin` copy of each compressed group. The
pointer, manifest and `group-` files are unchanged. Set it once no installed
device of the game still runs Game Kit 0.72.0 or earlier, since those pages
stage groups only from the decoded copies. Without the option the copies are
still emitted. The option requires `updateGroup` and rejects
`emitUpdateGroupRecipes`, whose groups have no compressed transport. A later
minor release, once every grouped game sets it, removes the copies and the
option.

`prepareBrowserLaunch` now also requires `DecompressionStream`. Without it the
page shows the shared unsupported error with no Retry instead of failing a
grouped first install with Loading failed. The check applies to every
production launch, because the pointer that marks a build as grouped is read
only after startup, and every browser in Vite's default build target
(Chrome 111, Firefox 114, Safari 16.4) provides it.

## Compressed group archives in 0.73.0

`updateGroup` builds without `emitUpdateGroupRecipes` emit each group as one
deterministic gzip member at `/.game-kit/group-<sha256>.bin` (`buildGroupUrl`
from `runtime/web/pwa/buildContract`). Each pointer group gains
`encoding: "gzip"` and `encodedByteSize`. Its `byteSize` and `sha256` still
describe the decoded archive, so unchanged groups keep their digests, the
build version does not depend on the transport, and devices reuse the groups
an earlier kit stored. Deploy the
new files with the rest of the output and serve them as
`application/octet-stream` without HTTP coding. An origin that reads archives
for `createGroupArchiveMemberReader` must store the `group-` files, whose
paths the reader now requests.

The build still emits each decoded archive at its
`/.game-kit/archive-<sha256>-0.bin` path, because pages on Game Kit 0.72.0 or
earlier stage grouped updates only from those files. A device on such a build
downloads the decoded archives once, then uses the compressed transport from
its next update. `omitDecodedGroupCopies` stops emitting these copies.

`validateBuildPointer` from `build/buildManifest` now accepts every pointer
the build emits, including whole-build archives, groups with sound formats and
transports, and grouped first installs. Earlier releases rejected any pointer
with `archive`, `groups` or `groupedFirstInstall`.

## Codec-aware groups in 0.72.0

`updateGroup` builds now split each group's sound alternatives into one group
per format, so group digests and counts change once and a build near the
100-group cap can exceed it. Grouped installs and updates skip groups of other
sound formats and verify against the device's reduced manifest. See
[grouped updates](pwa-integration.md#grouped-updates) and
[serving group archive members](pwa-integration.md#serving-group-archive-members-at-the-origin).

## Migration to 0.65.0

- `createButton(document, options)` passes the actual button element to
  `getState(element)` and `getAction(element)`. Zero-argument providers still
  work. Forward the element when wrapping either hook. Initial state reads may
  occur before the element is attached to the DOM.
- Pass `createDomProgressBar({ style, frame, timing }, parent)`. The timing
  field is optional and the returned handle is unchanged.
- Pass `guardBackNavigation({ onBack, stateKey, timer, createCloseWatcher, history }, eventTarget)`.
  `BackGuardContext` replaces `BackGuardOptions`. Pass the same timer and history.
  Pass `createCloseWatcher: undefined` when no watcher factory is available.
- Pass `followFrameTurn({ watch, gameSize, parent, deviceResolution }, game)`.
  Keep the live `gameSize` reference and the existing disposer. The device
  resolution field is optional.
- Pass `installCrashScreen(options, page)`. Register it at the same early
  startup point.

A timer-held touch that dismisses a dialog now protects restored focus from
the matching touch-derived mousedown on the exposed view.

## Installed-window update discovery in 0.64.1

Window focus now requests an ordinary update check even when the installed
document stays visible. The existing 60-second cooldown and explicit
Update now flow apply. Games only need to update the package pin.

## Migration to 0.64.0

The deprecated pre-0.47 package subpaths are gone. Use the [canonical paths](../guides/using-game-kit.md#api-namespaces-and-migration) in imports, mocks, CSS and generated references. Apply the mapping to JavaScript and TypeScript imports, test mocks and configuration, and stylesheet imports. Earlier migration notes use the subpaths current at the time.

A module that was exported under `runtime/` keeps its path under `runtime/`; the canonical path for `web/build/buildLabel` is `runtime/web/buildLabel`. The build and test modules moved:

| Canonical build path          | Retired compatibility path               |
| ----------------------------- | ---------------------------------------- |
| `build/buildVersion`          | `web/build/buildVersion`                 |
| `build/phaserBuild`           | `web/build/phaserBuild`                  |
| `build/buildInfo`             | `web/build/vite/buildInfo`               |
| `build/contentHash`           | `web/build/vite/contentHash`             |
| `build/gameConfig`            | `web/build/vite/gameConfig`              |
| `build/gitHead`               | `web/build/vite/gitHead`                 |
| `build/phaserBuildPlugin`     | `web/build/vite/phaserBuildPlugin`       |
| `build/phaserUses`            | `web/build/vite/phaserUses`              |
| `build/securityHeaders`       | `web/headers/securityHeaders`            |
| `build/securityHeadersPlugin` | `web/headers/vite/securityHeadersPlugin` |
| `build/hashedIcons`           | `web/pwa/hashedIcons`                    |
| `build/precacheList`          | `web/pwa/precacheList`                   |
| `build/hashedIconsPlugin`     | `web/pwa/vite/hashedIconsPlugin`         |
| `build/precachePlugin`        | `web/pwa/vite/precachePlugin`            |

The test paths replace only the `testing/` prefix with `test/`, such as `test/storageFixture`, `test/dom/failingLocalStorage`, `test/phaser/sceneStub` and `test/phaser/loaderStub`. Change the old build-info reference to `/// <reference types="@andornaut/game-kit/build/buildInfo" />`. See the [0.110.0 migration](#pager-press-feedback-and-rgba-helpers-in-01100) for raster helpers.

`runtime/web/pwa/dom/launch` no longer exports `LAUNCH_RELOAD_KEY`,
`LAUNCH_PROGRESS_KEY`, `legacyRoutingCacheName` or `legacyGroupDatabaseName`.
Use the launch lifecycle and `bootProgress()` for recovery. Version 0.69 removes
the pre-router cache migration.

## Optional install packs in 0.63.0

Added optional `packs` on `precachePlugin`. See
[Install packs](pwa-integration.md#install-packs) for configuration and fallback.

## Refusal admission and Retry press cues in 0.62.1

Pointer refusal runs only when the caller resolves a current action. Configured loading-safe Retry shows a non-ring press cue for fixed or content width, including forced colours.

## Obsolete update offers and local checks in 0.62.0

- A superseded update rejects with `ObsoleteUpdateOfferError` from `runtime/web/pwa/buildContract`. Close only the matching displayed prompt. The error names the version that started the switch. Genuine failures keep the existing error path.
- Local working-tree and release checks share one runner. `make check` requires host Node 24.21.0 or newer. Tests and packaging still run in Docker.

## Update discovery and control options in 0.61.0

- `createLaunch(...).requestUpdateCheck()` asks the existing ordinary discovery scheduler to check after the game's genuine return to Start. Explicit Update now still applies the offered build.
- Standard buttons accept guarded pointer refusal without a keyboard tab stop or an announced reason.
- The configured loading-safe Retry can fit its label with `action.widthPx: "content"`, retaining the caller's padding and height.

## Button state styling in 0.60.2

Standard controls, loading-safe Retry, crash buttons and the crash details summary use face, text or icon changes on keyboard focus, including in forced colours. Persistent borders, hit targets and native activation stay in place. An engine without the required CSS support can use its native focus indicator.

## Update activation and startup recovery in 0.60.1

Update now began revalidating the offered build after saving. Startup storage failures began reaching Loading failed, and Retry rereads startup state. See the [install and update design](../design/install-and-update.md#updates) for how superseded offers and startup failures are handled.

- Return `{ kind: "pointer-refusal" }` as the availability from `getState` to leave a non-executable button visible and skip keyboard navigation. Supply `onPointerRefusal` for guarded pointer feedback. The renderer does not announce a reason or run the action in that state.

## Required loading status checks in 0.59.1

Fix. In `createRequiredLoading`, a provider `status()` that throws while `retry()` starts no longer escapes `retry()` synchronously or leaves the attempt in flight. That `retry()` returns a promise rejected with the thrown error, the provider is not retried, and the next `retry()` starts a fresh attempt. No game change is needed beyond the version.

## Migration to 0.59.0

Breaking. The page installs and updates the game under one loader, and the service worker only routes. Each game updates its integration.

- `runtime/web/pwa/dom/launch` replaces `startOfflinePlay` (`web/pwa/dom/offlinePlay`) and `UpdateFlow` (`web/pwa/dom/updateReady`), including `launchReady`, `registrationReady`, `retryInstallation`, `offerShown`, `arriveHome`, `setOfferVisible`, `dismissOffer` and `onUpdateShown`. Call `createLaunch(context, { serviceWorkerUrl, soundFormat, onProgress, onFailure, onNetworkPlay, onUpdateReady, onUpdateState, onRequireNewer })` once, with the `context` of a `supported` `prepareBrowserLaunch` result (see [Production startup](pwa-integration.md#production-startup)), and `await run()` before game construction or save access. `"reloading"` means do not start the game. `requireNewer()` keeps its behaviour, and `RequiredUpdateState` moves to `dom/launch`.
- The required `soundFormat` (`string | undefined`) replaces the worker URL's `?sound=<format>` parameter (`web/pwa/serviceWorkerUrl`). Pass the format the page plays, chosen as before, for example the first one an audio element's `canPlayType` accepts. Each build installs, counts in progress and checks for completeness only the sound alternatives whose URL extension is that format, none of a sound without one, plus every other file. The page saves the build's manifest reduced to that choice and records the format with it, so the installer, launch and the router's staged promotion agree. A left-out alternative goes to the network if requested. `undefined` installs every alternative, as a game without sounds passes.
- A site page that does not run the launch, such as `/`, calls `registerRouter(navigator.serviceWorker, serviceWorkerUrl)` from `runtime/web/pwa/dom/launch`. It registers the router (`updateViaCache: "none"`) without installing, so an app installed from that page opens through the router, offline once a launch has installed a build. It resolves `false` where the browser has no service workers or registration fails.
- `onUpdateReady({ version, updateNow, dismiss })` replaces the home-screen offer. It fires once per staged version, on any screen. The game draws its own Update now prompt and pauses play. `updateNow(save)` awaits the game's save, then activates the staged build and reloads with no download. `dismiss()` continues play on the active build, and the next launch applies the update silently.
- `LaunchProgress` (`{ phase, value, receivedBytes, totalBytes }`, one determinate value over the first install and the boot reads) replaces `InstallationState`, `OfflineActivity` and `DownloadProgress` for the first install. Have the boot loader call `launch.bootProgress(done, total)`. After the first install reloads into the router, `run()` reports the carried value at once, so the bar keeps its value until the boot loader's first read. Show Loading failed only from `onFailure({ reason, retry })`, with Retry wired to `retry`. `reason` is `network` or `verification`. Where the device cannot install, `run()` calls the required `onNetworkPlay({ reason })` once and then resolves `"play"`, and the game plays from the network. The `reason` is `unsupported` when the router cannot register and `quota` when storage is full (`NetworkPlayNotice` in `runtime/web/pwa/buildContract`). The game shows its own notice, such as "Playing online because this device could not install the game". The kit renders nothing. Each later launch tries the install again, reusing stored files. Background updates report only `UpdateState` (`idle`, `staging`, `ready` or `failed`) through `onUpdateState`, never Loading failed. A failed one retries while the page stays visible, after 60 s and then twice the previous wait up to 15 minutes.
- The worker entry calls `runServiceWorker(policy)` with no manifest. Delete its `PrecacheManifest` and `GAME_KIT_PRECACHE_MANIFEST` uses. The worker downloads nothing, calls `skipWaiting` and `clients.claim`, serves each window its pinned build, or the active one, and leaves `cache: "no-store"` requests to the network. The installer fetches unhashed files with `no-store` and files under `hashedAssetPrefix` in the default mode, so the HTTP cache or the router may answer them with the same bytes.
- `build/precachePlugin` no longer writes a manifest into the worker. It emits the pointer `/.game-kit/build.json` and one `/.game-kit/manifest-<version>.json` per build. Serve `build.json` with `Cache-Control: no-store`, so no CDN or browser cache keeps it, and each manifest as immutable. Remove the `groups` option.
- Asset group removals include `web/pwa/assetGroups`, `web/pwa/dom/assetGroups`, `web/pwa/precacheGroups`, the group store and the activation barrier. The complete build installs before first play. Boot loads every group behind the one loader.
- Other removals include `web/pwa/updateReady`, `web/pwa/downloadProgress`, `web/pwa/dom/downloadProgress`, `web/pwa/serviceWorkerUrl` (register the plain worker URL and pass the sound format as `createLaunch`'s `soundFormat`), `runtime/web/pwa/precacheManifest` and `build/precacheList`'s `PrecacheManifest`, the old worker's `cachePolicy` helpers (`strategyFor`, `cachedUrlsOf`, `installUrls`, `installPlan`, `digestContentHash`, `precacheFetchOptions`, `cacheNameFor` and `staleCacheNames`), and `precacheFingerprint`'s grouped argument, so it is `precacheFingerprint(policy, contentHashes, byteSizes?, verifiedJsonBodies?)`.
- New paths include `runtime/web/pwa/buildContract`, `build/buildManifest`, `runtime/web/pwa/dom/buildStore` and `runtime/web/pwa/dom/buildInstaller`.
- The first launch on the router finds no active build and installs under the loader. It copies each file an old version cache holds with the manifest's size and SHA-256, then deletes the old version caches, routing records and asset-group database. Saves are unchanged.

## Verified JSON response headers in 0.58.1

Fix. A verified JSON response no longer fails on a header name outside a fixed list, so browser fetches through a CDN that adds `priority` or `server-timing` install. Only `clear-site-data`, `content-disposition`, `content-location`, `content-range`, `refresh` and `set-cookie` fail it, alongside the existing content-type, cache-control, vary, encoding, length, nosniff, redirect and source URL checks. No game change is needed beyond the version.

## Exit availability in 0.58.0

Additive. `runtime/web/pwa/appWindow` exports `canExitApp(createCloseWatcher, host)`, which is true only where the page runs in an installed app's window that a script can close, so a start screen shows Exit only there. It is `runsInAppWindow(host) && !appCannotClose(createCloseWatcher, host)`. Read it as the page loads, and call `exitApp` when Exit is chosen.

## Action font synthesis in 0.51.0

`runtime/web/progress/dom/loadingFailure` exports `LoadingFailureActionTextStyle`, extending the existing text style with optional `synthesis: "none" | "weight"` for `presentation.text.action` only. Explicit values set hardened `font-synthesis` on Retry. Omission preserves inheritance. Replacing an explicit value with omission through `setPresentation` removes the inline synthesis policy. Title/body, unconfigured fallback and legacy layout policies remain unchanged.

The caller still supplies `weight`. Qualify weight and synthesis together on the actual platform because enabling synthesis alone does not guarantee heavier glyphs or a match to another control's font. This option preserves the fixed system font stack, caller CSS size, geometry, palette and independence from game fonts or downloads.

## Configured text paint in 0.50.1

Configured headings and body text use transparent backgrounds over the caller's panel colour. Unconfigured and legacy-layout fallback backgrounds remain unchanged. Public declarations, geometry, typography and input behaviour are unchanged.

## Configured failure presentation in 0.50.0

`runtime/web/progress/dom/loadingFailure` exports `LoadingFailurePresentation` and `LoadingFailureTextStyle`. Pass optional `presentation` to `mountLoadingFailure` to configure the existing hardened fallback. Omission retains the previous native fallback and optional `layout` behaviour. `layout` and `presentation` are mutually exclusive. Invalid configurations fail before DOM mutation. Configurations are captured rather than retaining caller objects. Set `presentation.action.widthPx: "content"` with `LoadingFailurePresentation<"content">` to fit the Retry label, horizontal padding and borders within the panel. Height and centering follow the configured presentation. The default type parameter remains `number` for numeric callers.

All geometry is explicit CSS pixels. The `panel` group supplies `maxWidthPx`, `safeInsetPx`, top/horizontal/bottom padding, title-to-body and body-to-action gaps, border width, bottom lip height and shadow offset. The maximum width is configurable rather than a renderer constant. Mount inside a caller-owned frame with definite dimensions. That frame owns placement and centring. The panel bounds its width and height against that frame and scrolls overflowing content. It neither discovers a game frame nor controls the viewport or loading bar.

The `text` group supplies title, body and action styles, each with `sizePx`, `weight` and unitless `lineHeight`. Configured text uses `system-ui, sans-serif` independently of game scale and needs no font or artwork download. The `action` group supplies explicit `widthPx` and `heightPx`, horizontal/bottom padding, border width and highlight/shade heights. Callers convert their normal logical button size through their own fit exactly once. The renderer adds no CSS height floor, device-pixel multiplier or font shrinking. The `palette` group supplies explicit hex colours for the panel, text, action, action text, border, lip, shadow, highlight and shade. Optional `panel.highlightHeightPx` with `palette.panelHighlight` draws the panel's bevel row as an inset highlight of that height under the top border, painted above the lip and shadow. Give both or neither. Omitting both keeps the panel's shadow unchanged. Configured properties remain hardened against inherited page styles.

A mount with a required `presentation` returns a configured view with `setPresentation(next)`. Use it from the existing fit/resize subscription to update CSS dimensions without replacing the button or resetting retry, state, focus or held-key tracking. Validation completes before updates are applied. Dispose the view and caller subscription with their existing lifecycle. Presentation never controls retry classification, required-resource priority, activation, saves, mute or modal policy.

Explicit button dimensions and fixed text can conflict in very short frames. Scrolling does not prove that a label fits its button. Callers must qualify their supported frames and report an unavailable fit rather than silently changing the requested font or dimensions. Existing Retry singleflight, keyboard containment, exact messages and native accessibility remain unchanged.

## Retry keyboard containment in 0.49.1

The loading-failure Retry button contains Enter and Space keydown, keypress and keyup propagation while preserving native button activation and accessibility. Matching repeats and release redirected to a neutral document target after disabling or blurring Retry remain contained while focus stays on Retry or neutral. New presses at neutral targets, other controls, focus transfer and window blur end that tracking. Disposal removes its listeners.

This prevents activation keys from reaching window bubble handlers. Ancestor capture listeners still observe them, and redirected events can reach document or earlier ancestor bubble observers. It does not trap focus, suppress unrelated controls, prevent native defaults, synthesize clicks or change retry singleflight, layout, state or caller policy. No API change is required.

## Additive layout controls in 0.48.0

`runtime/ui/layoutTree` exports `LayoutColumnSizing` and `LayoutColumnTrack`. Only `columns` nodes accept optional `sizing`. The `{ mode: "equal" }` mode allocates equal fractions of the bounded content width. `{ mode: "intrinsic" }` keeps content-sized tracks. `{ mode: "tracks", tracks }` assigns one descriptor per child. Descriptors are `{ kind: "fraction" }`, `{ kind: "intrinsic" }` or `{ kind: "fixed", size }`. Fraction tracks share the space remaining after fixed/intrinsic tracks, gaps and padding. Fixed sizes use the existing logical `--ui-unit` scaling. Use explicit intrinsic/fixed descriptors for divider tracks. The renderer never infers a component role. Omission preserves legacy sizing. Invalid configurations fail before DOM mutation. Actual measurements still determine overflow or unavailable results. Track selection does not guarantee fit.

`runtime/web/progress/dom/loadingFailure` exports `LoadingFailureLayout`. Pass optional `layout` with all fields `{ actionAlign: "start" | "center" | "end", gapPx, minActionSizePx, paddingPx }` alongside `onRetry` to `mountLoadingFailure`. Numeric values are finite, nonnegative CSS pixels captured at mount. Callers convert game units. The fallback applies those values through its hardened CSSOM styles, keeps the native button label centred, and remains independent of game fonts and art. Minimum dimensions do not guarantee viewport fit. Omission retains native defaults. Shared text, single-flight Retry, stale-event guards and disposal are unchanged.

## Migration to 0.46.0

`load/phaser/watchLoader` now records and retries standalone `xml` files through the existing `retryMode` and `retryFailures` API. Install the watch before queueing XML so its ADD event captures the original base URL and resolved XHR settings. Resolved keys and URL paths are retained without duplicating the loader prefix or path. Current loader settings are restored after queueing and native dispatch. XML queued before the watch remains non-retryable because its original context is unavailable.

XML parsing failures are recorded before native loader completion, independently of network failures and without counting the same file twice in progress. Temporary native bindings are restored on settlement or disposal. The caller still selects required loads. Optional automatic retry rounds and multi-file captures remain unchanged. No game font or asset key is defined by the kit.

## Migration to 0.45.0

`watchLoader` accepts optional `retryMode(failure)` returning `"automatic"` or `"manual"`. The default preserves automatic retry rounds. The classifier receives a logical `LoadFailure` with the loader method, resolved key, captured configuration and first failed URL, with an entire captured multi-file load classified together. The caller identifies required UI or other active-view dependencies. The kit contains no required asset list. Automatic scheduling and dispatch exclude manual failures while retaining their records and original multi-file arguments. Optional failures retain their existing timers and round counts.

`watch.retryFailures(select)` explicitly requeues only currently recorded selected failures. Successful loads remain intact. Calls share an active flight and add newly selected logical loads without duplicating those already queued. Manual retries do not consume automatic retry rounds. The promise settles when the loader run completes or the watch is disposed. Settlement is not a success result. Recheck the caller's required-resource status before continuing. Use the existing `waitFor(label)` and progress handle for the same loading bar. Keep one watch for its scene lifecycle rather than disposing it to suppress a subset of retries.

`createLoadingAttempts` reruns the supplied callback. It does not clear native ES module maps or reload the document. A browser may retain a failed module record, and module evaluation failures are not repaired by importing that record again. Keep fallible application startup in an explicit attempt-owned function, with cleanup registered before acquiring mutable resources. Same-page recovery requires a genuinely repeatable provider operation. A fresh-document restart is a separate caller-owned lifecycle decision, including launch, activation and save guards.

## Migration to 0.44.0

`gameViteConfig` passes one captured `BuildMetadata` as the third `plugins(modules, repoPath, metadata)` argument and defines `__BUILD_ID__` alongside the existing `__COMMIT__`. Pass `metadata.buildId` into `precachePlugin({ buildId, ... })`. Do not independently shorten or derive it. `web/build/buildVersion` exports the pure `buildMetadata` and `isBuildId` helpers. `web/build/vite/gitHead` exports `gitBuildMetadata` for custom Vite configuration. With `buildId`, the plugin validates that the captured ID still matches clean Git source and the app define, so development, dirty source, missing Git identity or a mismatching CI commit fails the build. Without it the manifest records `UNKNOWN_BUILD_ID`.

## Migration to 0.43.0

Added required-file attempts, explicit Retry and a shared loading-failure alert. See [Required loading failures](loading.md#required-loading-failures).

## Migration to 0.41.0

Additive typed composition through `ui/layoutTree`, `web/ui/dom/layoutTree` and its opt-in `layoutTree.css`. Supply actual production component factories and use the same tree, ports, fonts and CSS for runtime and mocks. Stable keys retain DOM identity and focus across updates. Physical measurements are caller-owned. Absent or incomplete measurements report `unavailable`, never fit. The renderer reports overflow without shrinking, clipping or adding scrolling. Game navigation, labels, actions and approval remain caller-owned.

## Migration to 0.40.0

Additive shared controls. `ui/buttonLayout` and `web/ui/dom/buttonLayout` share caller-authored button geometry between Art mocks and runtime controls. Import `web/ui/dom/controls.css` explicitly. Define one named token record for both renderers. Art tooling remains structural and dependency-cycle-free. Existing `ui.css` spacing and defaults are unchanged. `ui/controlPresentation` and `web/ui/dom/controlPresentation` provide availability guards, one inherited page/modal divider and a decorative disclosure mark. Import their `controlPresentation.css` explicitly.

Use external top alignment for Buy/Details beside multiline copy, explicit centre alignment for compact quantity rows, and a common height and authored font line box/baseline for footer controls. Always centre the single foreground label inside its button face. Games retain fonts, palettes, faces, labels and navigation content.

## Migration to 0.39.0

- In `save/versionedSave`, any finite numeric header above `format.version` returns `"newer"` before integer validation, migration or decoding, including higher fractional and unsafe integer values. Lower malformed headers remain `"corrupt"`. The fresh save returned for `"newer"` is a placeholder. Keep play blocked and preserve the stored save until a compatible version can load it.
- `save/saveStore`. `SaveStore` gains `blockWrites(reason: string): void`. Add it to store test doubles. The first reason permanently fences later save and corrupt-backup writes for that store instance, including after a pending read or an encoder callback. Later reads remain available and never rearm writes. A fenced `save()` returns `"unavailable"`. Use this when another store or a session guard requires writes to stop. A backend write already entered may finish and report its actual result, including `"saved"`. The fence does not cancel or roll back that write.

## Migration to 0.36.0

Additive. `web/ui/dom/focusModality` is new, and `web/ui/dom/modalLayer` and `web/crash/dom/crashScreen` move the focus through its `focusTarget`, so script focus on a touch screen no longer shows a focus ring while keyboard players keep theirs. Optionally call `trackInputModality(document)` at boot and replace each of the game's own screen-open `.focus()` calls with `focusTarget(element)`.

## Migration to 0.35.0

- `view/phaser/tilemapCull` is new. Optionally replace a local tilemap cull with `cullToCameraView(layer)`, which culls an orthogonal layer to the area the camera shows for its own origin.

## Migration to 0.32.0

Additive. `load/phaser/watchLoader` retries multi-file loads, such as bitmap fonts and Aseprite sheets, as a whole in the same silent rounds as single files, and gives each of their files the loader's timeout. `MULTI_FILE_METHODS` lists the loader methods it covers, `MultiFileMethod` names one, and `RetryableType` adds them. Delete any local retry of fonts or sheets, and queue multi-file loads through the loader's methods after creating the watch.

## Migration to 0.31.0

Each game updates its integration.

- `ui/hitAreas` adds `HIT_RULE`, the shared press-area rule (`minTarget` 48). Replace a game-local rule or fixed press size with it.
- Loading. Pass `load/loaderConfig`'s `LOADER_CONFIG` as the Phaser game config's `loader`. In every scene that loads, call `load/phaser/watchLoader`'s `watchLoader({ console, progress: foreground, timer: window }, this)` in `init` or `preload` each time the scene starts, and mark each load the player waits for with `waitFor(label)` (boot, entering a level or area) instead of reporting Phaser's `progress` fraction or a byte share to the bar. Drop the game's own `loaderror` logging. The watch logs and retries failed files.
- Loading bar. Make the foreground loads and a forced update two progress states, and have the bar follow `createLayeredProgress(window, timing, { background, foreground })` (`progressState`) instead of either state. A bar that existed only while something loaded stays mounted and hidden while idle.
- Delete every local copy these replace. Loader timeout and retry settings, loader trackers, failed-file logging and retry, and foreground and background bar schedulers.

## Migration to 0.29.0

Additive. `ProgressBarStyle` takes optional `frameAlpha` and `trackAlpha` in [0, 1], default 1, for a translucent or invisible frame and track behind opaque fills. `checkProgressBarStyle` throws a `RangeError` outside that range. A finished measured bar can fade out after its full hold. Pass `fadeMs` as `createProgressDisplay(fullMs, fadeMs)` in Phaser or in the DOM bar's `timing`, which writes `--progress-bar-fade`. Existing calls are unchanged. Replace a game-local fade or alpha on the loading bar with these, for example `{ border: 1, fills: [0xead4aa], frame: 0, frameAlpha: 0, track: 0x181425, trackAlpha: 0.6 }` with `{ cycleMs, fadeMs: 150, fullMs: 250, segment: 0.3 }`. Pre-script markup sets the same `--progress-bar-fade` on the `.progress-bar` and paints its own translucent colours.

## Migration to 0.28.0

Additive. A DOM progress bar created with `timing` lands its travelling segment on whole pixels of the frame's units, as the Phaser bar does. The script writes `--progress-bar-segment-width` and `--progress-bar-steps` (`progressBarPixelProperties`), and `progressBar.css` steps the travel one pixel at a time. Remove game rules that round the segment or step its travel, such as a `steps()` timing on `.progress-bar-band > *` and the step count property and segment rounding that feed it, and pass the motion's own `segment`. Pre-script markup keeps its continuous travel unless its static CSS sets the same two properties on the `.progress-bar` from `progressBarPixelProperties(style, motion, frame)`.

## Migration to 0.27.0

Additive. `ui/spacing` adds `STACK_BUTTON_GAP` (8 base px) between standard buttons stacked vertically, and `ui.css` defines `--ui-stack-button-gap` on `.ui-layer`. Small buttons take `SMALL_BUTTON_GAP` in any direction, stacks included. Replace a game-local stack gap with the constant, or with `var(--ui-stack-button-gap)` inside `.ui-layer`.

## Migration to 0.26.0

- The new `ui/spacing` exports `BUTTON_GAP` (16 base px) between standard buttons side by side and `SMALL_BUTTON_GAP` (24) between small buttons. Use `--ui-button-gap` and `--ui-small-button-gap` on `.ui-layer`. Replace each game-local gap between buttons with the constants, or with the properties inside `.ui-layer`. They are undefined outside it.

## Migration to 0.25.0

Loading bars show nothing while idle, a measured bar that fills to full and then disappears, and an indeterminate segment that travels left to right until the work finishes. The static centred segment is removed. Each game updates its integration.

- `progress`. `progressBarLayout` takes a `number`. A nonfinite share lays out empty. A build-time layout of `undefined`, such as a pre-script strip, becomes the DOM bar's markup with its bands at `progressBarLayout(style, frame, 1).fills`, animated by `progressBar.css`. Match the script's markup. The track is the bar's first child, then one `.progress-bar-band` per fill, each holding one segment. The script sets `overflow: hidden` on each band, so pre-script CSS must clip the bands itself.
- `progress/phaser/drawProgressBar`. `drawProgressBar` takes a `number` and stays for measured meters. A loading bar keeps a `createProgressDisplay(fullMs)` that its progress state reports to (`state.subscribe(display.report)`), and each frame clears its graphics and calls `drawProgressDisplay(graphics, style, motion, frame, display.at(time))` with the scene clock and a `ProgressMotion`.
- For `web/progress/dom/progressBar`, import `@andornaut/game-kit/runtime/web/progress/dom/progressBar.css`. Without it a pending bar draws its segment across the whole track. Existing `createDomProgressBar(parent, style, frame)` and `update(value)` calls are unchanged and travel while pending. Pass `timing` to set the motion and hold, and subscribe `report` in place of toggling visibility to hide the bar while idle and fill it on a measured finish. The fill shows only when the last active report was measured. Reporting `undefined` before the finish hides the bar at once. To fill a measured load and then wait on work of unknown length, finish the measured operation at 1 and begin a separate one for the rest.

## Migration to 0.21.0

The install offer shows in every browser until the game is installed. Use the browser's prompt when available, or show that browser's install steps.

- `web/pwa/installState`. `MenuInstallBrowser` and `menuInstallBrowser` are replaced by `InstallStepsKind` and `installStepsKind(userAgent, maxTouchPoints)`, and `InstallFacts` drops `menuBrowser`. `InstallState` is `installed`, `prompt` or `steps`. `unsupported` and `menuSteps` are removed, and `offersInstall` is true in every state but `installed`.
- `web/pwa/dom/installFlow`. `InstallFlow.menuBrowser` is renamed `stepsKind` and is always set. `install()` returns `accepted`, `dismissed` or `steps`. `menuSteps` and `unavailable` are removed, and `steps` (no prompt held, or it failed to show) means show the steps for `stepsKind`.
- In `web/pwa/dom/installButton`, each steps dialog section is marked `data-steps="<kind>"` instead of `data-browser`.
- Supply steps for all eight kinds, typed `Record<InstallStepsKind, ...>` to cover `chromiumAndroid`, `chromiumDesktop`, `firefoxAndroid`, `firefoxDesktop`, `ios`, `other`, `safariMac` and `samsungInternet`. A dialog without a kind's section shows its `other` section.

## Migration to 0.19.0

- In `testing/phaser/sceneStub`, an override member that is an object literal now merges into the stub's member one level deep instead of replacing it, so `{ scene: { get } }` keeps the other `scene` spies. A class instance, function, array or emitter still replaces the member. To replace a whole member with a literal, assign it after construction. For example, `Object.assign(stub, { scene: { get } })`. The literal is copied. A test that changes a value later, such as advancing `time.now`, changes the stub's member (`const { time } = stub`), not its own literal.
- `testing/phaser/sceneStub`. `add` holds game object factories instead of starting empty, and `textures.list` holds `StubTexture` values, which tests seed without a cast.
- In `terrain/movementMap`, equal-seconds arrivals over one edge now resolve by the documented rule (the arrival generated first wins) instead of by heap layout, so a path may differ from 0.18.0 only where two routes take exactly the same time.
