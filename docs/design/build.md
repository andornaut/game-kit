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

## Dependency closure

`build/precacheList`'s `bundleDependencies(bundle, entryFileNames)` returns every bundle file
the entries load through static imports, dynamic imports, imported CSS and imported assets,
entries included, sorted. `staticBundleDependencies(bundle, entryFileNames)` returns the same
closure without following dynamic imports, so a file reached only through a lazy import is
left out. Both accept a Rollup or Vite output bundle as it is, read it without changing it and
skip names the bundle does not hold. The caller chooses the roots, for example entry chunks,
built HTML pages and the URLs those pages or stylesheets link. `precachePlugin`'s
`groupedFirstInstall` uses the static closure of every entry and page to find the files a
first install must serve directly.

## Work items

| ID      | Title                                        | Link                             |
| ------- | -------------------------------------------- | -------------------------------- |
| gk-0015 | Emit a self-contained classic service worker | [gk-0015.md](../work/gk-0015.md) |
| gk-0027 | Cap GameKit containers at 4 GiB              | [gk-0027.md](../work/gk-0027.md) |
