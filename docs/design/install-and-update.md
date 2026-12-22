# Install and update design

The page downloads, verifies and stages every build, and the service worker only routes each
window to its pinned or active build. Paths are relative to `src/web/pwa/` unless shown
otherwise. [gk-0006](../work/gk-0006.md), [gk-0007](../work/gk-0007.md),
[gk-0008](../work/gk-0008.md) and [gk-0009](../work/gk-0009.md) record the baseline evidence,
rollout and decisions.

## Design

### Components

- `build/precachePlugin` records hash and size for every URL. It emits `/.game-kit/manifest-<version>.json`, a pointer at `/.game-kit/build.json` with `schema`, `version`, `buildId` and `manifest`, and optional packs. `build/securityHeaders`' `TRANSPORT_FILE_RULES` serve the pointer with `Cache-Control: no-store` and every digest-named transport file as immutable. The worker reads installed build metadata from storage.
- For a grouped first install with the shared security headers plugin, the Play group carries a digest-named policy member holding the generated CSP and Cache-Control for the archived document. The router verifies the member and document digests once per retained archive and applies those headers to that document's navigation. A cache without a policy member keeps offline navigation after its HTML groups verify against the stored pointer. See [Grouped updates](../reference/pwa-integration.md#grouped-updates) for the plugin order and header rules this needs.
- `dom/storage/buildStore` owns the cache layout, records and reclamation.
- `dom/transfer/buildInstaller` fetches, verifies, stores and resumes builds file by file.
- `dom/launch/launchGroups` installs and stages grouped builds, with `dom/transfer/buildArchiveDownload` and `dom/storage/buildGroupStore`.
- `dom/launch/launch` runs the loader, update discovery and in-session Update now.
- `dom/routing/serviceWorker` serves the client's pinned build or the build named by `active`. It uses `skipWaiting` and `clients.claim`. The page owns install and staging downloads. `no-store` requests bypass the router. Files under `hashedAssetPrefix` use the default cache mode, so the HTTP cache or the router may answer those requests. The router prunes closed clients' pins on activation and on navigation at most once a minute, sparing pins written within that minute.

### Driver

The page drives every download, with no SW event held open. A pointer with `groupedFirstInstall` installs from its groups, and a pointer with `groups` stages updates from them: one group at a time, one attempt per group, 30 s inactivity timeout, with update transfers starting only while the page is visible. Other builds use the per-file installer under the visible loading screen: 6 lanes, default priority, 3 attempts, 30 s inactivity timeout. Their updates use the same installer in background mode: 2 lanes, `low`, paused while hidden.

### Sound formats

