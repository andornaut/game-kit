# Migration and release notes

Check the entries for the versions you are crossing. Historical entries use the public paths and behaviour of their release.

[Reference](README.md)

## Unreleased

The next release is a major version.

- Game Kit requires Node 26.15.1 or newer; Node 24 is no longer supported. Set `.nvmrc`, CI and check images to 26.15.1 or newer, and raise the game's own `engines.node`, whose `^24.22.2 || ^26.12.0` allows older versions (Ada, Archie, Chibi).
- Copy diagnostics shows "Diagnostics copied." in the graphics status's `feedback` for 3 seconds after a
  successful copy. Check that the game's Settings layout has room for it (Ada, Archie, Chibi).
- No API changes.

## Uploads, idle frames and equal writes in 3.0.0

- `setTextureFilters` always sets a live WebGL texture's filter in place, and its `inPlace` option is
  gone. Delete `inPlace: true` (Ada, Archie). Nothing else needs a change.
- `filterWithoutUpload(renderer)` from `runtime/view/phaser/textureFilter` stops Phaser uploading each
  texture twice in a game with `antialias: false`. It replaces Ada's `filterOnce`.
- `runtime/web/pwa/dom/frameDemand` replaces Ada's `createFrameDemand` and `wakeOn`. A test's loop
  stand-in also needs `started: true`.
- `setLoopState(state)` and `idleText` on the FPS readout replace Ada's `setState` wrapper.
- `runtime/web/ui/dom/domWrite` replaces Ada's `domWrite`. The element is the last argument.
- A refresh of a shared control writes only what changed. `setMode` on a navigation disc with the
  mode it already shows leaves its faces alone.

## Full storage message in 2.1.0

No consumer change is required.

- `mountLoadingFailure` shows `LOADING_FAILURE_TEXT.storageFull` above Retry when the failed state's
  `error` is `"quota"`, as `createLaunchFailureState` reports for a launch that found the device's
  storage full. A test that expects the shared body for a `quota` launch failure expects this text.
- The optional `failureBody(error)` context field replaces or translates the text.

## Retired installers and helpers in 2.0.0

A build installs and updates only through its groups. A device that stored a per-file build with an
earlier version still launches it, offline too, and updates from it to a grouped build.

- `precachePlugin` requires `updateGroup` and `groupedFirstInstall` and loses `packs`. All three
  games already set both and none sets `packs`. `groupedFirstInstall` needs `archiveOnly` or
  `deferDynamicImports`, and a test that calls the plugin directly passes both options. A deployed
  pointer without groups is a `verification` failure.
- `BuildPack` and `BuildManifest.packs` are gone from `runtime/web/pwa/buildContract`.
- `LaunchOptions.onNetworkPlay` and `NetworkPlayNotice` are gone, because only a per-file install
  played from the network. Remove the option and the game's notice for it, with its texts and tests
  (Ada, Archie, Chibi). A device that cannot install reports `onFailure` with Retry, as grouped
  builds already did.
- `LaunchOptions.onUpdateState` and `UpdateState` are gone. Use `onUpdateProgress`: its
  `transferring` phase carries `receivedBytes` and `totalBytes`, and an update that reuses every
  group reports no transfer (Archie).
- `LaunchContext.installBuild` and the store methods only the per-file installer used are gone. A
  test that builds its own `LaunchContext` drops them.
- `runtime/view/phaser/tilemapCull` is gone: Phaser 4.3.0 culls a tilemap layer to the area a camera
  with any origin shows. Delete the `cullToCameraView` import and call (Chibi).
- `memoryStorage` is gone from `runtime/save/storage`, which keeps the `SaveStorage` type. In tests
  use `storageFixture` from `test/storageFixture`: `memoryStorage()` becomes `storageFixture()` and
  `memoryStorage(entries)` becomes `storageFixture({}, entries)` (Ada, Archie, Chibi).
- `SessionStore` is renamed `PageStore`, imported from `runtime/web/save/dom/pageLocalStore`
  (Ada, Archie).
- `followFrameTurn` with `deviceResolution` no longer emits a `RESIZE` with a display size scaled by
  the old zoom when the device pixel ratio changes. No action is needed.

## Reported failures and WebGL check in 1.4.0

No API is removed. Check these behaviours when you adopt it:

- `prepareBrowserLaunch` also requires WebGL, so a browser without it gets the existing
  unsupported view.
- `LaunchFailure["reason"]` gains `"quota"` for a grouped first install that finds storage full.
  An exhaustive switch over the reason needs the case. A failed pointer read after a failed
  worker registration is a `network` failure with Retry instead of network play.
- The router serves a cached build when storing its pin fails.
- The install offer counts the `minimal-ui` display mode as installed.
- `weightedPick` throws `RangeError` unless there is one weight per item, each finite and at least
  0, with a positive total. `parseBitmapFont` throws `RangeError` on text that is not an XML
  BMFont.
- A modal layer without a router ignores a key with Alt, Ctrl or Meta held and one that is already
  `defaultPrevented`. A scene that receives such keys must filter them itself: `QuitScene` needs a
  `sceneKeyAllowed` check (Archie).
