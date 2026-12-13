# Game mechanisms

Use the pure runtime modules with game-owned rules, data and tuning.

[Reference](README.md)

## Terrain

### Traversal

`terrain/traversal` exports `stepTraversal(context, input, state)` and `findTraversal(context, request)`. Runtime and search run the same fixed-step finite-AABB kernel, so a `found` witness replays.

- **Kernel.** The kernel applies immediate horizontal intent, fixed-step gravity, jumps and falls, swept solid side and ceiling clipping, and moving-solid push and carry. Ledges block only downward relative crossings, without snapping from below. Safe grounding needs full-foot support and body clearance, and the goal is a landing corridor containing the complete body.
- **Caller supplies.** Resolved pixels/second, absolute seconds, body size and offset, profile, timestep, bounds, drop limit, `maxCollisionSteps` and swept-body hazard predicates. `sampleColliders(timeSeconds, dtSeconds, queryBounds)` returns complete swept-entrant coverage with stable opaque ids, solid or ledge kinds and before/after rectangles. Ordinary mover endpoints describe the exact discrete tick path, even for nonlinear easing. Graph movers supply contiguous absolute-time segments. Unknown reactive futures return `complete: false`. Callers keep self-exclusion, snapshot ordering, caches and pursuit policy.
- **Budget and results.** `TraversalBudget` supplies finite `horizonSteps`, `maxStates` and `maxSteps`. Results are `found` (timestamped inputs), `unreachable` within the exhaustively searched domain, `budget-exhausted` (`states`, `steps` or `collision`) and `geometry-unavailable`. A failed step returns the original state with no committed segments. Mixed-motion support unions do not establish safe grounding, and pushes beyond sampled geometry return `geometry-unavailable`. Revalidate every executed step against current geometry.
- **Preferred inputs.** `TraversalRequest.preferredInputs` is one optional sequence of `TraversalCommand` values, tried before the regular search and validated whole first (at most `horizonSteps` long, move -1, 0 or 1, boolean jump, any `timeSeconds` property, own or inherited, rejected with `RangeError`). Clocks come from the request time and timestep, and an empty sequence changes nothing. Its kernel calls, including failed ones, and its states spend the shared budgets. A blocked, unsafe or out-of-bounds step, or a sequence ending without the goal, falls back to the original start without refunding work and never establishes `unreachable`. Incomplete geometry and collision-budget exhaustion return at once.

Frontier ordering is deterministic. Its priority and tie-breaks are commented in the search core of `src/terrain/traversal.ts`.

### Immutable traversal worlds

Overloads taking `WorldTraversalContext`, `WorldTraversalState` and `WorldTraversalRequest` carry an immutable `world` through a `TraversalWorldAdapter`.

| Member            | Contract                                                                                                                                                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `beginStep`       | Prepares the phase at the actual tick start, before collider sampling, pure and idempotent at that boundary. Geometry and safety use that snapshot.                                                                                  |
| `endStep`         | Receives the tick-end time, full body and all resolved standing-support ids in collider order, and records contact changes for the next boundary.                                                                                    |
| `sampleColliders` | Snapshot-specific geometry.                                                                                                                                                                                                          |
| `safe`            | Returns `"safe"`, `"unsafe"` or `"unavailable"`.                                                                                                                                                                                     |
| `key`             | Equal keys imply identical future behaviour. Include phases, deadlines, pending and standing contacts and any branch-varying state, as stable opaque ids rather than lossy object strings. Deduplication and budget charging use it. |

Hooks return `TraversalAvailability<World>`. Unknown geometry, occupancy or actor futures yield `geometry-unavailable`, never an empty contact set or safe geometry. Adapters supply known other-actor contacts and occupancy, substituting the planned actor's hypothetical body. A failed step returns the original body and world. Global phase advancement belongs to the runtime caller and is not rolled back. Arrival validation prepares the world and rechecks standing support, clearance and safety. A found result carries that prepared snapshot, so witness replay includes final boundary preparation and terminal validation.

### Crumbling supports

