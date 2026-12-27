---
title: Runtime performance
read-when: You plan a performance change or are asked to reduce frame times in a game
---

## Current state

The Kit has no frame-time target. Matched captures of the three games showed separate costs in each
game, so work on frame times starts in the game that shows a reproducible stall. The Kit supplies
[frame demand](../reference/pwa-integration.md#frame-demand), which sleeps the loop on a still screen,
and `filterWithoutUpload`, which stops Phaser uploading each texture twice in a game with
`antialias: false`.

## Decisions

- Frame-time p99 is a measurement for investigating reproducible stalls, not a goal. The user retired
  the common 10% reduction target (gk-0089).
- Change shared code for speed only when measurements attribute the cost to it (gk-0086, gk-0089).
- Compare exact builds on the same replay, device, browser and settings, in alternating runs, and keep
  physical-device, lab and CPU-only results apart (gk-0089).
- Which screens are still enough to sleep the loop is the game's rule (gk-0160).
- The crumbling terrain step runs every tick, so it allocates no temporary arrays for its support lookup
  and duration checks (gk-0081).

## Limits

- The captures used Chromium's software renderer (gk-0086), where compositor readback made up every
  game's frame tail. On desktop hardware all three games held 60 Hz (gk-0087).
- The movement-map search, the frame-turn fit timer and the canvas backing size were measured as shared
  candidates. They cost too little to move the frame tail, or their changes failed the paired
  comparison (gk-0087).
- Ada's scene stalls were left to Ada Tech. Revisit Archie's frame pacing only for a repeatable visible
  benefit in a normal build, and Chibi only for a reproducible stall on a representative device
  (gk-0089).