The page passes `createLaunch`'s `soundFormat`, chosen by the game (for example with `canPlayType`). The manifest lists every alternative; an alternative's format is its URL extension. The page reduces the pinned manifest to the alternatives in that format, none of a sound without one, plus every non-sound file (`buildRecords`' `installedManifest`), and saves the reduced manifest with the format recorded. The installer, progress, the store's completeness check, launch and the router's staged promotion all read that saved manifest, so they agree per build. A saved manifest for another format is replaced from the network manifest. A left-out alternative requested later goes to the network. `undefined` installs every alternative.

### Sound-format groups

With `updateGroup`, the producer puts each format's sound alternatives in their own group under the returned name and tags it with `soundFormat` in the pointer. Grouped first installs and updates reduce the pointer to the groups without a format plus those in the page's format (`buildRecords`' `installedPointer`). Progress, the sealed group marker, completeness, staged promotion and the router read that reduced pointer. A marker sealed for another format, the same build with the same groups without a format, does not conflict: install or staging stores the new format's groups beside it, reusing shared groups by digest, and sealing replaces the marker in one write under the build-state lock. The other format's groups stay until the build is reclaimed, so a router snapshot that still reads them keeps working. Activation and staging still require the device format's marker. Before activation or publishing `staged`, launch checks that every stored member is a manifest file of its size and that every file selected by the internal `installedManifest(soundFormat, manifest)` is stored. Untagged groups from earlier builds may also hold left-out alternatives and still pass. A grouped sound request missing from a router snapshot can use a recovered sound group for the same version. Otherwise an unlisted alternative goes to the network. An origin can serve archive-only members to pages without an installed build through `createGroupArchiveMemberReader`, which verifies the whole group archive against the pointer before serving a member.

### Active-build audio recovery

If the device's sound format changes, online startup can recover audio for the still-deployed active build when the controlling worker supports repair. The page reuses shared groups, verifies the selected members and rechecks the active and staged records before sealing. This keeps the selected build and its client pins. The repair runs with update discovery after `run()` resolves `play`, so play never waits for it. Offline startup and failed repair leave the unavailable sounds missing.

### Layout

`<prefix>build-<version>` per build; `<prefix>records` holds `active`, `staged` and client pins. Entries are written only after size and SHA-256 pass, with header `x-game-kit-sha256`; `Cache.put` is atomic, so presence plus header proves verification.

### Resume

The installer reuses files present with matching digest headers and repairs missing or mismatched entries without re-hashing the reused bodies.

### Pinned manifest

Each install reads `build.json` once and pins that manifest. If a file's bytes stop matching it, or the file is gone (404 or 410), because the game redeployed mid-install, the installer re-reads `build.json` and restarts on the new manifest, reusing every verified entry by hash, so only changed files are fetched again. The document that started the install came from the old build, so once the new build is active it reloads once into it rather than play (at most once per build, carried in `sessionStorage`). The page takes its document's build to be the first `build.json` it read. Game deploys are unchanged.

### Progress

One determinate value in [0, 1]. Manifest byte totals cover
download and boot files. The installer reports received bytes, and the Phaser
loader reports the bytes of settled boot files. The active-record write
contributes 1%. The write can finish before boot, and progress reaches 100%
once both are complete. After the first install reloads, `run()` restores and
reports the carried value.

### Verification

A streamed download is checked against its manifest size as each chunk arrives, and its SHA-256 once the whole body is received. Completion checks that every manifest file is present with its matching digest header. Each installer runs `storage.estimate()` before it downloads, failing early on quota: the per-file installer against the missing files' bytes, grouped installs and updates against the missing groups' decoded bytes. An absent or failed estimate skips the check. No installer asks for persistent storage; the game asks once at boot, installed or in a browser tab (`runtime/web/pwa/storagePersistence`).

### Activation and switch

First install writes `active=<version>` and boots from cache in a claimed, controlled session. An update writes `active=<staged>` and reloads (Update now) or is promoted at launch (below). A navigation uses its resulting client's pin when present. Otherwise the router tries staged promotion and reads `active`. A navigation whose URL is absent from the selected build goes to the network without a new pin. Participating pages and the router serialize changes to the active and staged records where Web Locks is available. Other windows keep their pins. The launching page deletes builds neither active, staged nor pinned by a live client.

### Updates

The page checks `build.json` at launch and wakes discovery on visibility return, window focus and reconnect. Games call `createLaunch(...).requestUpdateCheck()` on genuine start-of-play and return-to-Start/Home transitions. The ordinary wake scheduler shares one 60-second cooldown and defers one eligible check for the remaining time while visible and online. Discovery is event-driven. A newer build stages into `build-<new>`, copying unchanged entries by digest header and fetching the rest before writing `staged`.

- Cold launch automatically activates a complete, verified staged build before game code or save initialization. On a routed document navigation with no resulting-client pin, the router checks completeness and rechecks the records before promoting and serving the build. A document reload handled by the router follows the same rule. Existing pinned windows keep their builds. If the page starts with a complete distinct staged build, `run()` can reload once into the router before gameplay.
- During a session, `onUpdateReady({version, updateNow, dismiss})` fires once per staged version per document, on any screen. The game draws the Update now prompt and pauses play. `updateNow(save)` awaits the game's save, then checks that the offered build is still staged for the same active build. It reloads without downloading after activation or if the offered build is already active. A superseded offer rejects with `ObsoleteUpdateOfferError` from `runtime/web/pwa/buildContract`, leaving both records alone. The error's `version` names the offer that began the shared switch. Clear the prompt only if that version matches the accepted offer and the same offer is still displayed. An obsolete rejection from an earlier switch leaves a displayed successor actionable. Genuine save and switch failures keep the caller's error handling. The next ordinary check can report a successor that has not been offered to the game yet. On `dismiss()`, the game closes the prompt and restores the previous view, focus and pause state. The active build keeps serving, and the staged build remains available for cold launch.
- Start/Home and foreground returns in the same document only wake discovery. Newer-save recovery through `requireNewer()` is a separate automatic activation path. The game keeps gameplay, incompatible save loading and all save writes blocked until the new document proves compatibility.

### Failure and recovery

An absent record has no cache entry. Navigation goes to the network when there is no active build. See the [router contract](../reference/integration-contracts.md#router) for cache misses. First-install state (`onProgress`, `onFailure`) and background updates (`onUpdateState`) are separate channels. A failed background update retries silently while visible after 60 seconds, then doubles the delay up to 15 minutes. Hiding the page or disposing the launch cancels the timer. Loading failed covers foreground install failures and failed startup storage reads. Retry rereads startup state before deciding whether to resume an install. A failed read does not establish that the active record is absent. For an unsupported or quota-limited per-file first install, `run()` calls `onNetworkPlay({ reason })` and resolves `play` for the game's network fallback. A grouped first install never takes that fallback: a failed registration is a `verification` failure, and full storage, found by the estimate or by a `QuotaExceededError` from a group write, is a `quota` failure with Retry. When registration fails and the pointer cannot be read, the build's kind is unknown and the failure is `network`. Without an active record, each later launch tries the install again and reuses verified entries. Before any of this, `prepareBrowserLaunch` requires Service Worker, Cache Storage, `DecompressionStream` and WebGL on every production launch and otherwise shows the shared unsupported error with no Retry. WebGL is probed last, on a throwaway canvas whose context is released, and only when the other three are present. `DecompressionStream` is checked for every build, not only grouped ones, because the pointer is read later and every browser in Vite's default build target provides it.

### Request packs

Set `precachePlugin`'s `packs: { maxBytes }` to a positive safe integer decoded byte limit. Omit the option to keep individual transfers. Each optional schema-1 manifest entry `packs: [{ url, members, encoding: "gzip", encodedByteSize }]` names a content-addressed `/.game-kit/pack-<digest>.bin` and its ordered member URLs. The producer emits deterministic gzip over the concatenated file bodies and omits packs whose envelopes are no smaller than their decoded bytes. The manifest's file sizes give the slice boundaries. Each member must pass size and SHA-256 checks before entering the cache at its original URL. Sound alternatives are grouped by format. The router continues to serve only manifest files.

After cache reuse, the installer uses a pack when at least two members remain and they account for at least half of both the pack's members and decoded bytes. Progress counts the downloaded envelope bytes. Missing decoder support or an unavailable or invalid pack falls back to the remaining individual files. Verified entries survive cancellation and retry. Manifests without pack metadata still install from individual URLs.

### HTTP representation

Serve the emitted gzip envelope as `application/octet-stream` with identity HTTP encoding. The envelope is application data, so serving it as emitted needs no `Content-Encoding: gzip` header. If the server applies additional HTTP coding, its header describes that outer coding. Fetch removes the HTTP coding, then the installer checks the exact envelope length and uses `DecompressionStream("gzip")` with the manifest's decoded byte bound. The installer requests packs from the same origin with redirects refused and bypasses the service worker cache.

### Group transport

A static group's pointer entry keeps `byteSize` and `sha256` of the decoded archive, which names the group, keys its cache entry and drives reuse, and adds `encoding: "gzip"` and `encodedByteSize`. The producer emits one deterministic gzip member (level 9, zero timestamp, unknown OS byte) at `/.game-kit/group-<sha256>.bin`. The page reads exactly `encodedByteSize` bytes, decodes them with `DecompressionStream("gzip")` into exactly `byteSize` bytes, verifies the SHA-256 and only then stores the decoded archive, so the router, reuse and the group marker are unchanged. Progress counts transport bytes. The marker omits the transport, so a build staged from either transport matches its pointer. Serve the files like packs.

### Transfer qualification

Treat 1 to 2 MB as a trial range. Before choosing a default, compare requests and encoded response-body bytes for identical members on the delivery route, including its actual compression of individual files. Record observed `Content-Type`, `Content-Encoding`, `Content-Length` when present, and `Vary`. File shape alone gives no evidence that CDN compression is active.