`terrain/crumbling` exports `beginCrumblingStep(context, request, world)` and `endCrumblingStep(request, world)`, pure transitions for a traversal world adapter. Callers provide finite positive warning and absence durations, full collider volumes, actor and support ids and occupancy queries. There are no gameplay defaults.

- Phases are `intact`, `warning` and `absent`, and change only at tick starts, in active-world seconds, at the first boundary at or after a deadline. A paused clock cannot advance them.
- Old deadlines take precedence. Warning expiry removes support for the whole tick, and absence starts at that boundary.
- An absent support restores only when its full volume is clear of all bodies. Occupied supports retry next tick. Unknown occupancy returns unavailable.
- A new standing contact on an intact support latches one warning at the next boundary, and its duration starts there. More contacts or stepping off cannot cancel or extend it, and restoration alone cannot trigger one.
- The adapter assembles complete other-actor contacts and full-volume occupancy, including the substituted branch body, before calling these transitions.

### Movement and air maps

| Module                | Builds                                                                                                                                                                                       | Queries                                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `terrain/movementMap` | `buildMovementMap(options, profile, area)` builds ground spans and `walk`, `jump`, `drop`, `wall-top`, `climb` and `track-climb` edges witnessed by the kernel. Dijkstra queries use seconds | `locate`, `pathTo`, `nearestReachable`, `pathOrNearest`, `reachableSet`, `sinks`, `mapCanonical`, `mapHash` |
| `terrain/airMap`      | `buildAirMap(options, profile, area)` builds a flyer cell grid with `fly` edges and perch `land`/`lift` edges. A\* queries include an axis-change penalty                                    | `locateAir`, `airPath`, `reachableAir`, `sinksAir`                                                          |

See `buildMovementMap` and `buildAirMap` for node and edge construction and window clipping. Both maps follow the same caller contracts.

