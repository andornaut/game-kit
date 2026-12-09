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

`limitConcurrency(limit, fn)` from the same module returns `fn` with at most
`limit` calls in flight across every caller of the returned function, for work
that callers fan out independently, such as one file reader shared by several
build steps. A call made at the limit waits, in call order, for an earlier call
to settle. Each call settles with its own `fn` result, and a rejection frees its
slot for the next waiting call. A limit that is not a positive integer throws a
`RangeError`.

## Repository source state

`build/gitHead`'s `gitHead(dir)` is the full hash of HEAD in `dir`'s repository,
trimmed. `gitSourceState(dir)` returns `{ head, dirty }`: `head` as `gitHead`
returns it, and `dirty` true when tracked files differ from HEAD, when nonignored
untracked files exist, or when `git status` cannot be read. Both throw when git
is missing or `dir` is not in a repository. `gitBuildMetadata(dir, env)` builds
the `BuildMetadata` that `gameViteConfig` captures and `precachePlugin` checks its
`buildId` against, through `build/buildVersion`'s `buildMetadata`.

`BuildMetadata`'s `commit` is the first 8 characters of `WORKERS_CI_COMMIT_SHA`
(`CI_COMMIT_VARIABLE`) when it is a full hash, else of the source's head, else
`dev`. Its `buildId` is the source's full head when the source is clean and, with
`WORKERS_CI_COMMIT_SHA` set, equal to it; otherwise it is `undefined`.

Git's state is the source whenever `gitSourceState` can read it. Only when it
throws, as in a container that masks `.git`, does the build environment's
attestation stand in:

- `GAME_KIT_SOURCE_REVISION` (`SOURCE_REVISION_VARIABLE`): the full 40-character
  commit hash the build tree was snapshotted from.
- `GAME_KIT_SOURCE_CLEAN` (`SOURCE_CLEAN_VARIABLE`): `true` when that snapshot
  matched the commit with no tracked changes and no nonignored untracked files,
  `false` otherwise.

The pair is the source `{ head, dirty }` with `dirty` the inverse of the clean
flag. A revision that is not a full hash, or a clean flag other than exactly
`true` or `false`, discards the whole attestation, so the build has no `buildId`.
Set both only where the snapshot was proven; the Kit cannot verify them.

## Dependency closure

`build/precacheList`'s `bundleDependencies(bundle, entryFileNames)` returns every bundle file
the entries load through static imports, dynamic imports, imported CSS, imported assets and the
root-relative `url()` values of each stylesheet (`.css` asset) it reaches, without query or
fragment, entries included, sorted. `staticBundleDependencies(bundle, entryFileNames)` returns
the same closure without following dynamic imports, so a file reached only through a lazy import
is left out, and so are the `url()` files of a stylesheet only a lazy import reaches. Both accept
a Rollup or Vite output bundle as it is, read it without changing it and skip names the bundle
does not hold. The caller chooses the roots, for example entry chunks, built HTML pages and the
URLs those pages link.

`build/precachePlugin`'s `bundleRoots(bundle)` returns those roots: every entry chunk, every
HTML page, and each bundle file a built page names by a root-relative `src`, `href` or `url()`
value, without its query or fragment, sorted. A stylesheet is no root of its own: its `url()`
files are direct when a page links it or a statically reached chunk imports it (Vite's
`viteMetadata.importedCss`). `deferredBundleFiles(bundle, roots)` from `build/precacheList`
returns the files the roots reach only through a dynamic import: `bundleDependencies` less
`staticBundleDependencies`. With `bundleRoots`' roots these are the deferred bundle files, which
a site loads only once a script imports them lazily, such as a game a page imports after its
install. A stylesheet a lazy chunk imports is deferred together with its `url()` files, unless a
static path also reaches them. A file the roots never reach, such as an asset another plugin
emits without a link, is not deferred.

`precachePlugin`'s `groupedFirstInstall` uses the static closure of `bundleRoots`, the game
page's links, the manifest icons and the service worker, `url()` files of the stylesheets in it
included, to find the files a first install must serve directly, and fails the build for an
archive-only file among them. Its
`deferDynamicImports: true` makes every listed deferred bundle file from the same roots
archive-only, beside the game's own `archiveOnly(url)` predicate. Art a game loads at runtime
rather than imports is never deferred, since no import reaches it: the game selects such files
with `archiveOnly`, and calls `bundleRoots` and `staticBundleDependencies` itself when it must
leave out the art a page or statically reached stylesheet links. Every dynamic import counts as deferred, so a
game whose page needs a lazily imported module before the install does not set
`deferDynamicImports`.

## Public files

