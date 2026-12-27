---
title: Back and Exit
read-when: You change the browser Back guard, Exit availability or confirmed departure
---

## Current state

Where the browser allows it, one page-level owner, `createPageBackNavigation`, keeps platform Back in the game through a close
watcher, a guard history entry or both. The game decides what a Back means unless an interceptor, such
as the update card, takes it. After the player confirms
Exit, `leave()` releases the guard and attempts one departure. See
[Platform Back and confirmed exit](../reference/pwa-integration.md#platform-back-and-confirmed-exit).

## Decisions

- On a start screen, offer Exit only in an installed app window that a script can close, decided by `canExitApp`
  (gk-0005).
- Each game orders its own Pause and Menu actions; the Kit has no helper for it (gk-0005).
- The guard stays active on Start and while the Exit confirmation is open, and after Cancel (gk-0093).
- A confirmed Exit unwinds only the guard's own current history entry, then leaves once. Never remove
  or skip entries that belong to other pages (gk-0093).
- When the browser cannot prove that the current entry is the last in history, do not add the guard
  entry, because adding it would delete the player's forward history. The guard's own earlier entry may be
  ahead (gk-0096, [guard](../../src/web/pwa/dom/backNavigation.ts)).
- When the history holds entries that the page cannot list, a first-install reload carries evidence of its
  position in session storage, so Back can stay guarded after it. Without that evidence the guard entry is
  not added in that case (gk-0096).
- Desktop Firefox reports its toolbar Back without marking it as the user's. The guard accepts that only
  between its own marker and base entries (gk-0096,
  [WORKAROUND](../../src/web/pwa/dom/backNavigation.ts)).

## Limits

- Confirmation and departure were checked in desktop Firefox and Chromium, not on a physical Android
  device (gk-0096).
- Firefox for Android's installed app ignores `window.close()`, so it offers no Exit
  ([app window](../../src/web/pwa/appWindow.ts)).
