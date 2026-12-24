---
title: Install and offline play
read-when: You change the first install, the service worker router, build storage or sound-format selection
updated: 2026-12-24
---

## Current state

The page downloads and verifies the complete build under one loading screen, records it as active and
reloads into the service worker. The worker is a router: it serves each window from the build that
window is pinned to, else from the active build. It also activates a complete staged build on a
navigation without a pin. Install and updates use the same group archives. An
interrupted install resumes from the groups it stored. The
[install and update design](../design/install-and-update.md) holds the details, and
[PWA integration](../reference/pwa-integration.md) the options.

## Decisions

### Download and storage

- The page drives every install and staging download, not a service worker event. Chromium stops an install event
  after five minutes, which a slow mobile connection exceeds (gk-0008).
- Write the active record only after the build is verified, so a failed or killed activation leaves
  the earlier selection usable (gk-0007).
- A redeploy during an install restarts on the new pointer and reuses verified groups by digest, so
  the games' deploys need no change. After two restarts it shows Retry (gk-0008,
  [launch](../../src/web/pwa/dom/launch/launch.ts)).
- A failed read of stored build state at startup is not a missing record. It goes to Retry, which reads storage
  again, and never starts a fresh install or discards saved data (gk-0032).
- Launch, not the router, reclaims builds that are neither active, staged nor pinned
  ([activation](../design/install-and-update.md#activation-and-switch)).
- Stored pointers, manifests and records must stay readable across Kit versions, since the page and router
  can differ in age. Run-time parsers check only the fields they use and ignore others; strict checks
  belong in the build (gk-0008, [build records](../../src/web/pwa/buildRecords.ts)).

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
- After a format change, launch stores the new format's groups beside the old ones and reseals under
  the build-state lock, because an open window may still read the old groups (gk-0067,
  [sound-format groups](../design/install-and-update.md#sound-format-groups)).
- On an installed build, missing sounds do not delay or block play. The regular update check repairs them for the active build
  when that build is still deployed. If that fails, the game runs without them (gk-0076, gk-0090).

## Limits

- Cloudflare adds `priority` and `server-timing` headers over HTTP/3 only, so tests over HTTP/1.1 or
  HTTP/2 miss a failure they cause, as they once did for first installs (gk-0006). The
  [browser fixture](../../tests/e2e/server.ts) adds both headers itself.
- The browser may evict the build when it does not grant persistent storage
  (gk-0008,
  [storage request](../reference/pwa-integration.md#production-startup)).
- The planned install checks on physical Android devices have no recorded result (gk-0008).