- `watchLoader` no longer writes a timeout into each file's `xhrSettings`; Phaser 4.3.0 applies the
  loader's. A test that reads it expects `undefined` (Archie). `loaderStub` matches.
- `mountModalCard` without `onMiss` logs a layout miss with `console.error`. A failed Retry callback
  and a failed modal backdrop capture are logged too.
- `requiredFontFace` takes an optional `timeout` with `timer`, and `ButtonSkinSource` an optional
  `onError`. `requiredStylesheetFont` skips a stylesheet it cannot read.
- An action root's factories throw on a disposed root before they build a view, and a disposed
  modal layer removes `aria-modal` from its open cards. `guardSceneInput().drawn()` counts only
  its first call.
- Validation errors name the item, row or value, and the reason of a failed save encoding includes
  its cause. Tests that match the old text need the new one.

## Vite env option in 1.3.1

- The precache worker build uses `envDir: false`, so Vite 8.4 no longer warns about `envFile`. No
  action is needed.

## Audio opened from the caller's gesture in 1.3.0

- `AudioKeeper` gains `open()`, which creates or resumes the keeper's context inside the caller's
  own gesture. The change is compatible; only a test double typed as `AudioKeeper` needs the
  method. `resume()` still never creates a context.

## Modal touch compatibility in 1.2.1

- The shared action and backdrop press guards retain touch ownership across modal changes.
  Games keep their existing scope and admission rules and can remove duplicate compatibility
  click suppression after native input verification. No new action-root option is required.

## Centred footer rows in 1.2.0

- `ActionFooterAlign` takes `"centre"`: a footer row without a middle slot or a visible action
  edge centres every visible action as one group, the primary on the right, at any count. The
  change is compatible, so no action is needed; a game selects `align: "centre"` where its policy
  centres footer rows.

## Footer grid by action count in 1.1.0

- `ModalFrameParts.footer.fallbackGrid` takes an optional `from`: at or above that many visible
  actions the footer uses the grid even when its row fits. The change is compatible; omitting
  `from` keeps the previous layout, so no action is needed.

## Version 1.0.0

- 1.0.0 carries the 0.182.0 interface unchanged. From 1.0.0 on, an incompatible change is a major
  version with a note here.
- Development pins move to `@cloudflare/vite-plugin` 2.2.0 and `@cloudflare/config` 1.3.0, which
  the peer ranges `^2.0.1` and `^1.0.0` already allow.

## Boolean option defaults in 0.182.0

An omitted Boolean option now means false; see
[Interface conventions](../guides/development.md#interface-conventions).

- `ModalOptions.pausesPlay`, `ModalFrameOpen.pausesPlay` and `ModalStack.pauses()` are gone.
  The game decides which open cards pause play: remove `pausesPlay` from modal and modal frame
  options and derive pause state from the game's own cards, such as the dialogs in
  `stack.dialogs()`, instead of `stack.pauses()` (Ada).
- `ModalFrameOpen.modal` is gone. A frame opened with `layer` is modal; one opened without it
  opens off the modal layer as a page does. Drop `modal: false` and keep omitting `layer`
  (Chibi). A card or full-screen frame opened without `layer` no longer throws, and `close`,
  `live`, `outsideTap` and `pinned` still require `layer`.
- `setTextureFilters` always leaves a source whose filter is already applied, in both the
  context and the manager form. Remove `skipUnchanged` from the context (Archie, Chibi).
- `UpdateOfferCardContext.pinned` is gone; the update offer card always opens pinned.

## Retired build formats and old-page update support removed in 0.182.0

- `runtime/web/pwa/buildContract` no longer exports `buildArchivePartUrl`, and `BuildPointer`
  has no `archive` field. `BuildManifest` has no `verifiedJsonBodies` field, and the
  `VerifiedJsonBody` type is gone. `BuildGroupReference.encoding` (`"gzip"`) and
  `encodedByteSize` are required, so `buildGroupUrl(group)` is always
  `/.game-kit/group-<sha256>.bin`.
- `build/buildManifest`'s `validateBuildPointer` rejects a pointer with `archive` and a group
  without its gzip transport fields, and `validateBuildManifest` rejects `verifiedJsonBodies`.
  The page ignores `archive` and `verifiedJsonBodies`, installing such a build file by file,
  and refuses a pointer whose groups lack the transport fields.
- Remove `omitDecodedGroupCopies` from `precachePlugin` options. The build no longer emits
  decoded group copies at `/.game-kit/archive-<sha256>-0.bin`, and `TRANSPORT_FILE_RULES` from
  `build/securityHeaders` no longer has that path's header rule. A test that expects that rule,
  such as Chibi's security policy test, drops it.
- `LaunchContext` has no `archiveStore`, and `LaunchContainer.controller` is
  `{ scriptURL } | null` without `postMessage`. The router answers no group or group-repair
  probe; the page stages groups once the router controls it.
- Devices running a page from Kit 0.72.0 or earlier stop receiving updates until their site
  data is cleared. A page from before the router probes may stage a grouped build its router
  cannot serve until the browser updates `sw.js`. A device that holds a stored whole-build
  archive loads from the network on its next online launch and stages the deployed build.
