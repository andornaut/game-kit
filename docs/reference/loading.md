# Required loading

Keep required-file recovery and progress in the caller’s existing launch and loading flow.

[Reference](README.md)

See the [progress and loader contracts](integration-contracts.md#loading-and-progress) for renderer and Phaser loader configuration.

## Required loading failures

`runtime/load/loadingAttempts` exports `createLoadingAttempts({ load, onState, onReady? })`. Call `start()` once. The controller marks the attempt loading synchronously, then invokes `onState` and `load` in a microtask. Disposal before that microtask prevents `load` from running. Concurrent calls share the in-flight promise. After it settles, `retry()` starts a new attempt only from failed state.

`load(attempt)` owns required-file classification and foreground progress. Use `attempt.isCurrent()` to guard stale progress updates and `attempt.onCancel(cleanup)` to register aborts, partial-instance teardown, and listener removal. Failure or disposal runs those hooks. Success discards them and transfers ownership of the live resources to the caller.

For page-lifetime required sets, `createRequiredLoading(initialResources)`
observes providers with `status()` and `retry()`. Register late providers with
`observe(resource)` and call `invalidate()` after provider status changes.
`subscribe(listener)` reports immediately and returns an unsubscribe function.
`wait(ready)` registers a one-shot continuation and returns its unregister
function. Readiness is rechecked between callbacks, so one callback can add
another required set before the next continuation.

The registry snapshots failed providers when a retry starts and rechecks each
before calling it. Overlapping calls share the active promise. A provider
observed mid-retry participates in readiness immediately. Its retry callback
can run on a subsequent explicit retry after the active promise settles.
A throwing `status()` counts as failed. One that throws when retry starts
rejects that retry and ends the attempt.

Choose one provider per independently tracked resource, or use an aggregate
provider when a group owns its own failure and retry policy. An aggregate can
report a group failure while a sibling is loading. Separate leases expose each
sibling's loading state to the registry and can keep Retry busy longer. Dispose
subscriptions, registry, and view with the page lifecycle. Provider I/O and
successful resources remain caller-owned.

Use `required.observe(requiredAttempt({}, attempts))` from `runtime/load/loadingAttempts` to register an existing controller. Keep the returned release function. The adapter reads the current state on each status check. Idle and active attempts report loading, failures report failed and successful attempts report ready. A disposed attempt stays loading unless you pass `disposed: "ready"`.

- Call `required.invalidate()` in the controller's `onState` after updating caller state. The adapter creates no subscription. Disposal emits no state notification, so release the resource or invalidate explicitly.
- Pass `ready: () => visible` to hold a successful attempt until the first visible frame. Invalidate when visibility changes. Alternatively, pass `ready: () => false` and release the observation on that frame. Register any successor before releasing its predecessor.
- Retry calls `attempts.retry()` by default. Supply `retry` for caller-owned recovery such as document reload. Its return passes through unchanged. A pending promise keeps Retry in flight. A void callback that still reports failed holds Retry until invalidation, a status change or removal.

Continue entry through `onReady`, or check `state.kind === "ready"` only after the attempt promise settles. Failed attempt promises also settle normally. Keep the existing launch/activation/newer-save guards around the caller's entry path. The mechanism never reads/writes saves, activates workers, reloads or creates a progress bar.

`runtime/web/progress/dom/loadingFailure` `mountLoadingFailure(context, parent)` returns `{ element, update, dispose }`. Wire `update` to the controller's `onState` and `context.onRetry` to its `retry`. The context also takes:

- `presentation` (`LoadingFailurePresentation`) to style the panel, text and Retry in explicit CSS px; the view then also has `setPresentation(next)`. Set `presentation.action.widthPx: "content"` to fit Retry to its label.
- `layout` (`LoadingFailureLayout`, `{ actionAlign, gapPx, minActionSizePx, paddingPx }`) to space the native fallback. `layout` and `presentation` are mutually exclusive, and an invalid configuration throws before any DOM change.
- `body` in place of `onRetry` for a notice with no Retry, such as the unsupported-browser error, showing that text under the shared title.
- `failureBody(error)` to translate or replace the body of a failure with Retry. It receives the failed state's `error` and returns the text, or `undefined` for the shared text.
- `bindHoldAction` to bind Retry under the game's hold rule, and `foregroundInput` to register the card with the foreground router.

Mount in a visible, non-inert parent outside font/art reveal gates. Native sans-serif and CSS system colours keep the shared alert readable if the game font or UI art fails. The same `LOADING_FAILURE_TEXT` gives every consumer the title `Loading failed`, the body `Some game files could not load. Try again.`, and the button `Retry`. A failed state whose `error` is `"quota"`, the reason `createLaunchFailureState` reports for a launch that found the device's storage full, shows the `storageFull` body instead, `This device's storage is full. Free some space, then try again.`, and keeps Retry. Raw errors are not rendered. A Retry callback that throws or rejects is logged with `console.error` and the alert keeps the same text. Success continues once. Another required failure returns the same alert. Dispose the view and controller together. Caller I/O already in flight is not cancelled by disposal.

Show the progress of loads and retries on the single top loading bar, `runtime/web/progress/dom/topProgressBar`'s `mountTopProgressBar` ([contract](integration-contracts.md#loading-and-progress)), following the same foreground progress state.

### Failure layout and presentation fields

`layout` values are finite, nonnegative CSS px captured at mount; the game converts its own units. The fallback applies them through its hardened CSSOM styles and keeps the native Retry label centred. Minimum sizes do not guarantee that the panel fits the viewport. Omitting `layout` keeps the native defaults.

`presentation` gives every length in explicit CSS px and every colour as hex, captured at mount:

- `panel`: `maxWidthPx`, `safeInsetPx`, `paddingTopPx`, `paddingXPx`, `paddingBottomPx`, `titleBodyGapPx`, `bodyActionGapPx`, `borderWidthPx`, `lipHeightPx`, `shadowOffsetPx` and optional `highlightHeightPx`, the bevel row drawn under the top border above the lip and shadow.
- `text`: `title`, `body` and `action`, each `{ sizePx, weight, lineHeight }` with a unitless line height; `action` also takes `synthesis`. The text uses `system-ui, sans-serif` and needs no game font or art.
- `action`: `widthPx` (a number, or `"content"` with `LoadingFailurePresentation<"content">` to fit the label, horizontal padding and borders within the panel), `heightPx`, `paddingXPx`, `paddingBottomPx`, `borderWidthPx`, `highlightHeightPx` and `shadeHeightPx`. Convert the game's logical button size once; the renderer adds no height floor, device-pixel multiplier or font shrinking.
- `palette`: `panel`, `text`, `action`, `actionText`, `border`, `lip`, `shadow`, `highlight`, `shade` and optional `panelHighlight`. Give `panel.highlightHeightPx` and `palette.panelHighlight` together or not at all.

Mount a configured panel inside a caller-owned frame with definite dimensions. The frame places and centres it; the panel bounds its width and height to the frame and scrolls overflowing content. Call `setPresentation(next)` from the game's fit subscription to resize without replacing Retry or resetting its state, focus or held keys. Explicit sizes and fixed text can conflict in very short frames, and scrolling does not prove that a label fits: qualify the supported frames and report an unavailable fit instead of changing the requested sizes.

## Required web fonts

`runtime/load/dom/requiredFonts` provides two `RequiredLoadingResource` factories for `createRequiredLoading`. Each resource adds `onStatus(listener)`, which calls `listener` after `status()` may have changed and returns an unsubscribe function. Pass the registry's `invalidate`, and unsubscribe with the registry's teardown so no settle reaches it afterwards.

`requiredFontFace({ document, loading, timeout?, timer? }, { family, source, descriptors })` constructs a `FontFace` from a CSS `src` value such as `url("/fonts/body.woff2") format("woff2")` and descriptors such as `{ display: "block", style: "normal", weight: "400" }`. Each face registers at most once per document: a repeat call with the same family, source and descriptors returns the same resource. The face joins `document.fonts` before any load. `loading: "eager"` starts an unloaded face loading at once. `"lazy"` leaves the load to the page's first use of the family or to `retry()`. Status is `ready` once the face has loaded, `failed` once it errored and `loading` otherwise. `retry()` resolves at once for a loaded face and shares a load in flight. It deletes an errored face from `document.fonts` and adds a new one before loading it. A failed load rejects `retry()` with its error. Give `timeout` in milliseconds and `timer` (such as `window`) together: a load that an eager start or `retry()` begins and that has not settled by then makes the status `failed` and rejects that `retry()`, and the next `retry()` replaces the face as it does an errored one. A face that loads after its timeout is `ready`. The latest call that gives a timeout sets it for the loads started after it, and one of the two without the other throws `RangeError`. Without them there is no timeout, and the page's own first-use load of a lazy face never has one. `onStatus` listeners run when the current face settles, however its load started. Without `document.fonts` or `FontFace` the factory registers nothing and returns `undefined`, and the caller decides whether that fails.

`requiredStylesheetFont({ document, size, timeout, timer }, { family, weight })` validates one weight of a family that the document's stylesheets declare with `@font-face`, so the page keeps one font source. Call `start()` once the stylesheets have loaded, and `dispose()` with the registry. Each attempt looks the face up in `document.fonts` by family and weight. It reinserts an errored face's rule (the last matching rule) at its index. That edit can replace the sheet's other faces, so from then on every attempt also validates each weight the sheet declares for the family. A weight is ready when its current face has loaded, `document.fonts.load` of its specification (`<weight> <size> <family>`, the family quoted unless it is one identifier) includes that face and `document.fonts.check` passes. A missing rule or face, a failed load, an unusable face or the `timeout` in milliseconds fails the attempt. A stylesheet whose rules cannot be read, such as a cross-origin one, is skipped, so a rule it holds counts as missing. The timeout is cleared when the attempt ends or is cancelled. A stale attempt returns without judging, and `retry()` starts another attempt only from failed state.
