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

## Transport headers

`TRANSPORT_FILE_RULES` in `build/securityHeaders` are plain `{ comment, headers, path }` file
rules for every URL `precachePlugin` writes under `/.game-kit/`. Each path is the
`buildContract` URL function's result with `*` for its digest or version, so a contract change
moves the rule with it. Only a content-addressed name is immutable. The pointer is the one
mutable transport file and is `no-store`. The manifest's version derives from the build's
content hashes. Packs, gzip groups and archive parts are named by SHA-256 digests. The page
decodes and verifies those `.bin` files itself, so they are typed
`application/octet-stream` and carry `no-transform`. The rules use one literal prefix per file
kind and a `.json` or `.bin` suffix, so no two of them, and none of them with a game's
`/assets/*`, `/play/*` or `/*.fnt`, match the same path. Cloudflare applies every matching
rule and joins repeated header names, so this keeps one `Cache-Control` per path. The router
script and the `/.game-kit/records/` Cache Storage keys have no rule.

## Web app manifest value

`webManifestPlugin` replaces one quoted JSON string token in the web app manifest with a
caller value encoded by `JSON.stringify`, so the result stays valid JSON for any text. The
replacement is literal, so `$` sequences in the value are written as they are. It requires
exactly one occurrence: a missing token would ship the placeholder, and a repeated one would
leave the meaning of the others unclear. The build hook runs at `enforce: "post"` with the
default hook order. `hashedIconsPlugin` emits the manifest earlier in the same hook, so the
game lists this plugin after it, and `precachePlugin` reads the manifest later in its `post`
ordered hook.

## Work items

| ID      | Title                                        | Link                             |
| ------- | -------------------------------------------- | -------------------------------- |
| gk-0015 | Emit a self-contained classic service worker | [gk-0015.md](../work/gk-0015.md) |
| gk-0027 | Cap GameKit containers at 4 GiB              | [gk-0027.md](../work/gk-0027.md) |
