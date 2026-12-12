# PWA integration

Configure production startup, offline build output, update transport and origin serving.

[Reference](README.md)

## Production startup

At production startup, call `prepareBrowserLaunch({ parent, onUnsupported }, policy)`
from `runtime/web/pwa/dom/launch` before creating the installer or game. It
requires Service Worker, Cache Storage and `DecompressionStream`. With a
`supported` result, pass its context to `createLaunch`. With an `unsupported`
result, the shared error is already visible and game startup stops. The callback
stops the caller's existing loading progress before the error is shown. The
returned `failure` view owns its teardown. Supply `failure.presentation` or
`failure.layout` in the preparation options to fit the existing game frame. The capability error has no
Retry action. Recoverable failures still use the installer's Retry.

## Landing page

A site page that does not run the launch, such as `/`, calls
`setupLandingPage({ installId, stepsId, serviceWorkerUrl, register }, window)`
from `runtime/web/pwa/dom/landingPage` as its script loads. It calls
`watchInstall(window)` at once, before any element lookup, then
`wireInstallButton` on the `installId` button and the `stepsId` dialog. Wiring
is skipped silently when the button is missing or the steps element is not an
`HTMLDialogElement`. Only when `register` is true, such as
`import.meta.env.PROD`, it then calls `registerRouter` with
`navigator.serviceWorker`, or `undefined` where the browser has none, and
`serviceWorkerUrl`, without awaiting it. Registering installs nothing; the
game's launch does. The module imports only the install modules and router
registration, so the landing chunk loads none of the game or the launch.

`DEFAULT_SERVICE_WORKER_URL` (`"/sw.js"`) from `runtime/web/pwa/buildContract`
is the router's URL when `precachePlugin`'s `serviceWorkerFileName` is unset
(`DEFAULT_SERVICE_WORKER_FILE_NAME`, `"sw.js"`). Pass it as `serviceWorkerUrl`
to the landing page. `createLaunch` uses it by default and accepts an explicit
`serviceWorkerUrl` for a custom router. Supply `onUpdateState` when the caller
observes staging state. `registerRouter` remains exported from
`runtime/web/pwa/dom/launch`.

## Page hide signals

Use `watchPageHideSignals(window, document, onHide)` from
`runtime/web/pwa/dom/visibility` when an operation needs every hide signal.
It calls `onHide()` on each `visibilitychange` that reports hidden and each
`pagehide`, even when the document still reports visible. Registration,
visible changes, and `pageshow` do not invoke it. Call the returned function
to remove both listeners. The caller owns save flushing, input cancellation,
and any separate blur or pointer listeners. Use `watchVisibility` from the
same module for coalesced visibility state changes.

Use `watchVisibilitySignals({ visibilityTarget: document }, onSignal)` when
the caller needs every native `visibilitychange`, including repeated or
visible signals. Supply `pageHideTarget: window` to receive `pagehide` as well.
The callback receives the original event during dispatch. Registration and
`pageshow` deliver no signal. Call the returned function to remove the
subscription. Keep any initial reset, blur listener, or event-specific action
in the caller.

Use `watchPageTeardown(window, onTeardown)` from the same module for work that
ends with the document. It listens from the call and calls `onTeardown()` once,
on the first `pagehide` whose `persisted` is not true, then removes its
listener. A persisted `pagehide` (the page enters the back-forward cache) is
ignored. The returned stop function is idempotent and safe to call inside
`onTeardown`. Restore platform Back after a back-forward cache return through
`createPageBackNavigation` (below); other restore work stays with the caller.

## Audio after the first unlock

Use `keepAudioRunning({ source, allowed?, visibility?, onResumeError? }, window)`
from `runtime/web/pwa/dom/audioUnlock` when a phone can stop a running
`AudioContext` again (a call, Siri, switching apps). It listens for every
`AUDIO_UNLOCK_EVENTS` type on the window in the capture phase (passive) and
never stops after the first unlock. Each gesture, while `allowed()` (asked each
time, default true) holds, resumes a context whose state is `suspended` or
`interrupted`, never a `closed` one. `source` is one of two kinds:

- `{ kind: "existing", get }`: `get()` is read on each gesture and resume, and
  `undefined` (no context yet, or a sound manager without Web Audio) is
  skipped. Disposal leaves the context open.
- `{ kind: "lazy", create }`: `create()` runs only inside an allowed gesture
  while there is no context. A `create` that throws leaves none and the next
  gesture tries again. Disposal closes the created context and ignores a
  rejection.

