# Build

Build-time modules configure a game's Vite and Vitest, emit reduced Phaser bundles, hash icons
and content, record build identity and render security headers. They may import runtime modules
but never test helpers.

See [API namespaces and migration](../guides/using-game-kit.md#api-namespaces-and-migration).

## Bounded asynchronous work

Import `mapBounded` from `@andornaut/game-kit/build/mapBounded`. Call
`mapBounded(limit, mapper, items)` with a finite positive integer limit.
At most that many mapper calls are pending, and results follow input order.
An empty input returns an empty array. The first mapper failure rejects the
result and stops that worker. Other workers can still take new items, so the
rejection does not mean all mapper work has finished. Callers supply their own
limit, including any file-read cap.

## Work items

| ID      | Title                                        | Link                             |
| ------- | -------------------------------------------- | -------------------------------- |
| gk-0015 | Emit a self-contained classic service worker | [gk-0015.md](../work/gk-0015.md) |
| gk-0027 | Cap GameKit containers at 4 GiB              | [gk-0027.md](../work/gk-0027.md) |
