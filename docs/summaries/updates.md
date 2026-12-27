---
title: Updates
read-when: You change update discovery, staging, the Update now offer, activation or update progress
---

## Current state

The page reads the deployed pointer at launch and on wakes, stages a newer build in the background and
offers it once per document through `onUpdateReady`. The game mounts the
[update card](../reference/pwa-integration.md#update-offer-card) or draws its own prompt. `updateNow(save)` saves, activates
and reloads. A dismissed build is activated at the next launch or reload. Open windows keep their pinned
build. See [Updates](../design/install-and-update.md#updates) and
[Launch](../reference/integration-contracts.md#launch).

## Decisions

### Discovery

- Discovery is driven by events: startup, visibility return, window focus, reconnect, the game's
  `requestUpdateCheck()` and a required update. Timers only retry a failed update and run the one
  deferred check. The user
  declined timed checks during continuous play (gk-0028,
  [launch](../reference/integration-contracts.md#launch)).
- Window focus is a wake of its own, because an installed Chrome window can regain focus without a
  visibility change (gk-0039).
- Ordinary wakes share one scheduler with a 60-second cooldown and at most one deferred check. Games own
  the scene transition and add no timer, fake visibility or reload (gk-0028, gk-0030).
- An installed launch never waits for the update check. The early pointer read is bounded, and Start
  does not depend on it (gk-0084, gk-0090).
- After a manifest 404, read the same URL again with `reload`. A browser can replay a cached 404 after
  the manifest is published (gk-0082).

### Offer and activation

- Check the offer again after the game's save and immediately before changing the shared records, so an
  old offer cannot replace a newer staged build (gk-0032).
- A superseded offer rejects with `ObsoleteUpdateOfferError`, which names the version that
  began the switch. The game closes its prompt only if that version matches. Failed saves and switches stay ordinary errors (gk-0036, [Updates](../design/install-and-update.md#updates)).
- Publish the staged record only once the whole build is available to the controlling router
  (gk-0044).
- A background update failure never shows Loading failed. It retries with its own backoff
  (gk-0008, [launch rules](../../src/web/pwa/launchRules.ts)).
- `onUpdateProgress` reports preparation before any bytes are measured, and carries an explicit update
  through its reload and first boot when session storage works (gk-0084). First-install progress is a
  separate channel (gk-0008).

## Limits

- An update's group transfer starts only while the page is visible, so staging can stall in the background
  ([launch](../../src/web/pwa/dom/launch/launch.ts)).
- A game left visible and focused without a wake does not find a new build until the next one
  (gk-0028).
- Which cache replayed the manifest 404 seen in production is unknown (gk-0082).
- The window-focus wake has no recorded check in a deployed installed app (gk-0039).
