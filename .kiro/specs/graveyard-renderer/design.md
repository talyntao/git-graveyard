# Design — Graveyard Renderer (Spec #3)

> Authority: this design mirrors the validated prototype in `DESIGN.md`
> (repo root), §6 (art direction) and §2 (layout contract).
> `DESIGN.md` is the acceptance oracle; where this file differs from
> it, `DESIGN.md` wins. Prototype code is a reference only and must
> NOT be copied.

## Architecture

Vanilla ES modules under `web/src/`, no build step:

```
data/graveyard.json ──► main.js (boot, state, input, loop)
                           ├── theme.mjs-in-render: palette + pure helpers (render.js)
                           ├── render.js  (painter: ground, paths, stones, ghosts, light, mist)
                           ├── walk.js    (camera: bounds, clamp, pan/zoom-to-point)
                           ├── detail.js  (detail card DOM + epitaph templates)
                           └── keeper.js  (Spec #2 — imported, not modified here)
```

- `main.js` — owns app state: model, camera, hover/selected stone,
  lit-candle set, replay state, animation clock; wires DOM events;
  runs the `requestAnimationFrame` loop calling the painter.
- `walk.js` — pure camera math: `mapBounds(model)`,
  `clampCamera(cam, bounds, viewport)`, `screenToWorld` /
  `worldToScreen`. No DOM.
- `render.js` — the painter plus pure visual helpers exported for
  tests: `pickStoneStyle(tombstone, model)`,
  `stoneHeightPx(tombstone)`, `agingParams(tombstone, model)`,
  `ghostScale(ghost, model)`, `replayVisibility(model, step)`.
  The painter itself takes `(ctx, model, view)` where `view` carries
  camera, time, hover/selection, lit set, and replay step — so a
  headless smoke test can drive it with a stub context.
- `detail.js` — builds card content (strings/DOM) from a tombstone
  or ghost; epitaph template selection is a pure exported function
  `epitaphFor(tombstone, model)`.

## Coordinate plan

- Model coordinates come from Spec #1 (`x`, `y` per tombstone/ghost).
  World→screen: `screen = (world − camera) ` with the camera clamped
  per `walk.js`. The renderer may relax rows *visually* only via the
  painter's per-stone draw offset derived deterministically from the
  hash — the model coordinates stay the hit-testing truth (keep any
  visual offset ≤ a few px so clicks stay honest; simpler: no offset
  in this spec — jitter is already in the data).
- Hit testing: nearest tombstone within a radius of the click point
  (world space); ghosts tested after stones (stones win overlaps).

## Palette (binding, `DESIGN.md` §6)

Sky `#14182E`; grass `#3F4A3D` / shadow `#1E2A24`; gravel `#685E4F`;
stone `#8A9B98` / `#2B2E30` / `#D4DCD9`; bone text `#F2E1C7`;
lantern orange `#FF7A00` (interactive ONLY); candle amber `#B3661D`;
ghost glow `#6E9F81`; merge plum `#893C73`; branch blue `#467392`.
Lane tints: a fixed muted rotation derived from the palette
(stone/grass/blue/plum family), assigned by lane index — stable for a
given model.

## Stone drawing

Six silhouette path builders (rounded slab, square slab, Gothic
point, cross, obelisk, wooden marker), each a function of
(width, height, aging) drawing with canvas paths on the stone's
footprint: base at the model point, body rising upward (screen −y).
Aging applies: rotation by tilt, moss = green patches at the base
(`#3F4A3D`/`#6E9F81` desaturated), chips = background-colored notches
at corners, crack = one dark polyline, desaturation = mixing the
stone colors toward gray by the neglect factor. Glyphs: the author's
initials (first letters of the first/last name parts, max 2) drawn
as simple stroke marks centered on the stone — never the full text.

Era bands by topo index tertile: index/n < 1/3 → oldest band
{gothic, obelisk, cross}; < 2/3 → {rounded, square}; else {square,
wooden, rounded}. Pick within band: `hash byte sum mod band size`.
Height: `clamp(18 + 2.2 × sqrt(ins+del), 18, 64)` px at 1× world
scale (tune constants in code, keep monotonic + capped — tests assert
the properties, not the constants).

## Animation loop

One rAF loop, `t` from `performance.now()`: ghost bob =
`sin(t/900 + phase(hash)) × 3px` vertical + slight x drift; mist
offset = `(t × 6px/s) mod tileWidth`; replay advances its step on a
timer (default ~450 ms/step) while playing; stone rise animation =
per-stone start time, progress eased over 300 ms (scale y from 0.2 →
1 with the base fixed). Everything derives from `t` and state — no
per-frame randomness.

## Replay

`replayVisibility(model, step)` → `{ stones: Set<index>, ghosts:
Set<index> }`: stones with topo index ≤ step are visible; a ghost is
visible when the topo index of its `died_commit` ≤ step. Lantern
position during replay = current step's stone position. Outside
replay, everything is visible.

## Smoke test

`web/src/smoke.test.mjs`: a recording stub 2D context (counts calls
per method, no-ops gradients), run the painter over the shipped
example JSON and the fixture JSON with a default view; assert zero
exceptions and draw-call counts above a floor (e.g. > 200 ops for
the fixture yard), plus unit tests for the pure helpers
(style/aging/camera/replay/epitaph).

## Error handling

- Dataset fetch failure → error line in the page body (no blank
  page), console error kept.
- Empty model (`meta.empty`) → paint the empty yard (ground + mist)
  and show the "No burials yet." line; keeper panel still answers
  (Spec #2 empty-yard answer).

## What this spec deliberately excludes

- Avatar walking / WASD movement (camera pan/scroll only — the cut
  spec's "limited scroll").
- Sound, particles beyond mist, day/night cycle.
- Editing or generating data from the browser (pipeline stays CLI).
- Persisting exploration state across sessions (in-memory only).
