---
title: Runtime performance
read-when: You plan a performance change or are asked to reduce frame times in a game
updated: 2026-12-24
---

## Current state

The Kit has no frame-time target. Matched captures of the three games showed separate costs in each
game and no measured benefit from a shared Phaser renderer change. Work on frame times therefore starts
in the game that shows a reproducible stall.

## Decisions

- Frame-time p99 is a measurement for investigating reproducible stalls, not a goal. The user retired
  the common 10% reduction target (gk-0089).
- Change shared code for speed only when measurements attribute the cost to it (gk-0086, gk-0089).
- Compare exact builds on the same replay, device, browser and settings, in alternating runs, and keep
  physical-device, lab and CPU-only results apart (gk-0089).
- The crumbling terrain step runs every tick, so it allocates no temporary arrays for its support lookup
  and duration checks (gk-0081).

## Limits

- The captures used Chromium's software renderer (gk-0086). On desktop hardware all three games held 60 Hz
  ([gk-0087](../work/gk-0087.md)).
- Ada's scene stalls were left to Ada Tech. Revisit Archie's frame pacing only for a repeatable visible
  benefit in a normal build, and Chibi only for a reproducible stall on a representative device
  (gk-0089).
