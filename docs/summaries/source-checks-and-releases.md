---
title: Source, checks and releases
read-when: You move modules, add exports or shared helpers, or change checks, CI, dependencies, documentation layout or the release process
---

## Current state

`src/` is divided into ordered layers, whose shipped modules import only from their own or an earlier layer, and `package.json` lists each public
subpath. `make check` verifies the working tree in containers, and `make pack` verifies and packages the
committed revision with the same runner. See [Packaging](../design/packaging.md) and
[Development and releases](../guides/development.md).

## Decisions

### Source

- ESLint checks the bands through `SOURCE_BANDS`, and a new module must have an area there. Type-only
  imports count too (gk-0060, [Source bands](../design/packaging.md#source-bands)).
- Public subpaths do not follow source paths, so modules can move without breaking a game (gk-0085,
  [Source bands](../design/packaging.md#source-bands)).
- Write an import of types only as `import type`. With inline `type` specifiers alone, the module still
  loads and hides a cycle from the cycle check (gk-0073).
- Kit source may not use dynamic `import()`; ESLint rejects it (gk-0052,
  [config](../../eslint.config.mjs)).
- Before removing a public interface, check each game's direct and indirect use of it and planned callers,
  and that a replacement covers it. Keep an interface that has a current use or a concrete planned one
  (gk-0038, gk-0124).
- An omitted Boolean means false. Name the other state positively or use a string union when true is the
  wanted default (gk-0146, [interface conventions](../guides/development.md#interface-conventions)).
- `readFrameTurn` in `watchFrameTurn` and `readDrawnFrameTurn` in `frameAxes` read different things: the
  marked page turn and the drawn transform (gk-0139).
- `hexColour` does not validate its text, and `rgbBytes` expects a valid packed colour. The caller validates
  (gk-0127, [colour](../../src/colour.ts)).
- The hex colour checks in `json`, `uiTheme` and `loadingFailure` stay separate, because each accepts different
  forms and merging them would change accepted input (gk-0134).
- `precachePlugin`, `hashedIconsPlugin` and `publicFilesPlugin` read `public/` through one reader that refuses a URL outside it (gk-0134,
  [public files](../design/build.md#public-files)).

### Checks

- `make check` never produces a release archive, because an archive must match a commit (gk-0033,
  gk-0035).
- Every container the scripts start goes through `runContainer`, which applies the same security options,
  limits and load admission. Memory is capped at 4 GiB and CPUs at four; smaller limits are allowed
  (gk-0027, gk-0133, gk-0142, [runner](../../scripts/runtime.ts)).
- `tests/container/stock` is a copy shared byte for byte with Art Kit, so it validates its own CPU, memory and time limits and
  does not call the load admission, which the e2e launcher runs first (gk-0142, gk-0151).
- Neither the runner nor the stock helper uses `timeout(1)`. Its exit status after an interrupt differs
  between GNU and uutils hosts (gk-0133, gk-0143).
- An interrupted Docker client can exit 0 while its container still runs, so the runner reads the
  container's state before it reports success (gk-0133).
- CI runs `make lint`, so ShellCheck comes from the same digest-pinned image as in local checks and not
  from the runner's machine (gk-0137).
- Scripts under `tests/e2e` must be reachable from `run.ts`. One-off browser checks are not kept, since only
  the typecheck would read them (gk-0104, gk-0138).
- When pruning tests, keep distinct regressions, lifecycle boundaries, the routine browser scenarios and the
  gate settings (gk-0104).
- After an interrupt the runner exits 130, while the stock helper exits 130, 143 or 129 for SIGINT, SIGTERM or
  SIGHUP (gk-0133, gk-0143).
- In the release gate, only a confirmed npm cache miss starts an online fill. Any other install failure keeps its message and
  fails (gk-0033).
- CI skips tests and the release build only when every changed path is under `docs/`. When it cannot
  classify a change, it runs everything (gk-0001).
- The browser harness refuses unknown or conflicting flags before it builds fixtures (gk-0078).
- Dependabot waits seven days before it proposes a version update (gk-0080).

### Releases and documentation

- Source, test results and package come from one commit, and a consumer receipt names only the games it
  checked. Ada is qualified separately (gk-0033).
- Packaging, the release gate and the consumer proof remove their staging on success and on failure. Export
  files only for a check or publication that needs them, and hand over verified links and receipts instead
  of copies (gk-0075, gk-0108, gk-0130,
  [consumer proof](../guides/development.md#release-artifacts-and-consumer-proof)).
- CI uploads the package only for an unpublished version, from `main` or its version tag, and keeps it one
  day. A published version is referenced by its immutable links (gk-0109).
- Change the `markdownlint-cli2` override selector together with its version, since the override names that
  exact version (gk-0111, gk-0113).
- An incompatible release carries a migration note that names each removal and any replacement (gk-0139, gk-0145).
- `docs/` holds only an index at its top. Guides are walkthroughs, reference is facts, and design is
  requirements and reasons (gk-0092).
- The README covers installation, one import and navigation. Asset pipelines belong to Art Kit and game
  delivery to Delivery Kit, so link to them (gk-0129).

## Limits

- A signal sent to the check's Node process alone takes effect after the running container exits, because
  the runner is synchronous. A signal to the terminal or process group stops it at once (gk-0133).