With `visibility: document`, each return to the foreground (`watchVisibility`)
resumes too. The returned `{ context, resume, dispose }` gives the current
context (`undefined` after disposal), `resume()` for an unmute or volume change
(it never creates a context), and an idempotent `dispose()` that removes the
listeners. `onResumeError` receives only the first rejected or thrown resume.
`unlockAudioOnFirstGesture` keeps its one-shot behaviour.

## Build output

`gameViteConfig` builds every game as the Cloudflare Build Output at `.cloudflare/output/v1/`, whose `workers/default/assets/` holds the site files and whose `workers/default/bundle/` holds any Worker. Delivery Kit deploys that directory by default. See [Cloudflare build](../design/build.md#cloudflare-build).

`build/precachePlugin` builds the worker entry through Vite's isolated worker pipeline as one self-contained classic script, which embeds no manifest. Shared page modules cannot split it into ESM chunks, and the build rejects worker imports or additional emitted files. Games keep classic registration through `createLaunch`.

The plugin also writes the build's manifest at `/.game-kit/manifest-<version>.json` (`buildContract`'s `buildManifestUrl`) and the pointer at `/.game-kit/build.json` (`BUILD_POINTER_URL`). The manifest lists every file the complete build needs offline under the URL the page requests, with its full SHA-256 and exact byte size, including the page, the build output it loads, the public files it links, the web app manifest's icons and the files `hashedFiles` names, every sound alternative included. Each alternative's URL extension names its format, and the page installs only the alternatives in its `soundFormat`. It also records each sound's alternatives, the `boot` files the game reads after install and any verified JSON families. The version changes with any listed file's content and with the build ID, sounds or boot files. The pointer names the version, its build ID and its manifest URL. `build/buildManifest` constructs and strictly validates both. The page and the router read them with checks that ignore fields a later kit version adds.

Pass `build/securityHeaders`' `GAME_FILE_RULES`, which include `TRANSPORT_FILE_RULES`, as `securityHeadersPlugin`'s `fileRules`, adding `BITMAP_FONT_RULE` when the game ships `.fnt` descriptors, and delete game rules for the same paths. Two file rules that set one header on the same path fail the build, since Cloudflare would join them into one header. Each transport path derives from `buildContract`. The plugin's `base` and `hashedAssetPath` default to `GAME_BASE_DIRECTIVES` and `/assets/*`, so a game calls it directly with its `heading`, `pageRules` (for example `PLAY_PAGE_RULE` and a home page rule with `CLOUDFLARE_ANALYTICS_DIRECTIVES`) and any `checkPage`. See [game security preset](../design/build.md#game-security-preset).

```ts
securityHeadersPlugin({
  fileRules: [...GAME_FILE_RULES, BITMAP_FONT_RULE],
  heading: "Written by the build from the Kit preset and each page's inline hashes.",
  pageRules: [
    { comment: "The home page.", directives: CLOUDFLARE_ANALYTICS_DIRECTIVES, path: "/" },
    PLAY_PAGE_RULE,
  ],
});
```

| Path                         | Headers                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `/.game-kit/build.json`      | `Cache-Control: no-store`                                                                                    |
| `/.game-kit/manifest-*.json` | `Cache-Control: public, max-age=31536000, immutable`                                                         |
| `/.game-kit/pack-*.bin`      | `Content-Type: application/octet-stream`, `Cache-Control: public, max-age=31536000, immutable, no-transform` |
| `/.game-kit/group-*.bin`     | The same as packs                                                                                            |
| `/.game-kit/archive-*.bin`   | The same as packs                                                                                            |

The patterns match no other Kit URL and none of `/assets/*`, `/play/*` or `/*.fnt`. The router script (`/sw.js` by default) has no rule and keeps the platform's revalidating default. `/.game-kit/records/` paths are Cache Storage keys and are never deployed.

`build/webManifestPlugin`'s `webManifestPlugin({ token, value, webManifest })` writes a game value into the web app manifest. `token` is a quoted JSON string literal held in the manifest, with its quotes, and the plugin replaces it with `JSON.stringify(value)`. It defaults to `DEFAULT_WEB_MANIFEST_TOKEN`, `"%HOME_DESCRIPTION%"`, the manifest's `description`, which each game fills with its home page's description, so a game passes only `webManifestPlugin({ value })`. `webManifest` is the manifest's URL, `"/manifest.webmanifest"` by default, as `hashedIconsPlugin` names it. The token must occur exactly once. A missing or repeated token fails the build and passes an error to the dev server. In dev the plugin serves the public directory's manifest as `application/manifest+json` and falls through when it cannot read the file. In a build it rewrites the manifest asset `hashedIconsPlugin` emits and fails when that asset is absent. List it after `hashedIconsPlugin` and before `precachePlugin`, so the manifest the precache records holds the value.

