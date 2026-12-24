# Install and update design

The page downloads, verifies and stages every build, and the service worker only routes each
window to its pinned or active build. Paths are relative to `src/web/pwa/` unless shown
otherwise. The summaries of [install and offline play](../summaries/install-and-offline-play.md),
[updates](../summaries/updates.md) and [grouped builds](../summaries/grouped-builds.md) record the
decisions and their reasons.

## Design

### Components

- `build/precachePlugin` records hash and size for every URL. It emits `/.game-kit/manifest-<version>.json`, a pointer at `/.game-kit/build.json` with `schema`, `version`, `buildId`, `manifest`, `groups` and `groupedFirstInstall`, and one gzip transport per group. It fails the build without `updateGroup` and `groupedFirstInstall`. `build/securityHeaders`' `TRANSPORT_FILE_RULES` serve the pointer with `Cache-Control: no-store` and every digest-named transport file as immutable. The worker reads installed build metadata from storage.
- For a grouped first install with the shared security headers plugin, the Play group carries a digest-named policy member holding the generated CSP and Cache-Control for the archived document. The router verifies the member and document digests once per retained archive and applies those headers to that document's navigation. A cache without a policy member keeps offline navigation after its HTML groups verify against the stored pointer. See [Grouped updates](../reference/pwa-integration.md#grouped-updates) for the plugin order and header rules this needs.
- `dom/storage/buildStore` owns the cache layout, records and reclamation, and reads the [per-file builds](#stored-per-file-builds) that earlier versions stored.
- `dom/launch/launchGroups` installs and stages grouped builds, with `dom/transfer/buildArchiveDownload` and `dom/storage/buildGroupStore`.
- `dom/launch/launch` runs the loader, update discovery and in-session Update now.
- `dom/routing/serviceWorker` serves the client's pinned build or the build named by `active`. It uses `skipWaiting` and `clients.claim`. The page owns install and staging downloads. `no-store` requests bypass the router. The router prunes closed clients' pins on activation and on navigation at most once a minute, sparing pins written within that minute.

### Driver

The page drives every download, with no SW event held open. A build installs and updates only through its groups: one group at a time, one attempt per group, 30 s inactivity timeout, with update transfers starting only while the page is visible. A deployed pointer without `groups` that is not already running fails with `verification` and a message that says the build is not grouped: as a launch failure on first install, and as a failed background update otherwise.

### Stored per-file builds

Earlier versions installed builds file by file: each file in the build's cache under its URL, and the reduced manifest in the records cache. No version installs or stages that way now, but a device that holds such a build keeps it. The router serves an active per-file build and promotes a fully staged one, offline too. The page plays the active build, and verifies a staged one with `buildStore`'s `readManifest` and `complete` before it activates or reloads into it. The next deployed build stages from its groups, all of them downloaded, since a per-file build stores none. A partial per-file staging has a cache and a manifest record but no `staged` record, so the launch reclaims it like any other unused build.

### Sound formats

The page passes `createLaunch`'s `soundFormat`, chosen by the game (for example with `canPlayType`). The manifest lists every alternative; an alternative's format is its URL extension. `buildRecords`' `installedManifest` reduces a manifest to the alternatives in that format, none of a sound without one, plus every non-sound file. A left-out alternative requested later goes to the network. `undefined` installs every alternative.

### Sound-format groups

With `updateGroup`, the producer puts each format's sound alternatives in their own group under the returned name and tags it with `soundFormat` in the pointer. Grouped first installs and updates reduce the pointer to the groups without a format plus those in the page's format (`buildRecords`' `installedPointer`). Progress, the sealed group marker, completeness, staged promotion and the router read that reduced pointer. A marker sealed for another format, the same build with the same groups without a format, does not conflict: install or staging stores the new format's groups beside it, reusing shared groups by digest, and sealing replaces the marker in one write under the build-state lock. The other format's groups stay until the build is reclaimed, so a router snapshot that still reads them keeps working. Activation and staging still require the device format's marker. Before activation or publishing `staged`, launch checks that every stored member is a manifest file of its size and that every file selected by the internal `installedManifest(soundFormat, manifest)` is stored. Untagged groups from earlier builds may also hold left-out alternatives and still pass. A grouped sound request missing from a router snapshot can use a recovered sound group for the same version. Otherwise an unlisted alternative goes to the network. An origin can serve archive-only members to pages without an installed build through `createGroupArchiveMemberReader`, which verifies the whole group archive against the pointer before serving a member.

### Active-build audio recovery

If the device's sound format changes, online startup can recover audio for the still-deployed active build when the controlling worker supports repair. The page reuses shared groups, verifies the selected members and rechecks the active and staged records before sealing. This keeps the selected build and its client pins. The repair runs with update discovery after `run()` resolves `play`, so play never waits for it. Offline startup and failed repair leave the unavailable sounds missing.

### Layout

`<prefix>build-<version>` per build; `<prefix>records` holds `active`, `staged` and client pins. Entries are written only after size and SHA-256 pass, with header `x-game-kit-sha256`; `Cache.put` is atomic, so presence plus header proves verification.

### Resume

An interrupted install or staging keeps every group it stored. The next attempt reuses a group stored for this or any other build by digest and downloads only the rest.

### Redeploy

Each install or staging attempt works from one read of `build.json`. When a group download fails, and again before sealing, the page rereads `build.json`. If the deployed groups differ, it restarts on the new pointer and reuses the stored groups that both builds share. Game deploys are unchanged.

### Progress

One determinate value in [0, 1]. Manifest byte totals cover
download and boot files. A group download reports received transport bytes, and the Phaser
loader reports the bytes of settled boot files. The active-record write
contributes 1%. The write can finish before boot, and progress reaches 100%
once both are complete. After the first install reloads, `run()` restores and
reports the carried value.

### Verification

A group download is checked against its transport size as each chunk arrives, and against the decoded archive's size and SHA-256 before it is stored. Sealing checks that every group of the device's format is stored and that their member URLs are unique. Each install and staging attempt runs `storage.estimate()` before it downloads and fails early on quota when the missing groups' decoded bytes do not fit. An absent or failed estimate skips the check. No installer asks for persistent storage; the game asks once at boot, installed or in a browser tab (`runtime/web/pwa/storagePersistence`).

### Activation and switch

First install writes `active=<version>` and boots from cache in a claimed, controlled session. An update writes `active=<staged>` and reloads (Update now) or is promoted at launch (below). A navigation uses its resulting client's pin when present. Otherwise the router tries staged promotion and reads `active`. A navigation whose URL is absent from the selected build goes to the network without a new pin. Participating pages and the router serialize changes to the active and staged records where Web Locks is available. Other windows keep their pins. The launching page deletes builds neither active, staged nor pinned by a live client.

### Updates

The page checks `build.json` at launch and wakes discovery on visibility return, window focus and reconnect. Games call `createLaunch(...).requestUpdateCheck()` on genuine start-of-play and return-to-Start/Home transitions. The ordinary wake scheduler shares one 60-second cooldown and defers one eligible check for the remaining time while visible and online. Discovery is event-driven. A newer build stages into `build-<new>`, copying stored groups by digest and downloading the rest before writing `staged`.

- Cold launch automatically activates a complete, verified staged build before game code or save initialization. On a routed document navigation with no resulting-client pin, the router checks completeness and rechecks the records before promoting and serving the build. A document reload handled by the router follows the same rule. Existing pinned windows keep their builds. If the page starts with a complete distinct staged build, `run()` can reload once into the router before gameplay.
- During a session, `onUpdateReady({version, updateNow, dismiss})` fires once per staged version per document, on any screen. The game draws the Update now prompt and pauses play. `updateNow(save)` awaits the game's save, then checks that the offered build is still staged for the same active build. It reloads without downloading after activation or if the offered build is already active. A superseded offer rejects with `ObsoleteUpdateOfferError` from `runtime/web/pwa/buildContract`, leaving both records alone. The error's `version` names the offer that began the shared switch. Clear the prompt only if that version matches the accepted offer and the same offer is still displayed. An obsolete rejection from an earlier switch leaves a displayed successor actionable. Genuine save and switch failures keep the caller's error handling. The next ordinary check can report a successor that has not been offered to the game yet. On `dismiss()`, the game closes the prompt and restores the previous view, focus and pause state. The active build keeps serving, and the staged build remains available for cold launch.
- Start/Home and foreground returns in the same document only wake discovery. Newer-save recovery through `requireNewer()` is a separate automatic activation path. The game keeps gameplay, incompatible save loading and all save writes blocked until the new document proves compatibility.

### Failure and recovery

An absent record has no cache entry. Navigation goes to the network when there is no active build. See the [router contract](../reference/integration-contracts.md#router) for cache misses. First-install state (`onProgress`, `onFailure`) and background updates (`onUpdateProgress`) are separate channels. A failed background update retries silently while visible after 60 seconds, then doubles the delay up to 15 minutes. Hiding the page or disposing the launch cancels the timer. Loading failed covers foreground install failures and failed startup storage reads. Retry rereads startup state before deciding whether to resume an install. A failed read does not establish that the active record is absent. A first install never plays from the network: a failed registration is a `verification` failure, and full storage, found by the estimate or by a `QuotaExceededError` from a group write, is a `quota` failure with Retry. When registration fails and the pointer cannot be read either, the failure is `network`. Without an active record, each later launch tries the install again and reuses stored groups. Before any of this, `prepareBrowserLaunch` requires Service Worker, Cache Storage, `DecompressionStream` and WebGL on every production launch and otherwise shows the shared unsupported error with no Retry. WebGL is probed last, on a throwaway canvas whose context is released, and only when the other three are present. `DecompressionStream` decodes every group transport, and every browser in Vite's default build target provides it.

### Group transport

A group's pointer entry keeps `byteSize` and `sha256` of the decoded archive, which names the group, keys its cache entry and drives reuse, and adds `encoding: "gzip"` and `encodedByteSize`. The producer emits one deterministic gzip member (level 9, zero timestamp, unknown OS byte) at `/.game-kit/group-<sha256>.bin`. The page requests it from the same origin with `no-store` and redirects refused, reads exactly `encodedByteSize` bytes, decodes them with `DecompressionStream("gzip")` into exactly `byteSize` bytes, verifies the SHA-256 and only then stores the decoded archive, so the router, reuse and the group marker never see the transport. Progress counts transport bytes. The marker omits the transport, so a build staged from either transport matches its pointer.

Serve the emitted gzip transport as `application/octet-stream` with identity HTTP encoding. The transport is application data, so serving it as emitted needs no `Content-Encoding: gzip` header. If the server applies additional HTTP coding, its header describes that outer coding, and Fetch removes it before the page checks the transport length.