A game's art and other runtime files live in `public/`, which Vite copies whole by default.
Two build paths ship only what the game uses:

- `precachePlugin`'s `publicFiles(directory)` names the public files the page loads at runtime
  rather than links. It runs in `buildEnd`, after other plugins' `buildStart`, so it can use what
  they chose, and gets `directory.read(url)` and `directory.files(dir)`, which lists every file
  under a directory for a game that ships all of it. The plugin reads the named files with
  bounded concurrency, writes each into the output at its own URL and precaches it beside
  `hashedFiles`' URLs. Emitting in `buildEnd` puts the files in the bundle before any
  `generateBundle` hook, since Rolldown's bundle object does not show a file emitted earlier in
  the same `generateBundle` call. A URL that is not root-relative or holds a `..` segment fails
  the build.
- `publicFilesPlugin({ always, scan })` writes the public files the output names, then those
  the shipped public texts name in turn, and the `always` files that nothing names, such as
  `/favicon.ico`. `scan.files` selects the texts it reads and `scan.urls` reads their URLs.
  The default reads pages, stylesheets and scripts with `quotedRootRelativeUrls`, every
  root-relative URL opening a quoted string or `url()`. A narrower scan uses `rootRelativeUrls`,
  which reads `src` and `href` values in double or single quotes and CSS `url()` values. Each
  named URL is read without its query or fragment, so `/art/logo.png?v=2` ships
  `/art/logo.png`. A missing `always` file fails the build, and so does a URL with a file
  extension that a scanned page or stylesheet (`.html` or `.css`) names when neither the output
  nor the public directory holds it, since the deployed page would request it. The error names
  the page or stylesheet. Other missing URLs are skipped: extensionless ones such as the route
  `/play/`, and those only a script names, where a quoted string can be a route, a template
  prefix or a file a later plugin writes. It turns off `build.copyPublicDir` and fails if
  another plugin turns it on.

## Transport headers

`TRANSPORT_FILE_RULES` in `build/securityHeaders` are plain `{ comment, headers, path }` file
rules for every URL `precachePlugin` writes under `/.game-kit/`. Each path is the
`buildContract` URL function's result with `*` for its digest or version, so a contract change
moves the rule with it. Only a content-addressed name is immutable. The pointer is the one
mutable transport file and is `no-store`. The manifest's version derives from the build's
content hashes. Packs, gzip groups and archive parts are named by SHA-256 digests. The page
decodes and verifies those `.bin` files itself, so they are typed
`application/octet-stream` and carry `no-transform`. The rules use one literal prefix per file
kind and a `.json` or `.bin` suffix, so no two of them, and none of them with
`HASHED_ASSET_RULE` (`/assets/*`), `PLAY_FILE_RULE` (`/play/*`) or `BITMAP_FONT_RULE`
(`/*.fnt`), match the same path. Cloudflare applies every matching
rule and joins repeated header names, so this keeps one `Cache-Control` per path. The router
script and the `/.game-kit/records/` Cache Storage keys have no rule.

## Game security preset

`build/securityHeaders` exports the policy every game shares, so a game's own policy module
holds only what differs:

- `GAME_BASE_DIRECTIVES`: `'self'` for every fetch directive, `data:` and `blob:` images and
  `blob:` media for Phaser, and `'none'` for objects and framing.
- `COMMON_HEADERS_RULE` on `/*`: `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin` and a Permissions-Policy that allows
  fullscreen and screen wake lock for the origin and denies camera, microphone, geolocation,
  payment and USB. It sets no `Cache-Control`, so `/sw.js` keeps the platform's revalidation.
- `HASHED_ASSET_PATH` (`/assets/*`) and `HASHED_ASSET_RULE`, a year's immutable caching.
- `PLAY_FILE_RULE` on `/play/*`: `max-age=0, must-revalidate, no-transform`, so the edge never
  injects its analytics script into the game.
- `BITMAP_FONT_RULE` on `/*.fnt`, opt in: `Content-Type: text/xml; charset=utf-8`, since
  Cloudflare serves an unknown extension untyped and uncompressed.
- `GAME_FILE_RULES`: the common, play and hashed asset rules and `TRANSPORT_FILE_RULES`.
- `PLAY_PAGE_RULE`, the game page's rule with no added sources, and
  `CLOUDFLARE_ANALYTICS_DIRECTIVES` for a website page's rule.

`securityHeadersPlugin` defaults `base` to `GAME_BASE_DIRECTIVES` and `hashedAssetPath` to
`HASHED_ASSET_PATH`. It fails the build when two file rules set the same header on one path
(`conflictingRules`, over `pathPatternsOverlap`), so a game rule left beside the preset cannot
send a joined `Cache-Control`. Rule comments in `_headers` come from the preset.

