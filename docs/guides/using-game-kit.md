# Using GameKit

Install the compiled package, choose public imports and check the version policy.

[Guides](README.md)

## Importing

Import individual public modules without an extension.

```ts
import { frameSteps } from "@andornaut/game-kit/runtime/clock/fixedStep";
import { seededRandom } from "@andornaut/game-kit/runtime/random";
import { memoryStorage, type SaveStorage } from "@andornaut/game-kit/runtime/save/storage";
```

Choose a version from [GitHub releases](https://github.com/andornaut/game-kit/releases). Install the compiled archive by its versioned URL, `https://github.com/andornaut/game-kit/releases/download/v<version>/game-kit-<version>.tgz`, and commit the lockfile with its URL and integrity. For archive contents and source provenance, see [Release artifacts and consumer proof](development.md#release-artifacts-and-consumer-proof).

A game's `tsconfig.json` extends `@andornaut/game-kit/build/tsconfig.game.json` for the shared compiler options and keeps only `types` and `include`. See [TypeScript preset](../design/build.md#typescript-preset).

Pure imports use no runtime peers. The package requires `@cloudflare/config`
and `@cloudflare/vite-plugin`. Each game pins both as development dependencies.
Install the optional peers used by your imports.

| Import or feature                                                  | Optional peer            |
| ------------------------------------------------------------------ | ------------------------ |
| `runtime/phaser/*`                                                 | `phaser`                 |
| `build/phaserUses`                                                 | `typescript`             |
| Vite plugins and `build/gameConfig`                                | `vite`                   |
| `build/gameConfig` declaration                                     | `vitest`                 |
| `IMPORT_X` and `boundaryConfigs` from `build/eslintBoundaries.mjs` | `eslint-plugin-import-x` |

`build/gameConfig` reads the game's `cloudflare.config.ts` for the
[Cloudflare build](../design/build.md#cloudflare-build). See
[modules and environments](development.md#modules-and-environments) for
the ESLint boundary configuration.

When tests mock Phaser with `vi.mock("phaser")`, inline Game Kit so Vitest
can apply the mock to imports in its Phaser adapters. `gameViteConfig` sets
`test.server.deps.inline: ["@andornaut/game-kit"]`. Add that setting if you
use a separate Vitest config.

## Graphics status

Use `mountGraphicsStatus({ bindHoldAction, build, getContext }, parent)` or `mountGraphicsStatus({ build, createCopyAction, getContext }, parent)` from `@andornaut/game-kit/runtime/web/view/graphicsStatus` in Settings. `build` is the version or build label, text that the status wraps in a `game-kit-graphics-build` span or the game's own element, which it moves into the row and removes on `dispose()`. The row puts the build label first, the status second and Copy diagnostics third, in reading and focus order. Return the live context from the renderer, or `null` before it is ready. Call the view's `refresh()` when Settings opens and the renderer changes, then `dispose()` when the owner is removed. It reports the API separately from estimated acceleration. Explicitly identified GPU families report Hardware and known rasterizers report Software. Canvas 2D, loss, missing debug information and unrecognized names leave acceleration Unknown.

Pass exactly one of `bindHoldAction` and `createCopyAction`, so Copy always holds for the Kit's rule; passing neither or both is a type error. `createCopyAction({ label, activate })` returns an `element` and `dispose()`. Use the existing game button action binding to dispatch `activate` once. With `bindHoldAction` the Kit makes a native button. The status adds the `game-kit-graphics-copy` class to either, and `ui.css` draws it as an underlined text action in the surrounding font and colour. Keyboard focus draws the Kit focus ring and a press thickens the underline. The row (`game-kit-graphics-row`) inherits its container's font and colours and wraps at the available width; `GRAPHICS_STATUS_CLASSES` names these classes. The view exposes its parts in reading order, `build`, `summary`, `copy`, then `feedback` and `manual` (the manual copy field), for the game's layout, so a game reads them there rather than querying the status's markup.

Pass `bindHoldAction`, the game action root's `ActionRoot.bindHoldAction`, to bind the Kit's copy button to that root, or the root-free `bindHoldAction` from `runtime/web/ui/dom/actionRoot` when the status is built before its root. Its holds, keys and native clicks then pass the admission of the action root above it at each press, so Copy refuses while a modal over the root, such as install steps, holds input, as every other Kit action does. The binding's `available` is false while a copy runs and after `dispose()`, which unbinds it. A `createCopyAction` control is the caller's to bind, for example with the root's `button`.

Copy diagnostics writes to the clipboard through `copyText` (`runtime/web/ui/dom/copyText`) or reveals a read-only field for manual copy. If focus remains in the row, the fallback selects the text and scrolls the field into view. Driver text only appears in that user-initiated path. For callers that need the underlying reads, `readGraphicsStatus(context)` returns the API and acceleration and `formatGraphicsDiagnostics(context)` returns copy text. Neither sends telemetry.

## API namespaces and migration

Version 0.47.0 introduced canonical imports using `@andornaut/game-kit/runtime/...`, `@andornaut/game-kit/build/...` or `@andornaut/game-kit/test/...`. The remaining pre-0.47 aliases have been retired. Every public subpath is explicit in `package.json`. The `@andornaut/game-kit/package.json` metadata export remains available.

| Namespace  | Use                                                                                                             | Dependency direction                          |
| ---------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `runtime/` | Game and website runtime, including pure mechanisms, browser and Phaser adapters, CSS and shared data contracts | Must not import build tooling or test helpers |
| `build/`   | Build configuration, asset processing, generated metadata and plugins                                           | May import runtime and build modules          |
| `test/`    | The shared testing APIs                                                                                         | Only test code may import these APIs          |

For a legacy module still exported under `runtime/`, use `runtime/<legacy-path>`.
The build and test mappings below are exceptions. The canonical path for
`web/build/buildLabel` is `runtime/web/buildLabel`. Check the installed
`package.json` export map and the [migration notes](../reference/migrations.md)
for modules retired since this namespace change.

| Canonical build path          | Retired compatibility path               |
| ----------------------------- | ---------------------------------------- |
| `build/buildVersion`          | `web/build/buildVersion`                 |
| `build/phaserBuild`           | `web/build/phaserBuild`                  |
| `build/buildInfo`             | `web/build/vite/buildInfo`               |
| `build/contentHash`           | `web/build/vite/contentHash`             |
| `build/gameConfig`            | `web/build/vite/gameConfig`              |
| `build/gitHead`               | `web/build/vite/gitHead`                 |
| `build/phaserBuildPlugin`     | `web/build/vite/phaserBuildPlugin`       |
| `build/phaserUses`            | `web/build/vite/phaserUses`              |
| `build/securityHeaders`       | `web/headers/securityHeaders`            |
| `build/securityHeadersPlugin` | `web/headers/vite/securityHeadersPlugin` |
| `build/hashedIcons`           | `web/pwa/hashedIcons`                    |
| `build/precacheList`          | `web/pwa/precacheList`                   |
| `build/hashedIconsPlugin`     | `web/pwa/vite/hashedIconsPlugin`         |
| `build/precachePlugin`        | `web/pwa/vite/precachePlugin`            |

The test paths replace only the `testing/` prefix. The paths `test/storageFixture`, `test/dom/failingLocalStorage`, `test/phaser/sceneStub` and `test/phaser/loaderStub` map to their implementations.

Import the `RgbaImage` type from `@andornaut/art-kit/build/rgbaImage`. See the [0.110.0 migration](../reference/migrations.md#pager-press-feedback-and-rgba-helpers-in-01100) for raster helpers. Build manifest construction and validation use `build/buildManifest`. Import `isBuildId` from `build/buildVersion` and installed-build contracts from `runtime/web/pwa/buildContract`.

Apply the mapping to JavaScript and TypeScript imports, test mocks and configuration, and stylesheet imports. Change the old build-info reference to `/// <reference types="@andornaut/game-kit/build/buildInfo" />`. This declaration-only export still provides `__APP_VERSION__`, `__BUILD_ID__` and `__COMMIT__`. Historical migration notes use the subpaths current at the time. The [source inventory](development.md#modules-and-environments) uses implementation paths relative to `src/`.

## Version and interface policy

The `exports` map and the exported declarations define the public interface. Internal imports are relative and acyclic, and there is no root barrel, so a pure import loads no engine.

Modules take data and callbacks only. They never depend on a game's types, control flow or test usage.

Compatible fixes are patch versions and additions are minor versions. Incompatible changes are major versions after 1.0, and minor versions with a [migration note](../reference/migrations.md) before 1.0. Update the manifest and lockfile together. Documentation-only changes need no version bump.

The kit's own tests define each module's contract. Release consumer proof uses pinned Archie and Chibi revisions and Ada's separate pinned check. Use adoption revisions for incompatible changes. See [Release artifacts and consumer proof](development.md#release-artifacts-and-consumer-proof).

The public `test/phaser/sceneStub` has a frozen shape. Extend it through its `overrides` argument.
