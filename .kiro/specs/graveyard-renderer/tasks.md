# Tasks — Graveyard Renderer (Spec #3)

> Implementation order is top-to-bottom. Each task is one focused Kiro
> session prompt. Do not start a task before the previous one is committed.
>
> Authority: `DESIGN.md` (repo root, the validated prototype design) is
> the acceptance oracle — §6 art direction is binding (Palette A
> "Moonlit Slate"). Where any spec file conflicts with it, `DESIGN.md`
> wins. Prototype code is a reference only — re-implement from the
> specs, do not copy it.

- [x] 1. App shell + camera + ground: `web/index.html` (canvas,
      detail region, keeper panel region, minimap canvas, replay
      controls, legend region), `web/styles.css` (Palette A chrome,
      bone text, no external assets), `web/src/main.js` (fetch the
      dataset, boot state, rAF loop, error line on fetch failure),
      `web/src/walk.js` (pure camera: `mapBounds`, `clampCamera`,
      screen↔world), drag-pan + wheel input with clamping, and the
      ground painter in `web/src/render.js` (grass, deterministic
      shadow patches, sky band beyond bounds). Generate
      `web/data/fixture-graveyard.json` via the pipeline from the
      fixture repo and add the dataset toggle (example / fixture).
      Camera unit tests. (Req 1, 2, 3)
- [x] 2. Tombstones: the six parametric silhouettes + aging filter in
      `render.js`; pure helpers `pickStoneStyle`, `stoneHeightPx`,
      `agingParams` (height ∝ commit size capped, era band by topo
      tertile, tilt/moss/chips/crack/desaturation by neglect); lane
      tints; merge plum accent; author-initial glyphs; no real text
      on stones. Unit tests for the helpers (determinism, height
      monotonic + capped, era bands). (Req 4)
- [x] 3. Branch paths: dashed gravel curves from each stone to its
      present parents, branch-blue label markers, branch name labels
      at tip stones in bone text. (Req 5)
- [x] 4. Ghosts: bedsheet ghost painter (dome, wavy hem, two dark
      eyes, `#6E9F81` glow), `ghostScale` from the dying commit's
      file deletions, sine bob/drift in the render loop. (Req 6)
- [x] 5. Light, mist, value layering: radial lantern glow following
      the focus/selected stone, hover candle glow (selection = light
      change, no outline box), `#FF7A00` reserved for interactive
      elements, one seamless drifting mist layer (offscreen tile,
      looping offset), distance darkening/bluing away from the
      lantern. (Req 7)
- [x] 6. Detail card + epitaphs: `web/src/detail.js` — stone card
      (epitaph headline, "survived by" author, date, "family plot"
      parent hashes, "autopsy report" diffstat) and ghost card
      (path, born/died, burier, lifespan, null-birth phrasing);
      `epitaphFor` templates (merge → "united in matrimony", revert
      → "back from the dead", root → "the founding burial"); click
      hit-testing (stones before ghosts); opening a stone lights its
      candle and restores its plot's full color (plots start muted;
      in-memory lit set). Unit tests for `epitaphFor`. (Req 8)
- [x] 7. History replay: Play/Pause/Restart controls; pure
      `replayVisibility(model, step)` (stones by topo index, ghosts
      appear at their death commit's step); lantern follows the
      current stone; stones rise with a short animation as they
      appear; leaving replay restores the full yard. Unit tests for
      `replayVisibility`. (Req 9)
- [x] 8. Minimap: aged-paper plot map — lane-tinted dot per stone,
      branch section labels, viewport rectangle, orange lantern
      icon; click-to-center (clamped). (Req 10)
- [x] 9. Keeper panel + legend + smoke: wire the panel to
      `createKeeper(model)` from Spec #2 (question in → answer
      verbatim), suggestion chips computed from the model (first
      ghost's death question, most-touched file's who-changed
      question, "oldest commit"); the in-app legend printing the
      visual bindings; the headless smoke test (recording stub 2D
      context over the shipped example + fixture models, no
      exceptions, draw-op floor); a README section on running the
      app (`python3 -m http.server` in `web/` or any static host).
      (Req 11, 12)
