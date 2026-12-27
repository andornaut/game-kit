---
title: Install and offline play
read-when: You change the first install, the service worker router, build storage or sound-format selection
---

## Current state

The page downloads and verifies the complete build under one loading screen, records it as active and
reloads into the service worker. The worker is a router: it serves each window from the build that
window is pinned to, else from the active build. It also activates a complete staged build on a
navigation without a pin. An
interrupted install resumes from the groups it stored. The
[install and update design](../design/install-and-update.md) holds the details, and
[PWA integration](../reference/pwa-integration.md) the options.

## Decisions

### Download and storage

- The page drives every install and staging download, not a service worker event. Chromium stops an install event
  after five minutes, which a slow mobile connection exceeds (gk-0008).
- Write the active record only after the build is verified, so a failed or killed activation leaves
  the earlier selection usable (gk-0007).
- A redeploy found during an install's downloads or before sealing restarts it on the new pointer and reuses verified groups by digest, so
  the games' deploys need no change. It restarts twice at most, then shows Retry (gk-0008,
  [launch](../../src/web/pwa/dom/launch/launch.ts)).
- A failed read of stored build state at startup is not a missing record. It goes to Retry, which reads storage
  again, and never starts a fresh install or discards saved data (gk-0032).
- Launch, not the router, reclaims builds that are neither active, staged nor pinned
  ([activation](../design/install-and-update.md#activation-and-switch)).
- Dropping a deployed build format can strand the devices that still run an old page, because no
  migration reaches an installed page. The user accepted that for the formats retired in 0.182.0
  (gk-0145,
  [effects](../reference/migrations.md#retired-build-formats-and-old-page-update-support-removed-in-01820)).
- Current pointers, manifests and records must stay readable across Kit versions, since the page and router
  can differ in age. Their run-time parsers check only the fields they use and ignore others; strict checks
  belong in the build (gk-0008, [build records](../../src/web/pwa/buildRecords.ts)).
- Installed devices hold each decoded group under `/.game-kit/archive-<sha256>-0.bin`, a path that the build
  no longer emits. Keep that key (gk-0145, [group store](../../src/web/pwa/dom/storage/buildGroupStore.ts)).
- The game asks for persistent storage once at boot, installed or in a browser tab, unless the storage is kept
  already. No installer asks.
  One request then covers saves and the build, and Firefox shows its prompt at boot instead of during a
  download (gk-0140, [storage request](../reference/pwa-integration.md#production-startup)).

### Router

- Do not hash every stored file again when switching builds. Hashing thousands of files missed the switch
  deadline on slow devices, so per-file entries count as verified by their presence and digest
  header (gk-0007, gk-0008).
- A listed file missing from a per-file build's cache is served from the network only when it is
  complete, not redirected, and matches the size and SHA-256 of the client's pinned build. It stays
  usable when the cache write fails (gk-0043).
- Build the worker as one self-contained classic script, also when the page shares modules with it
  (gk-0015).
- A forced reload bypasses the router. An active grouped build then reloads once by itself, if the tab
  can record the attempt, and otherwise shows Retry, so recovery cannot loop (gk-0095).

### Sound formats

- A device installs only the sound alternatives in the game's chosen `soundFormat`, or all of them
  without one. Completeness is judged against that reduced set (gk-0050,
  [sound formats](../design/install-and-update.md#sound-formats)).
- When a format change needs new groups and the build is still deployed, launch stores them beside the old ones and reseals under
  the build-state lock, because an open window may still read the old groups (gk-0067,
  [sound-format groups](../design/install-and-update.md#sound-format-groups)).
- Sounds missing after a format change do not delay or block play. The regular update check repairs them for the active build
  when that build is still deployed. If that fails, the game runs without them (gk-0076, gk-0090).

## Limits

- Cloudflare adds `priority` and `server-timing` headers over HTTP/3 only, so tests over HTTP/1.1 or
  HTTP/2 miss a failure they cause, as they once did for first installs (gk-0006). The
  [browser fixture](../../tests/e2e/server.ts) adds both headers itself.
- The browser may evict the build and saves when it does not grant persistent storage (gk-0140,
  [storage request](../../src/web/pwa/storagePersistence.ts)).
- The planned install checks on physical Android devices have no recorded result (gk-0008).