## Game config defaults

`build/gameConfig`'s `gameViteConfig` returns a game's whole Vite and Vitest config. Beyond the
layout (`pages/` as root, `public/`, `src/` and the [Cloudflare build](#cloudflare-build)'s
output), Phaser's own chunk and the build constants, it sets these Vitest defaults, which a game
overrides by spreading the result:

- `include: ["src/**/*.test.ts"]`: the game's own tests, not those of installed packages.
- `maxWorkers: 4`: at most four test files at once, the CPU limit of the check containers.
- `server.deps.inline: ["@andornaut/game-kit"]`: the kit's `phaser/` adapters import `phaser`
  at runtime, so a test's `vi.mock("phaser")` reaches them only when the kit is inlined.

It leaves `build.copyPublicDir` at Vite's default, so a game without a public files plugin
still ships `public/`. `publicFilesPlugin` turns the copy off itself.

Rolldown's `codeSplitting.groups` in the client environment hold the Phaser group first. The
`chunkGroups` option, `{ name, test }[]` with `test(id)` true for each module the chunk takes
(`ChunkGroup` from `build/gameConfig`), appends the game's own groups after it, so a game never
patches the returned config to add one. Rolldown gives a module that several equal-priority
groups accept to the earliest, so Phaser's modules stay in the Phaser chunk.

## Cloudflare build

Every game builds its site and any Worker with `@cloudflare/vite-plugin` through
`gameViteConfig`, from `cloudflare.config.ts` at its repository root. There is no option and no
`dist/`. The kit imports the required peers `@cloudflare/vite-plugin` (2.0.1 qualified) and
`@cloudflare/config`, which the game installs as exact-pinned devDependencies.

- `vite build` writes the Cloudflare Build Output to the repository's `.cloudflare/output/v1/`:
  `config.json`, `workers/default/worker.config.json`, the site in `workers/default/assets/` and,
  for a game with a Worker, the Worker in `workers/default/bundle/`. Delivery Kit's default
  `build_output` names this directory, so a game passes only `worker_name`. The build removes any
  earlier Build Output first, so a failed build leaves nothing stale to deploy.
- A build without `cloudflare.config.ts` fails with an error that names the expected path.
- The Cloudflare plugin reads its config file and writes its output under the Vite root, which is
  `pages/`. The kit loads the repository's `cloudflare.config.ts` with `@cloudflare/config` and
  hands it to the plugin, so no `pages/cloudflare.config.ts` re-export exists. A relative Worker
  `entrypoint` resolves against the repository root. After the plugin writes
  `pages/.cloudflare/output/v1/`, the kit moves it to the repository root and removes the then
  empty `pages/.cloudflare/`. The plugin generates no `.cloudflare/types/index.d.ts` for a config
  it did not read itself.
- `vite preview` runs the Build Output from the repository root in the Workers runtime.
- The dev server and Vitest run without the Cloudflare plugins and read no `cloudflare.config.ts`.
- The pages' build input and the Phaser chunk group belong to the `client` environment. The
  Worker builds in the `worker` environment (`WORKER_ENVIRONMENT` from `build/gameConfig`), which
  would otherwise inherit the top-level input and fail with `UNRESOLVED_ENTRY`. Vite leaves a
  server-side build unminified, so the kit sets `minify` for the Worker environment.
- Every plugin the game's `plugins` option returns, the kit's own plugins included, stays out of
  the Worker environment: `gameViteConfig` wraps each one's `applyToEnvironment` to refuse the
  `worker` environment and otherwise defer to the plugin's own. Plugins that process pages and
  site files therefore never see the Worker build. A plugin a game adds outside `plugins`, for
  example by spreading the resolved config, goes through
  `outsideEnvironment(WORKER_ENVIRONMENT, plugins)` from `build/gameConfig` itself. The wrapping
  excludes the Worker environment rather than admitting only `client`, because Vitest runs Node
  tests in the `ssr` environment and a game's plugins keep applying there.

Every game writes `cloudflare.config.ts` by hand at its repository root; `cf migrate` cannot
rewrite a config that exports `gameViteConfig(...)`. An assets-only site omits `entrypoint` and
`env`. A game with a Worker names its entrypoint and binds the site's assets:

```ts
import { bindings, defineConfig } from "@cloudflare/config/public";

export default defineConfig({
  accountId: "<32 lowercase hex digits>",
  worker: {
    compatibilityDate: "2026-11-10",
    domains: ["<custom domain>"],
    entrypoint: "./src/pwa/originWorker.ts",
    env: { ASSETS: bindings.assets() },
    name: "<worker name>",
    previewUrls: false,
    workersDev: false,
  },
});
```

The Worker reads its site files through `env.ASSETS`, so a game keeps no Vite plugin of its own
that builds the Worker, and no `.assetsignore`. The game ignores `.cloudflare/` in Git, removes
it in its clean script, reads built site files from `.cloudflare/output/v1/workers/default/assets/`
and previews with `vite preview`.

## TypeScript preset

`@andornaut/game-kit/build/tsconfig.game.json` holds the compiler options every game shares:
ES2023 with the DOM libraries, ESNext modules with bundler resolution, `noEmit` with
`allowImportingTsExtensions`, `strict`, `exactOptionalPropertyTypes`,
`noFallthroughCasesInSwitch`, `noImplicitOverride`, `noUncheckedIndexedAccess`,
`noUnusedLocals`, `noUnusedParameters`, `isolatedModules`, `verbatimModuleSyntax`,
`erasableSyntaxOnly`, `forceConsistentCasingInFileNames`, `resolveJsonModule` and
`skipLibCheck`. A game's `tsconfig.json` extends it and keeps only `types` and `include`, which
resolve against the game's own directory:

```json
{
  "extends": "@andornaut/game-kit/build/tsconfig.game.json",
  "compilerOptions": { "types": ["vite/client"] },
  "include": ["src", "*.ts"]
}
```

The kit's own `tsconfig.base.json` differs: ES2022, no DOM library and no `noUnused*` checks.

## Hashed icons

`hashedIconsPlugin({ icons, webManifest })` writes each listed icon again under its
content-hashed name in Vite's assets directory and points the built pages and the web app
manifest there. The list must match what the site names in both directions. A listed icon that
is missing or that no page or manifest names fails the build, and so does an icon a built page
links (`rel` holding `icon`, `apple-touch-icon` or `apple-touch-icon-precomposed`) or the
manifest names that the list leaves out, since it would ship under its plain name. A game
therefore needs no test of its own that the list is complete or that each file exists.
`build/hashedIcons`' `pageIconUrls(html)` returns the icons a page links, in document order
without repeats.

## Web app manifest value

`webManifestPlugin` replaces one quoted JSON string token in the web app manifest with a
caller value encoded by `JSON.stringify`, so the result stays valid JSON for any text. The token
defaults to `DEFAULT_WEB_MANIFEST_TOKEN`, `"%HOME_DESCRIPTION%"`: every game writes its home
page's description into the manifest's `description`, so the games share one placeholder and
pass only the value. The
replacement is literal, so `$` sequences in the value are written as they are. It requires
exactly one occurrence: a missing token would ship the placeholder, and a repeated one would
leave the meaning of the others unclear. The build hook runs at `enforce: "post"` with the
default hook order. `hashedIconsPlugin` emits the manifest earlier in the same hook, so the
game lists this plugin after it, and `precachePlugin` reads the manifest later in its `post`
ordered hook.

## Generated stylesheets

`build/generatedStylesheetPlugin` serves CSS a game computes in TypeScript at build time as a
file, so the page's `style-src 'self'` CSP holds without inline style. It exports one plugin per
delivery route rather than one plugin with a mode option, since each route takes different
options and hooks:

- `generatedStylesheetModulePlugin` serves a virtual CSS module the game's script imports. The
  id ends in `.css`, so Vite's CSS pipeline bundles it into the importing chunk's stylesheet.
  Each load evaluates the source module with `runnerImport` and `configFile: false`, so an edit
  shows on the next load without a stale module cache.
- `generatedStylesheetTransformPlugin` fills a stylesheet the page links directly, which paints
  before any script runs. Its `pre` transform replaces `var(--<prefix>-<name>)` with values from
  a record export, and only for the exact stylesheet path.
- `generatedStylesheetLinkPlugin` takes CSS computed once when the Vite config loads, writes it
  under a content-hashed name in the assets directory and links it before `</head>` on pages that
  hold a marker. Its `post` HTML transform runs after Vite's own, and the dev server answers the
  same path with the same bytes. It has no watch, since the text is fixed for the config's
  lifetime.

The first two register the source and every file its evaluation read as watch files. On the dev
server a change to one reloads the stylesheet module in every environment. `stubStylesheetImports` loads
`.css` imports as empty modules during evaluation, because Vite's CSS transform needs state only
its build start sets, while `?raw` imports keep their text.

## Work items

| ID      | Title                                        | Link                             |
| ------- | -------------------------------------------- | -------------------------------- |
| gk-0015 | Emit a self-contained classic service worker | [gk-0015.md](../work/gk-0015.md) |
| gk-0027 | Cap GameKit containers at 4 GiB              | [gk-0027.md](../work/gk-0027.md) |
