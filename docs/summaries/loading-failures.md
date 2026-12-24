---
title: Loading failures
read-when: You change required loading, Retry, the loading failure card or the unsupported-browser error
updated: 2026-12-24
---

## Current state

`prepareBrowserLaunch` checks the browser before the installer or game starts. The launch and the
game's required files report failures to one shared card with Retry, which works without the game's
fonts, art or stylesheets. Retry resumes the failed work and continues once it succeeds. See
[Required loading failures](../reference/loading.md#required-loading-failures) and
[Production startup](../reference/pwa-integration.md#production-startup).

## Decisions

- A missing browser capability shows the shared error with no Retry, since trying again cannot help.
  Recoverable failures keep Retry (gk-0049, [launch](../../src/web/pwa/dom/launch/launch.ts)).
- Every production launch goes through `prepareBrowserLaunch`, the only browser entry (gk-0057).
- `DecompressionStream` is required because it decodes every group. It rejects no browser in Vite's
  default target (gk-0053,
  [failure and recovery](../design/install-and-update.md#failure-and-recovery)).
- The card must stay readable and usable without styles, art or fonts. Configured presentation is
  optional and is validated before any DOM change (gk-0017, gk-0026, gk-0063).
- Retry runs one attempt at a time. A configured Retry shows a visible press, also in forced colours
  (gk-0037).
- A provider whose `status()` throws must reject the `retry()` attempt and clear it, not escape
  synchronously, or later retries would wait forever (gk-0022).
- A failed standalone XML load is retried in its original queue context, if it was queued after
  the loader watch started (gk-0013, [loader watch](../../src/load/phaser/watchLoader.ts)).
- Retry may size itself to its label plus the caller's padding (gk-0034).
