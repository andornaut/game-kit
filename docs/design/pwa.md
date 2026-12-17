# PWA

The kit supplies the app window, install, back and exit handling, offline play, the service
worker with its precache manifest, update offers and never-throwing save storage. The launch
registers the router, and pages that do not run it call `registerRouter`. Games own their
policies and copy.

Under `src/web/pwa/dom/`, `launch/` handles install prompts, page startup and updates.
`routing/` holds the service worker and its capability protocol. Both use the stores in
`storage/` and verified transfer helpers in `transfer/`. Pure `launchRules` and
`routerRules` hold progress, timing, deployment, request and pin decisions.
`launch/launchGroups.ts` handles grouped first install, staging and active-build audio recovery
using the page, stores and launch state supplied by its context.

The first install downloads and verifies the complete build from the page under one loading
screen. Updates stage in the background and switch silently at launch or through the game's
Update now. A navigation outside the selected build goes to the network without a new pin.
For a codec change, online startup can repair audio groups for the exact active build when the
controlling worker supports repair. Play continues if the new sounds are unavailable.

One persistent-storage rule protects saves and the downloaded build from eviction: the game asks
once at boot, installed or in a browser tab, unless the storage is persisted already. Firefox
asks the player at that moment; Chromium and Safari decide without asking. The build installer
only checks the storage estimate.

See the [install and update design](install-and-update.md#design).

See [PWA integration](../reference/pwa-integration.md) for build output, startup and update configuration.

## Work items

See the [PWA work index](../work/index/pwa.md).