`build/generatedStylesheetPlugin` serves CSS computed in TypeScript as a file under `style-src 'self'`. See [generated stylesheets](../design/build.md#generated-stylesheets).

- `generatedStylesheetModulePlugin({ exportName, id, source, stubStylesheetImports })` resolves `id`, a virtual id ending in `.css` such as `virtual:game-ui.css`, to `\0<id>` and loads it as the string export `exportName` of the module at the absolute path `source`, evaluated on each load. The game imports `id` from script.
- `generatedStylesheetTransformPlugin({ exportName, prefix, source, stubStylesheetImports, stylesheet })` rewrites the stylesheet at the absolute path `stylesheet`, ignoring any query, before other transforms. Each `var(--<prefix>-<name>)` becomes the value `exportName`, a record of strings, holds for `name`. The page links the stylesheet itself.
- Both fail the load or transform when the export is missing or not a string (or record of strings), watch the source and every file its evaluation read, and on the dev server reload the stylesheet in every environment when one changes. Set `stubStylesheetImports: true` when the source's dependencies import `.css` files: those load as empty modules during evaluation, and `?raw` imports keep their text.
- `generatedStylesheetLinkPlugin({ css, marker, name })` writes `css` to `<assetsDir>/<name>-<hash>.css` with `build/contentHash` and serves the same text at that path on the dev server, ignoring any query. Its `post` HTML transform inserts `<link rel="stylesheet" href="/<assetsDir>/<name>-<hash>.css" />` before `</head>` on each page holding `marker`, and fails a page holding `marker` without `</head>`. List it before any plugin of the game that replaces the marker.

`precachePlugin`'s `publicFiles(directory)` returns the public files the page loads at runtime, by root-relative URL, so a game deletes its own plugin that reads and emits them. `directory.read(url)` reads one public file and `directory.files("/art")` lists every file under a directory. The plugin writes each into the output and precaches it with `hashedFiles`' URLs, which then name only build output. `build/publicFilesPlugin`'s `publicFilesPlugin({ always, scan })` ships only the public files the output names, plus `always`, in place of Vite's whole copy, and fails the build for a missing `always` file or a missing file a page or stylesheet names. List it after `hashedIconsPlugin` and `webManifestPlugin` and before `precachePlugin`. See [public files](../design/build.md#public-files).

A game's own build steps can select output files with `build/precacheList`. `bundleDependencies(bundle, roots)` follows static and dynamic imports, imported CSS, imported assets and stylesheet `url()` links from caller-chosen roots. `staticBundleDependencies(bundle, roots)` follows the same edges except dynamic imports, so a stylesheet only a lazy chunk imports and its `url()` files are left out, without changing the bundle. See [dependency closure](../design/build.md#dependency-closure).

## Platform Back and confirmed exit

Create the page's Back owner with
`createPageBackNavigation({ stateKey, onBack?, bindExit?, firefoxAndroidApp? }, window)`
from `@andornaut/game-kit/runtime/web/pwa/dom/pageBackNavigation`. It selects the
close watcher with `backCloseWatcher` from the window's `CloseWatcher`, reads
`canExitApp` once before the guard exists and keeps it as `exitOffered` for the
page's life, builds one `createBackNavigationGuard` with the window's `history`
as history, timer and event target, and enables it. It returns `{ exitOffered,
guarded, canLeave, leave, setEnabled, dispose }`. `canLeave()` and `leave()` are
the guard's. A persisted `pageshow` enables the guard again while the last
`setEnabled` value is true (true from creation), so Back is owned again after a
departure through `leave()` and a back-forward cache return. A non-persisted
`pagehide` disposes it. `dispose()` runs the `bindExit` release, disposes the
guard and removes both page listeners, and is idempotent. Creating another page
navigation for the same window and `stateKey` (a relaunch or a hot module
reload) disposes the earlier one first. `currentPageBackNavigation(window)`
from the same module returns the live page navigation built last for the
window, or `undefined` before one is built and after its disposal, so any
module reads `exitOffered` or calls `canLeave()` and `leave()` without the game
keeping its own reference.

- `onBack()` is called on each Back the guard keeps on the game that no back
  interceptor takes (below). Without it, each such Back dispatches a plain
  `Event` of type `PAGE_BACK_EVENT` (`"back-pressed"`, from
  `runtime/web/pwa/backNavigation`) on the window, and the game's screens
  listen for that type on the window.
- `bindExit(exit)` is called once with the guard's `{ canLeave, leave }` before
  the guard is enabled. The function it returns runs first at disposal.
- `firefoxAndroidApp` is `"guard"` by default: Firefox for Android's installed
  app (`isFirefoxAndroidApp`) gets the guard as any other browser. `"skip"`
  builds no guard, adds no listeners and never calls `bindExit` there, so the
  browser keeps its own Back. `exitOffered` is read either way. `guarded` reports
  whether a guard was built.

Each Back the guard keeps goes through `routePageBack(window, onBack?)` from
the same module: it is offered first to the window's back interceptors, the
one registered last first, and reaches `onBack` (or the `PAGE_BACK_EVENT`
dispatch) only when none takes it. `interceptPageBack(window, intercept)`
registers one and returns an idempotent disposer; `intercept()` returns true to
take the Back, which then reaches nothing else. Interceptors run before the
dispatch, so they precede the game's `onBack` and every `PAGE_BACK_EVENT`
listener, capture or not, whenever the game registered them. The [update offer card](#update-offer-card) and
[follower](#update-offer-follower) intercept this way. A game or test that
stands in for a Back calls `routePageBack(window)` rather than dispatching
`PAGE_BACK_EVENT` itself, which no interceptor sees.

The game keeps Back routing, through `onBack` or its `PAGE_BACK_EVENT`
listeners. To assemble the parts directly, create one
page-level guard with `createBackNavigationGuard` from
`@andornaut/game-kit/runtime/web/pwa/dom/backNavigation`. Pass the actual window `history`,
the window as timer and event target, the game's `stateKey`, and
`onBack: () => routePageBack(window, route)` with the game's route, so interceptors still come first.
Use `backCloseWatcher(navigator.userAgent, browserCloseWatcher())` to select the watcher.
`backCloseWatcher` is in `@andornaut/game-kit/runtime/web/pwa/backNavigation`.

Call `setEnabled(true)` while the game owns platform Back. Keep the guard enabled while the
confirmation is open and after Cancel. Route `onBack` through existing nested dismissal,
active play and Start rules. Keep separate Escape and in-game controls on their existing paths.

Use `canLeave()` for the platform confirmation's Exit availability. On confirmation, call
`await leave()` once. GameKit releases its current guard entry and performs one known
browser traversal or a supported one-entry app close. When it returns `false`, keep the
current screen and return to its normal input routing. `dispose()` releases the page-level
binding when the owner ends. A browser with no usable interception retains its own handling.
History interception can require trusted input before the first Back. Existing Firefox
Android installed-app support limits apply.

For a start screen's Exit, call `exitApp(browserExitPage(), options?)` from
`runtime/web/pwa/dom/exitApp` where `exitOffered` is true. In an installed
app's window it calls `close()`. Elsewhere, `tab: "home"` (the default) goes to
`HOME_URL`, and `tab: "close"` calls `close()` as well, so Exit never navigates,
even after the app window has moved into a browser tab.

## Install packs

Set `packs: { maxBytes }` on `precachePlugin` to batch small assets without changing their logical URLs. See the
[install and update design](../design/install-and-update.md#4-design) for option limits, fallback and
HTTP transfer qualification.

## Update progress

An installed launch starts a bounded deployment-pointer read before reclamation and boot.
Ordinary discovery can reuse the result after reclamation, and Start does not wait for the read.

Opt in with `LaunchOptions.onUpdateProgress` from `runtime/web/pwa/dom/launch`. Use the emitted
`UpdateProgress` phases to drive the existing loading bar.

| Phases                    | Presentation                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| `preparing`, `verifying`  | Indeterminate staging                                                                                     |
| `transferring`            | Measured `receivedBytes / totalBytes`. A fully cached stage can skip transfer.                            |
| `idle`, `ready`, `failed` | End staging. The offer comes from `onUpdateReady`.                                                        |
| `applying`                | Indeterminate Apply. The `step` reports save, verification, activation or reload.                         |
| `booting`                 | Continue the matching version's Apply in the new document. Use `counts.done / counts.total` when present. |
| `applied`, `applyFailed`  | End Apply. Continue handling any rejected `updateNow` promise.                                            |

Keep one presenter per document. Use these events instead of separate legacy staging or Apply
activity when opted in. Keep `onProgress` for first install and ordinary boot, for example through
`launchProgressSink` ([first-install progress](integration-contracts.md#offline-play-and-saves)).
Where work remains between the end of boot's reads and the first screen, pass `bootReadShare` and
call `boot.ready()` at the first screen, so the bar holds below full until it shows. Session storage
carries the version across a successful Apply. If the record cannot be used, boot reports
normally. Automatic and save-required activation use their existing reporting.

## Update offer card

`mountUpdateOfferCard(context, offer)` from `runtime/web/pwa/dom/updateOfferCard` is the in-session **Update now** card every game shows over whatever screen is up. It is a `createModalFrame` card (`role="alertdialog"`, no body) laid out by `mountModalCard`, with secondary **Cancel** on the left, primary **Update now** on the right and the close X last, each built through the game's action root (`actions.button` and `actions.closeButton`). It follows an `UpdateOfferState` ([update offer presentation](integration-contracts.md#offline-play-and-saves)) through the [update offer follower](#update-offer-follower): a visible offer opens it once the game's required loading is ready, and the card closes when the offer goes.

- **Context.** `actions` (the game's `createActionRoot`), `back` (below), `host` (a child layer of the modal layer's root, inside the action root), `layer` (the game's `createModalLayer`), `loading` (below), `card` (`mountModalCard`'s context, with the close geometry in `card.frame.close`), `pause()` and `save()`. `card.parts()`, optional, returns the rest of the card's geometry at each fit, which the card adds to its close control and footer actions: `title` (its `inset` and `inkOffset`), `bodyOutset` and `footer` (the footer group's `ModalFooterContext`, such as its `gap`). Pass the values the game's other Kit modal cards use, so the update card matches them. Optional: `appearance` (`button` for both buttons' `ButtonAppearance`, whose role the card sets; `close` for the close control's `className`, `faceClassName`, `glyph` and `shape`; `frame` for `cardClassName`, `skinClassName`, `titleClassName` and `backdropCover`), `dim` (below), `id` (default `"update-offer"`), `input` (the modal input gate the open card takes a scope on), `outsideTap` (a backdrop tap dismisses; needs `input`), `pinned` (below), `restore` (the frame's fallback focus target) and `text`.
- **Pause and focus.** `pause()` runs as the card opens and returns the release, called after it closes. Keep any pause already in effect inside it. It runs before the card opens, with the focus still on the opener, so it may record the opener or show the card's host. The card then takes the focus before its `input` scope opens ([modal frame open order](ui-controls.md#modal-frame)); a game that raises the layer holding the focus does so after the card opens, or raises the card's host itself. Closing restores the focus to the opener, else `restore()`.
- **Dim.** By default the card shows at once over the frame backdrop, which paints `--ui-modal-backdrop` (unset, nothing). A game that dims its canvas under the card passes `dim()`, which runs as the card opens, after `pause()`, starts the dim and returns `{ ready, release }`: such as the Kit's `addModalShade` with `onceBeforeRender`, or `mountModalBackdrop` and its `ready` ([display and controls](integration-contracts.md#display-and-controls)). The card stays hidden (`data-ui-pending`) and takes no input until `ready` settles (a rejection counts), then shows and takes input after the next paint (the frame's `reveal`). `release()` runs after the card closes, before the pause's release.
- **Loading.** `loading` is required: the game's required loading, the `createRequiredLoading` registry from `runtime/load/loadingAttempts` (or its `state` and `subscribe`). There is no opt-out; a context without it throws. An update that finishes staging while the game is still loading shows once loading finishes ([Updates policy](https://github.com/andornaut/game-coordinator/blob/11bc0313fbae0462e761007132ba6b61d0c80f82/docs/design/game-policies.md#updates)): while `loading.state.kind` is anything but `"ready"`, an offer is held. A held offer shows no card, runs neither `pause()` nor `dim()`, takes no Back (the game's loading screen keeps its own Back rules) and cancels nothing. Once the state is ready, the offer then current opens: one withdrawn while held never shows, one replaced shows as its replacement and a failure kept for a retry shows with the failure title. An offer made after loading opens at once. Required loading that starts again closes an open card as any close does, keeping the offer, which opens again once loading finishes. A registry with no resources is ready, so observe the boot's required resources on it before an offer can arrive; the card may then mount before boot finishes.
- **Dismissal.** The dismissal button reads **Cancel**. Cancel, the X, Escape, P, back and, with `outsideTap`, a backdrop tap cancel the offer (its `dismiss()`). Play continues on this build and the next cold launch applies the staged one.
- **Back.** `back` is required: the host of the game's `createPageBackNavigation`, the window. There is no opt-out; a context without it throws. The card is a back interceptor of that host (`interceptPageBack`) from mount until `dispose()`, so the page's back navigation offers it each Back before the game's `onBack` or its `PAGE_BACK_EVENT` dispatch: no game back listener sees a Back the card takes, whenever the game registered it, capture or not. From the card's open to its close, each Back cancels the offer and goes no further: while the card waits for its dim (the reveal is cancelled and the card never shows) and while the game's input gate holds the card. A held offer has no card, so Back reaches the game. While **Update now** switches, with the card closed, Back is swallowed: it reaches neither the offer, which stays, nor the game. Otherwise Back reaches the game as before. A `PAGE_BACK_EVENT` the game dispatches itself bypasses the card; route a stand-in Back with `routePageBack(window)` instead. Escape, P, Cancel, the X and the backdrop tap act on the shown card; while the card waits for its dim it is hidden, so only Back reaches the offer.
- **Pinned.** The card opens pinned on the [modal stack](ui-controls.md#modal-stack) by default: it stays the top card over any screen or card, a card the game opens while it shows goes directly beneath it, and its `input` scope stays on top of the gate. The focus returns into the card beneath as it closes. A game whose own `ModalInputGate` wrapper ignores `open({ pinned })` passes `pinned` to its scope, or `pinned: false` to open the card over the top card as before.
- **Update now.** Calls `offer.accept(save)` and closes the card as any close does: the focus returns to the opener, the dim's `release()` runs, then the pause's release. The switch (save, activate, reload) then runs with no card and cannot be cancelled. A failed switch the state keeps for a retry (`failure: "retry"`) still holds the offer, so the card opens again, pausing and dimming as before, titled `text.failure` with every control enabled. With `failure: "hide"` it stays closed.
- **Words.** `UPDATE_OFFER_TEXT` from `runtime/web/pwa/updateOfferText` holds `title` (Update available), `failure` (The update could not finish. Try again.), `cancel` (Cancel), `accept` (Update now) and `close` (Close). Pass `text` to replace any of them.
- **View.** `frame` is the `ModalFrameView`, `fit()` fits the open card again, `isOpen()` reports it, and `dispose()` closes an open card, releases its pause and removes it. An offer already visible opens it at once when `loading` is ready.

```ts
import { createUpdateOfferState } from "@andornaut/game-kit/runtime/web/pwa/dom/launch";
import { mountUpdateOfferCard } from "@andornaut/game-kit/runtime/web/pwa/dom/updateOfferCard";

const offer = createUpdateOfferState({ failure: "retry" });
// Once the modal layer exists; an offer waits for requiredLoading to be ready.
mountUpdateOfferCard(
  {
    actions,
    back: window,
    card: {
      content: () => safeArea(),
      families: MODAL_WIDTHS,
      family: "small",
      frame: { close: CARD_CLOSE },
      refit: [{ target: window, type: VIEW_SCALE_EVENT }],
    },
    host: modalRoot,
    input: gate,
    layer,
    loading: requiredLoading,
    pause: () => holdPlay(game),
    // Optional: the game's canvas dim, shown before the card.
    dim: () => {
      const backdrop = mountWorldDim(game);
      return { ready: backdrop.ready, release: () => backdrop.destroy() };
    },
    save: settleSaves,
  },
  offer,
);
```

### Update offer follower

`followUpdateOffer(context, offer)`, from the same module, owns the offer's lifecycle for a card the game draws itself, and `mountUpdateOfferCard` is built on it. It follows the `UpdateOfferState` until `dispose()`; an offer already visible opens the card at once when `loading` is ready, and offers are held while it is not, as on the card.

- **Context.** `back` and `loading` (both required), `pause()` and `save()` are the card's. `card(follower)` builds the game's card once, before following, given the follower its controls call. Optional: `dim()` (as the card's) and `text` (`title` and `failure`, default `UPDATE_OFFER_TEXT`'s).
- **The game's card.** `open(title, reveal)` shows it, after `pause()` and `dim()`. With a dim, `reveal` is `{ revealed, cancel }`, the shape of `ModalFrameOpen`'s `reveal`: keep the card hidden and without input until `revealed` settles `true`; it settles `false` when the card closes first. `close()` hides it and ends its input: when the offer goes, and as **Update now** starts switching, so the card is never shown while the build switches. After a failed switch the state keeps for a retry the follower opens it again with `open(text.failure, reveal)`, every control enabled. `setTitle(title)` retitles the open card, such as `text.title` once a new offer replaces a failed one. `accepts()` says whether the open card takes input, such as its modal session's. `refresh()`, optional, runs after `open` and each change while the card is open, for controls that read `acts()`.
- **Order.** Opening runs `pause()`, `dim()`, `open`, then `refresh`. `pause()` and `dim()` run with the focus still on the opener; the card takes it in `open`. Closing runs `close()`, cancels a pending reveal, then the dim's `release()`, then the pause's release.
- **Follower.** `acts()` is true while the card is open and accepts input. `accept()` (the offer's `accept(save)`) acts only then: wire **Update now** to it. It closes the card before the switch runs. `dismiss()` cancels the offer whenever the card is open, before it takes input as well (a pending reveal, input the game holds), and does nothing while the offer is held: wire Cancel (labelled Cancel), the close control, Escape, P and an outside tap to it. Back cancels on the same terms through `back`, as on the card, ahead of every game back listener and `onBack`, and is swallowed while **Update now** switches. `isOpen()` reports the card, and `dispose()` stops following and closes an open card, releasing its dim and pause. Focus restore, the modal input gate and the card's look stay with the game's card.

```ts
import { followUpdateOffer } from "@andornaut/game-kit/runtime/web/pwa/dom/updateOfferCard";

followUpdateOffer(
  {
    back: window,
    card: (follower) => ({
      accepts: () => panel?.accepts() === true,
      close: () => closePanel(),
      open: (title, reveal) => openPanel(title, reveal, follower),
      setTitle: (title) => panel?.setTitle(title),
    }),
    loading: requiredLoading,
    pause: () => holdPlay(game),
    save: settleSaves,
  },
  offer,
);
```

## Optional whole-build updates

Set `wholeBuild: true` in `precachePlugin` to download a complete archive when
the build version changes. Use it for games where copying thousands of cached
files costs more than downloading the build again. Omit the option for
ordinary delta staging.

The pointer identifies one archive by size and SHA-256. Parts are capped at
24 MiB to fit static hosting limits. The updater verifies the complete archive
once and stores it intact. The worker serves each pinned build by logical URL
from the archive index. A version match skips the archive download.

First install uses the existing bootstrap and can still use `packs`.
Archive updates fetch the archive parts only. The manifest and current files
are available for first install. Whole-build staging waits for a controlling
worker that supports the archive format. Existing in-session consent, cold-launch activation and required-save
recovery apply to complete archives.

## Grouped updates

`precachePlugin({ updateGroup, ...options })` assigns each discovered file to
one group. `updateGroup(url)` returns a stable group name for the canonical
request URL. Keep frequently changed files separate from stable assets. Each
group has its own SHA-256 and is capped at 24 MiB, including its index.

Serve the deterministic gzip at `buildGroupUrl(group)` as emitted. The
[install and update design](../design/install-and-update.md#4-design) covers group transport,
verification and the HTTP representation shared with install packs.

An unchanged version skips staging. For a changed version, the page reuses
verified groups from earlier builds and downloads missing groups one at a time.
The router serves the pinned version's files from the groups. A complete build
still has one activation, and interrupted staging preserves the active build.
First install can use the current build’s ordinary files or install packs.
Grouped staging requires a controller that supports group archives.

Set `groupedFirstInstall` with `updateGroup` to use the same prebuilt group
archives for first install and updates. It selects the emitted members that
only need to be served inside the installed game with `archiveOnly(url)`, a
predicate the game supplies, `deferDynamicImports: true`, or both.
`deferDynamicImports` selects every listed bundle file the site reaches only
through a dynamic import, such as the game a page imports after its install
([deferred bundle files](../design/build.md#dependency-closure)). These members
stay in the build manifest and group archives. Keep bootstrap resources and
anything the site serves directly out of the predicate; the build fails for a
selected file that an entry, page or stylesheet loads directly. Keep selected
members out of any separate public asset copy step as well. This option uses
static archives and is incompatible with install packs and whole-build
archives.

Sound alternatives form their own group per format under the name
`updateGroup` returns, and the pointer tags each such group with its
`soundFormat`. A grouped first install or update downloads only the groups
without a format and those in `createLaunch`'s `soundFormat` (`buildRecords`'
`installedPointer`), and verifies the stored groups against
`installedManifest(soundFormat)` before activation or staging, so the device
downloads no other format's sound bytes. An `undefined` sound format installs
every group. Grouped staging reads the build manifest for this check. Groups
an earlier kit built without format tags still install in full.

An installed build starts while the regular version check runs. If the
deployed build is already active and is missing audio for the device's format,
the same check can recover those groups when the controlling worker supports
repair. It reuses shared groups by digest and verifies the selected groups
and active and staged records before sealing. The router can serve recovered
audio alongside its pinned snapshot for the same version. Play can continue
without unavailable sounds. The old groups stay stored until build reclamation.

The build rejects more than 100 groups in grouped mode, counting each sound
format's group separately, or more than 100 listed files in specific-file
mode. This counts update units. First-install packs, and other website output
have their own layout. The `wholeBuild: true` transport is separate from
`updateGroup`.

## Serving group archive members at the origin

The router serves archived members at their original URLs from the client's
pinned build or the active build. A navigation whose URL is absent from the
selected build goes to the network without a new pin. Subsequent requests
from that page can still use the active build for listed assets. An origin
can serve `groupedFirstInstall` archive-only members from the emitted group
archives for pages without a usable installed build.
Pass the deployed `build.json` and an archive body storage callback to
`createGroupArchiveMemberReader({ readArchive }, pointer)` from
`runtime/web/pwa/dom/groupArchiveMemberReader`. The callback receives each
group's emitted path, `buildGroupUrl(group)`, and returns the stored body,
which for a compressed group is its gzip transport. Resolve the request
pathname with `reader.read(path)`. The reader locates members from the
decoded archive indexes, then serves a member only after checking the
transport size and the whole archive's size and SHA-256 from the pointer. It retains one verified archive per
instance. An unknown path returns `undefined` so the host can try ordinary
assets. A known path with a missing or invalid archive rejects. The host owns
HTTP method and cache policy.

A Cloudflare Worker host reads the archive bodies through its `ASSETS` binding.
The game's `cloudflare.config.ts` names the Worker's source as
`entrypoint` and binds `env: { ASSETS: bindings.assets() }`, and the build
bundles it into the Build Output beside the site. The game keeps no Vite plugin
of its own that builds the Worker.

To test such a reader against real archives, build groups with
`encodeGroupArchive({ soundFormat }, members)` from `build/groupArchive`. It
takes `{ url, bytes }` members and returns the pointer entry `group`, the
transport `path` and `encoded` bytes, the decoded `archive` and its index
`files`, byte-identical to the `precachePlugin` output for the same members.
Omit `soundFormat` for a group without one.

```ts
const { encoded, group, path } = encodeGroupArchive({}, [
  { bytes: new TextEncoder().encode("{}"), url: "/data/level.json" },
]);
const pointer = { ...deployedPointer, groups: [group] };
const reader = createGroupArchiveMemberReader(
  { readArchive: async (p) => (p === path ? new Blob([encoded]).stream() : undefined) },
  pointer,
);
```

## Verified JSON body reuse

`build/precachePlugin` accepts optional `verifiedJsonBodies(files)`, selecting explicit URL families from complete final emitted discovery. The URL-array form asserts public, URL-independent UTF-8 JSON with no per-URL response semantics. The plugin parses each body, compares exact final bytes and records each family's full SHA-256, byte size and URLs in the manifest's `verifiedJsonBodies`. Omission selects no families. Family metadata changes the version.

The page installer and the router apply the same response rules (`src/web/pwa/dom/transfer/verifiedJsonSource.ts`). Family requests omit credentials and reject redirects. A network response must be status 200 from the exact requested same-origin URL, with JSON MIME and UTF-8 or no charset. It fails on `clear-site-data`, `content-disposition`, `content-location`, `content-range`, `refresh` or `set-cookie`, a `private` or `no-store` directive, a Vary other than `accept-encoding`, a length that differs from an identity body, an encoding other than identity, gzip, br or deflate, or MIME protection other than `nosniff`. Any other header, such as a CDN's `priority` or `server-timing` or HTTP/1.1 `connection` and `keep-alive`, carries no body semantics and is ignored. A stored entry needs no source URL. Its `x-game-kit-sha256` header, set after verification, and a JSON content type suffice, and any other headers it carries must pass the same checks. The router hashes a stored family body in full before it serves it, and refetches it otherwise. Qualify the deployment's response headers before opting in.

### JSON-data response profile

A family may opt into `{ urls, responseProfile: "fetch-json-data-v1" }` instead of the URL array. Use this only for public JSON interpreted as data without dependencies on its response URL, per-URL headers or relative body URLs. The profile also accepts browser-decoded `zstd`, and its metadata changes the version.

The plugin rejects `fetch-json-data-v1` with `updateGroup` or `wholeBuild`. Use the URL-array form with archives only for families that meet its URL-independent response contract. Switch to per-file updates to keep the profile.

The router answers an exact canonical same-origin GET data request (empty destination, nonnavigation mode, no Range or If-Range header) for a profile URL with the verified body and only `Content-Type: application/json; charset=utf-8` and `X-Content-Type-Options: nosniff`. Navigation and every other request context for a profile URL get that URL's own original response from the network, never the body alias. A profile URL with a query or another noncanonical form is refused. This mechanism provides neither parsed-object caching nor a download-time guarantee.
