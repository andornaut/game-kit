# Input

Pure state machines decide presses, holds, scrolls and gestures. Phaser and DOM adapters bind
them to events, guards and modal state. Hold durations come from the caller's rule. A root-free
binding with no live action root above it uses the Kit's rule: 500 ms within 10 CSS px
(`DEFAULT_HOLD_MS`, `DEFAULT_SLOP_PX`).

Release witnesses stay scoped to what owns them. A hold action's witness covers its registered
element. An opt-in list drag guard covers a list, so a drag from a disabled row or across rows
cannot click through their common ancestor. Clicks match a drag by pointer ID, or for a click
without one by a caller-bounded time after the release and the release point. Detail-zero
activation, scrolling and hold routing keep their own paths.

See [Explicit pointer-release actions](../reference/ui-controls.md#explicit-pointer-release-actions)
and [List drag guard](../reference/ui-controls.md#list-drag-guard).

## Work items

| ID      | Title                                                       | Link                             |
| ------- | ----------------------------------------------------------- | -------------------------------- |
| gk-0021 | Route holds from pointer release and coordinates            | [gk-0021.md](../work/gk-0021.md) |
| gk-0024 | Preserve restored focus after a touch action closes a modal | [gk-0024.md](../work/gk-0024.md) |
| gk-0040 | Preserve restored focus after a held touch closes a modal   | [gk-0040.md](../work/gk-0040.md) |
| gk-0088 | Share guarded foreground input across games                 | [gk-0088.md](../work/gk-0088.md) |
| gk-0097 | Guard a list against drag compatibility clicks              | [gk-0097.md](../work/gk-0097.md) |
