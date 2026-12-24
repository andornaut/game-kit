---
title: Source, checks and releases
read-when: You move modules, add exports, or change checks, CI, dependencies, documentation layout or the release process
updated: 2026-12-24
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
- Before removing a public interface, check each game's use of it and that a replacement covers it
  (gk-0038).

### Checks

- `make check` never produces a release archive, because an archive must match a commit (gk-0033,
  gk-0035).
- Every container the scripts start is capped at 4 GiB of memory; a smaller limit is allowed (gk-0027).
- In the release gate, only a confirmed npm cache miss starts an online fill. Any other install failure keeps its message and
  fails (gk-0033).
- CI skips tests and the release build only when every changed path is under `docs/`. When it cannot
  classify a change, it runs everything (gk-0001).
- The browser harness refuses unknown or conflicting flags before it builds fixtures (gk-0078).
- Dependabot waits seven days before it proposes a new version (gk-0080).

### Releases and documentation

- Source, test results and package come from one commit, and a consumer receipt names only the games it
  checked. Ada is qualified separately (gk-0033).
- Packaging removes its temporary staging directory on success and on failure (gk-0075).
- `docs/` holds only an index at its top. Guides are walkthroughs, reference is facts, and design is
  requirements and reasons (gk-0092).
