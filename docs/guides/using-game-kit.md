# Using Game Kit

Install the compiled package, choose public imports and check the version policy.

[Guides](README.md)

## Installing

Install the compiled archive for a version from [GitHub releases](https://github.com/andornaut/game-kit/releases) by its versioned URL and commit the lockfile with its URL and integrity:

```text
https://github.com/andornaut/game-kit/releases/download/v<version>/game-kit-<version>.tgz
```

For archive contents and source provenance, see [Release artifacts and consumer proof](development.md#release-artifacts-and-consumer-proof).

## Importing

Import individual public modules without an extension.

```ts
import { frameSteps } from "@andornaut/game-kit/runtime/clock/fixedStep";
import { seededRandom } from "@andornaut/game-kit/runtime/random";
import { memoryStorage, type SaveStorage } from "@andornaut/game-kit/runtime/save/storage";
```

A game's `tsconfig.json` extends `@andornaut/game-kit/build/tsconfig.game.json` for the shared compiler options and keeps only `types` and `include`. See [TypeScript preset](../design/build.md#typescript-preset).

Pure imports use no runtime peers. The package requires `@cloudflare/config`
and `@cloudflare/vite-plugin`. Each game pins both as development dependencies.
Install the optional peers used by your imports.

| Import or feature                                                  | Optional peer            |
| ------------------------------------------------------------------ | ------------------------ |
| `runtime/**/phaser/*` and `test/phaser/*`                          | `phaser`                 |
| `build/phaserUses`                                                 | `typescript`             |
| Vite plugins and `build/gameConfig`                                | `vite`                   |
| `build/gameConfig` declaration                                     | `vitest`                 |
| `IMPORT_X` and `boundaryConfigs` from `build/eslintBoundaries.mjs` | `eslint-plugin-import-x` |

`build/gameConfig` reads the game's `cloudflare.config.ts` for the
[Cloudflare build](../design/build.md#cloudflare-build) and sets the
[Vitest defaults](../design/build.md#game-config-defaults), including the inlining that lets
`vi.mock("phaser")` reach the Kit's Phaser adapters. See
[modules and environments](development.md#modules-and-environments) for
the ESLint boundary configuration. The [graphics status](../reference/ui-controls.md#graphics-status)
and other browser controls are in the [UI controls reference](../reference/ui-controls.md).

## API namespaces and migration

Every public subpath is explicit in `package.json`. The `@andornaut/game-kit/package.json` metadata export remains available.

| Namespace  | Use                                                                                                             | Dependency direction                          |
| ---------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `runtime/` | Game and website runtime, including pure mechanisms, browser and Phaser adapters, CSS and shared data contracts | Must not import build tooling or test helpers |
| `build/`   | Build configuration, asset processing, generated metadata and plugins                                           | May import runtime and build modules          |
| `test/`    | The shared testing APIs                                                                                         | Only test code may import these APIs          |

Import the `RgbaImage` type from `@andornaut/art-kit/build/rgbaImage`. Build manifest construction and validation use `build/buildManifest`. Import `isBuildId` from `build/buildVersion` and installed-build contracts from `runtime/web/pwa/buildContract`. Reference the build constants (`__APP_VERSION__`, `__BUILD_ID__` and `__COMMIT__`) with `/// <reference types="@andornaut/game-kit/build/buildInfo" />`. The [source inventory](development.md#modules-and-environments) uses implementation paths relative to `src/`. See the [0.64.0 migration](../reference/migrations.md#migration-to-0640) for the retired pre-0.47 subpaths.

## Version and interface policy

The `exports` map and the exported declarations define the public interface. Internal imports are relative and acyclic, and there is no root barrel, so a pure import loads no engine.

Modules take data and callbacks only. They never depend on a game's types, control flow or test usage.

Compatible fixes are patch versions and additions are minor versions. Incompatible changes are major versions after 1.0, and minor versions with a [migration note](../reference/migrations.md) before 1.0. Update the manifest and lockfile together. Documentation-only changes need no version bump.

The kit's own tests define each module's contract. Release consumer proof uses pinned Archie and Chibi revisions and Ada's separate pinned check. Use adoption revisions for incompatible changes. See [Release artifacts and consumer proof](development.md#release-artifacts-and-consumer-proof).