- Built geometry is static. Movers, crumbling supports and timed hazards stay with the caller, which names them through `deps` and disables them per query through the mask. Invalid input throws `RangeError`.
- An optional `window` builds only the part of the map inside it. Ids belong to one map, so carry positions between maps as hitboxes through `locate` or `locateAir`. In an air map window, a path costs the same as the full map's when the full map's least-cost path lies inside it. Rebuild around the subject when it or its goal nears the window's edge.
- Area callbacks (`blocked`, `deps` and the movement map's `kind`) must be pure. Builds call them in no promised order and skip states they can prove produce no edge.
- Queries are pure and cache nothing. Cache per (from, goal, mask key). Ties go to the lower node id.
- Movement map queries settle each edge once, at its earliest arrival the mask accepts, in order of seconds, then node id, then edge id. Equal seconds over one edge go to the arrival generated first, which is the one whose predecessor settled first. Masks must be pure within a query. Each node verdict is asked once, and an edge's only for an arrival earlier than every arrival it already accepted for that edge.
- Movement queries accept `MapQueryContext extends MapMask` at the existing mask argument. Its optional `onWork` receives one `MapQueryWork` on normal completion, including a masked start, no path or a fallback. `nodesReached` sums first arrivals per node, `arrivalsSettled` counts processed nonstale arrivals including the start, and `heapPushes`/`heapPops` count actual heap operations including stale entries. `sinks` sums its internal searches. `pathOrNearest` uses one search. Without an observer there is no diagnostics object or counter updates. Validation, mask and predicate errors produce no callback. Observer errors propagate.
- Ground-map `mapHash` computes FNV-1a 64 of the line format documented on `mapCanonical`. Both maps build and run queries without `Math.random`, `Date` or `performance`.

## Achievements

`achievements` judges a game's badge catalogue, orders and awards badges, keeps the earned record in its own versioned save (so a progress reset keeps it) and queues unlock notices. The game owns the condition union, scopes, facts, tiers, strings, art, tracking points and storage keys and versions. `achievements/preview` previews the badges ending the run now would earn, each at most once a run and without awarding. Push the loaded record's `unannounced` ids into `CelebrationQueue` at start, and call `announced` when a notice starts. Progress rules, ordering and store semantics are documented in `src/achievements.ts` and `src/achievements/preview.ts`.

## Utility scoring

`ai/utility` scores candidate actions as `gate × base × Π curveValue × multiplier` and chooses one with hysteresis and a single seeded draw among near-equal scores, so replays from the same seed and inputs choose the same actions. Games own the inputs, actions, values and behaviour. Curves, hold rules and result reasons are documented in `src/ai/utility.ts`.

## Animation frames

`runtime/art/aseprite` turns an Aseprite export into tags (`sheetTags`), Phaser animations (`animationSpecs`, `tagRepeat`) and a tag's length (`tagMs`). `frameAtMs(options, durations, ms)` is the index of the frame showing `ms` after a run of frames starts, each showing for its duration in ms, for scene-clocked art drawn without a Phaser animation. Zero-duration frames never show.

- `repeat: "loop"` wraps `ms` into the run with `numbers.modulo`, so a negative `ms` counts back from the end. A run whose durations are all 0 shows its first frame.
- `repeat: "hold"` shows the first frame before the start and the last frame from the end on, such as a tag that plays once.
- `repeat: "end"` shows the first frame before the start and gives `undefined` from the end on, when the art has played.

No frames, a negative or nonfinite duration or a nonfinite `ms` throws `RangeError`. The caller keeps its own start phase, reduced-motion still frame and frame names. A phase in ms adds to `ms`. A phase given as a fraction of the loop converts as `ms + phase * total`, with `total` the durations' sum. Pass `durations` from `sheetTags` frames as `frames.map(({ duration }) => duration)`.

## Numbers, rects and text measurement

- `numbers.clamp(minimum, maximum, value)` is `Math.min(maximum, Math.max(minimum, value))`: it does not reorder bounds, the maximum wins when they are reversed, and NaN propagates. `clampFromMinimum(minimum, maximum, value)` is `Math.max(minimum, Math.min(maximum, value))`, the same except that the minimum wins when bounds are reversed. `lerp` does not clamp. See `src/numbers.ts`.
- `numbers.approach(target, step, value)` moves `value` toward `target` by at most `step`: `value < target ? Math.min(target, value + step) : Math.max(target, value - step)`.
- `numbers.modulo(modulus, value)` is exactly `((value % modulus) + modulus) % modulus`, so float results match bit for bit. A finite value and a positive finite modulus give a result in [0, modulus), +0 for -0 and for negative multiples. A NaN or infinite argument, or a zero modulus, gives NaN. It never throws.
- `random.fnv1a(basis, text)` is 32-bit FNV-1a over `text`'s UTF-16 code units (`charCodeAt`), each step `Math.imul(hash ^ unit, 16777619)` from `basis` taken as its int32, returned as an unsigned integer with no finalizer. Empty text returns `basis >>> 0`. Pass `FNV_BASIS` (2166136261), or `FNV_BASIS ^ salt` for a salted hash. `streamSeed` is `fnv1a` from `FNV_BASIS ^ seed` followed by the murmur3 finalizer. See `src/random.ts`.
- `random.cellHash(seed, x, y)` is a 32-bit hash of an integer cell: `seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263)`, mixed by `Math.imul(n ^ (n >>> 13), 1274126177)` and `n ^ (n >>> 16)`, returned unsigned. `cellHashSum(seed, x, y)` adds the seed and products to 32 bits instead of combining them by XOR, otherwise the same.
- `fnv1a64.fnv1a64(text)` is 64-bit FNV-1a over `text`'s UTF-8 bytes by code point (a lone surrogate as its own three bytes), as 16 lowercase hex digits. `fnv1a64Hasher()` streams the same hash: `feed(byte)` mixes one byte, `feedText(text)` mixes text's bytes, and `digest()` reads the running hash. The ground map uses it in `mapHash`. See `src/fnv1a64.ts`.
- `colour.cssHex(colour)` is `#` and `colour.toString(16)` padded to six digits, unchecked, and `cssHexAlpha(alpha, colour)` appends `Math.round(alpha * 255)` as two hex digits. `mixRgb(from, to, fraction)` blends each 8-bit channel as `Math.round(a + (b - a) * fraction)`, unclamped. `hexColour(text)` is `Number.parseInt` base 16 of `text` without one leading `#`, so `#rrggbb` and `rrggbb` both parse and malformed text gives `parseInt`'s result. `rgbBytes(colour)` returns the encoded red, green and blue bytes of a packed integer from `0x000000` through `0xffffff`. See `src/colour.ts`.
- `runtime/json` guards values `JSON.parse` returns, typed `unknown`, and never throws. `isRecord` is an object other than `null` or an array, and `asRecord` returns such an object or `undefined`. `isFiniteNumber` excludes NaN and the infinities; `isPositive` (above 0), `isNonnegative` (0 or more, -0 included) and `isFraction` (0 to 1 inclusive) require a finite number. `isNonnegativeSafeInteger` checks saved counts from 0 through `Number.MAX_SAFE_INTEGER`, including negative zero. Use `isNonnegative` for fractional durations. `isNonEmptyString` is a string of at least one code unit. `isHexColour` is exactly `#rrggbb` in either case, the form `colour.hexColour` reads; `#rgb` and `#rrggbbaa` are not. `hasFiniteFields(keys, value)` is a JSON object whose named fields are finite numbers, such as an Aseprite frame's `["h", "w", "x", "y"]`, and checks no other field. `isFinitePair` is an array of exactly two finite numbers, and `readPoint` reads one as a `rect.Point` `{ x, y }` or returns `undefined`. See `src/json.ts`.
- `rect.rectContains(outer, inner)` holds when `inner` lies within `outer` with closed edges, so `inner`'s edges may equal `outer`'s. Like `rectsOverlap` it compares the supplied edges without special cases: an empty `inner` (zero width or height) is contained when its edges lie within or on `outer`'s. See `src/rect.ts`.
- `rect.insideWithin(epsilon, outer, inner)` is `rectContains` against `outer` grown by `epsilon` on every side. `overlapsWithin(epsilon, a, b)` holds when the rects overlap by more than `epsilon` on both axes, so touching rects do not overlap. `spanInsideWithin` and `spansOverlapWithin` apply them to one axis's `Span` (`start` and `length`), and `spansTouchWithin(epsilon, a, b)` holds when the spans meet or lie within `epsilon`. Traversal and the movement map use the rect forms with their `epsilon`.
- `rect.centredAt(size, centre)` is the top-left that puts an odd-sized frame's centre pixel on `centre`: `centre - (size - 1) / 2` on each axis.
- `rect.segmentDistance(from, to, point)` is the distance from `point` to the nearest point of the segment, at `t = clamp01(((point - from) . (to - from)) / |to - from|^2)`, or `t = 0` for a zero-length segment, as `Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy)`. See `src/rect.ts`.
- `text/bitmapFont.advanceWidth` measures pen advance, including trailing whitespace. `inkWidth` measures inked columns. See `src/text/bitmapFont.ts`.
- `runtime/text/overflow.overflowOf(maxLines, room, lines, widest)` reports excess lines or width from existing measurements. Pass `room` and `widest` in pixels. The result is empty when both limits are met.
- `runtime/text/fontFace.capTop(face, type)` is how far the top of the cap height sits below the top of a CSS line box: the half-leading `(type.lineHeight - (face.ascent + face.descent) * type.size) / 2` plus `(face.ascent - face.capHeight) * type.size`, unrounded in `type`'s units. `face` is a `FontFaceMetrics`, the font's hhea ascent and descent and OS/2 cap height as fractions of the font size (such as `1854 / 2048`), which the game keeps with its font. Use it to align a title's or list's cap height to geometry, such as centring a card title between the frame and the first line.
- `runtime/lines.groupedCount(count)` writes a whole count with en-US thousands separators (`1,234,567`), as `Intl.NumberFormat("en-US").format` does. `compactCount(options, count)` writes a count for a narrow slot: all its digits below `options.from`, else in the first of `options.units` (`{ size, suffix, decimalsBelow?, most? }`, smallest first) whose whole units are at most its `most`. Below `decimalsBelow` of a unit it shows one decimal place, kept or dropped at `.0` by `trailingZero: "keep" | "drop"`. `rounding: "floor" | "round"` makes the whole units and tenths. The last unit shows at most its `most`, and a unit without `most` never moves on. Both take a nonnegative safe integer and throw `RangeError` otherwise, so the caller floors, rounds or clamps first. Ada's pill is `{ from: 10_000, rounding: "round", trailingZero: "keep", units: [{ decimalsBelow: 100, most: 9999, size: 1000, suffix: "k" }, { most: 9999, size: 1_000_000, suffix: "m" }] }` ("44.4k", "9999k", "10m"). Archie's short dollars are `{ from: 1000, rounding: "floor", trailingZero: "drop", units }` with `k`, `M` and `B` at `decimalsBelow: 10, most: 999` and `T` at `decimalsBelow: 10` ("1.2k", "12k", "123M").
- `runtime/lines.fillNamesWith(resolve, line)` calls the resolver once per placeholder in input order. Return a string to substitute, or `undefined` to keep the placeholder. The resolver owns lookup and coercion. Replacement text is inserted literally.
- `runtime/lines.lineParts(options, line)` splits a line into ordered `{ kind: "text", text }` and `{ kind: "name", name, source }` parts, where `source` is the token as written. No text part is empty, so adjacent names give consecutive name parts and an empty line gives none. `{}` and a lone brace stay text. `names: "any"` (the default) takes any brace pair around characters other than braces, so a malformed name such as `{Two Words}` still reaches the caller. `names: "word"` takes only `\w+` names, as `placeholders` and `fillNames` do, and leaves other braces in the text. Unknown-name policy stays with the caller.

## View coordinates

`runtime/view/pagePoint.pageToGame(turn, canvasBox, gameSize, client)` maps client coordinates to
game coordinates for turns of 0, 90 or -90 degrees. Pass a measured canvas box in client CSS
pixels with finite, positive width and height. Defer mapping while either measured span is zero.
The result is unclamped, including points outside the canvas.

`pageRectToFrame(turn, frameBox, rect)` in the same module maps a box drawn on the page into the
page frame's own axes, from the frame's top-left. Turned, its width and height swap.
`frameGridOrigin(turn, rect)` is the page's device pixel grid along the frame's axes at a box
drawn on the page: a frame offset `v` CSS px from the box's corner in the frame's axes lies on a
device pixel edge where `(origin + v) * devicePixelRatio` is whole. An axis the turn runs against
the page's counts from the box's opposite page edge, negated. Pass it as `ui/layout/nineSlice`
`deviceGrid`'s `origin`, or snap an offset directly, such as an icon's top at the label's ink:
`Math.floor((origin.y + top) * r) / r - origin.y` with `r = renderScale(Infinity,
devicePixelRatio)` and `origin = frameGridOrigin(readFrameTurn(document),
row.getBoundingClientRect())`.
`runtime/web/view/dom/frameAxes` applies it to the DOM. `readFrameTurn(document)` is the turn
`<body>` is drawn at, read from its computed transform, so it holds before `watchFrameTurn` marks
`<html>` and in a game that does not watch the turn. `readFrameAxes(document)` takes the turn and
`<body>`'s drawn box once per measurement pass, and `frameBox(axes, element)` is the element's
`getBoundingClientRect` in the frame's axes. Only lengths and offsets between boxes read with the
same axes are meaningful. Kit layout measurements that read drawn boxes (`measureFormRowPaint`
and `createPressContext`'s `apply`) use it, so a turned frame measures as an unturned one.

`readFrameTurn(root)` from `runtime/web/view/dom/watchFrameTurn` reads the turn recorded by the
watcher on the document root. It returns `90` or `-90` for those exact attribute values and `0`
when the root or a recognised value is absent.

`readFrameInsets(document)` from `runtime/web/view/dom/frameAxes` reads the frame's safe-area
insets in CSS px from the turned-frame stylesheets' `--inset-*` properties.
`followFrameInsets(document, listener)` follows them. See [Safe-area edges](ui-controls.md#safe-area-edges).

## Versioned saves

A `SaveFormat` passed to `runtime/save/versionedSave` or `runtime/save/saveStore` can omit
`migrations` when it has none. Older saves without a complete migration path load as corrupt.
`saveStore` backs up their original text before a later save can replace it. A newer save is
protected from writes.
