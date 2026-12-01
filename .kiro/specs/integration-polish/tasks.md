# Tasks — Integration & Polish (Spec #4)

> Implementation order is top-to-bottom. Each task is one focused Kiro
> session prompt. Do not start a task before the previous one is committed.
>
> Authority: `DESIGN.md` (repo root, the validated prototype design) is
> the acceptance oracle — §6 and §2, plus §5 items 8–9. Where any spec
> file conflicts with it, `DESIGN.md` wins. Prototype code is a reference
> only — re-implement from the specs, do not copy it.
>
> Ordering: start this spec ONLY after Spec #3 (renderer) task 9 is
> committed — task 1 regenerates the shipped example from the FINAL HEAD.

- [x] 1. Regenerate the shipped example from the final HEAD: run the
      Spec #1 pipeline (`node tools/pipeline/generate.mjs . web/data/graveyard.json`,
      node at `~/.local/bin`, no `--max-commits` cap) on this repo at
      the final HEAD; confirm `meta.truncated` is false and the commit
      count matches `git rev-list --count HEAD`; run the pipeline a
      second time to a temp path and diff the outputs ignoring the
      `generated_at` line (must be identical — pure pipeline output,
      never hand-edited). Update `examples/README.md` with the new
      provenance (final HEAD hash, commit count, generation timestamp,
      exact regeneration command) and name the superseded provenance
      (old HEAD `715ece53cc85…`, 13 commits, 2026-11-29). Verify the
      regenerated model loads via the dataset toggle (no errors).
      (Req 1)
- [x] 2. Verify the README run instructions end-to-end: start
      `python3 -m http.server` in `web/`, `curl` the page and both
      dataset JSON files (all HTTP 200, both datasets valid JSON),
      confirm the served page DOM contains the replay controls,
      minimap canvas, keeper panel, and legend regions; fix ANY drift
      found in the README itself (wrong path, missing step, stale
      command) — never by weakening the check. Keep the existing
      accurate sections; do not add claims the app does not meet (no
      build step, no network beyond the dataset fetch, Keeper is
      local templates only). (Req 2)
- [x] 3. Dual-dataset smoke gate + final consistency sweep: run
      `web/src/smoke.test.mjs` over BOTH the regenerated shipped
      example and the fixture yard and record the per-dataset draw-op
      counts; run the full suite (`node --test
      tools/pipeline/*.test.mjs web/src/*.test.mjs`) to green; drive
      the pure helpers headlessly on both datasets
      (`replayVisibility` step 0 / final step, `mapBounds` +
      `clampCamera` round-trip, `epitaphFor` on merge/revert/root
      stones) with no exceptions; verify the in-app legend prints the
      `DESIGN.md` §6 bindings verbatim; verify the keeper panel
      answers the Spec #2 fixture ground truth on the fixture yard;
      run the grep checks from design.md (prototype leakage, external
      assets, network calls) and record the results. If the smoke
      gate fails on either dataset, fix the app code — never lower
      the floor or drop a dataset. (Req 3, 4, 5)
