# Design — Integration & Polish (Spec #4)

> Authority: this design mirrors the validated prototype in `DESIGN.md`
> (repo root), §6 (art direction) and §2 (layout contract), plus §5
> acceptance items 8–9. `DESIGN.md` is the acceptance oracle; where
> this file differs from it, `DESIGN.md` wins. Prototype code is a
> reference only and must NOT be copied.

## Architecture

No new modules. This spec is a verification pass over the three built
specs, in this order:

```text
final HEAD (renderer task 9 committed)
  ├── task 1: pipeline ──► web/data/graveyard.json (regenerated)
  │              └── examples/README.md (provenance updated)
  ├── task 2: python3 -m http.server in web/ ──► curl checks ──► README fixes
  └── task 3: smoke.test.mjs over BOTH datasets ──► consistency sweep ──► full suite
```

- **Regeneration procedure (task 1):** from the repo root at the
  final HEAD, run `node tools/pipeline/generate.mjs . web/data/graveyard.json`
  (node at `~/.local/bin`). Confirm `meta.truncated` is false and the
  commit count matches `git rev-list --count HEAD`. Run the pipeline a
  second time to a temp path and `diff` the two outputs ignoring the
  `generated_at` line — they must be identical. Then update
  `examples/README.md`: new HEAD hash, new commit count, new
  generation timestamp, the exact command, and a line naming the
  superseded provenance (old HEAD `715ece53cc85…`, 13 commits,
  2026-11-29).
- **Run-instruction verification (task 2):** `cd web && python3 -m
  http.server <port>` in the background; `curl -s -o /dev/null -w
  "%{http_code}"` the page, `data/graveyard.json`, and
  `data/fixture-graveyard.json` (all 200); `curl -s` the page and
  grep for `replay-play`, `minimap`, `keeper-panel`, `legend`; `node
  -e` a JSON parse of both datasets. Any README drift is fixed in
  the README itself — never by weakening the check.
- **Smoke gate + sweep (task 3):** run `node --test
  web/src/smoke.test.mjs` and record the per-dataset draw-op counts
  from its output; run the full suite; run the grep checks below;
  drive the pure helpers headlessly on both datasets
  (`replayVisibility` at step 0 / final step, `mapBounds` +
  `clampCamera` round-trip, `epitaphFor` on a merge/revert/root
  stone) and confirm no exceptions.

## Grep checks (task 3, recorded in the completion note)

- Prototype leakage: `grep -rn "demo.html\|prototype" web/ tools/
  README.md examples/ .kiro/specs/integration-polish/ --include="*.js"
  --include="*.html" --include="*.css" --include="*.md"` — expect no
  hits outside this spec's own requirement text (which names the
  prototype only to forbid it).
- External assets: `grep -rEn "https?://" web/index.html
  web/styles.css web/src/*.js` — expect no hits except in comments.
- Network calls: `grep -rn "fetch(" web/src/*.js` — expect only the
  dataset fetch in `main.js`.

## Error handling

- Pipeline regeneration failing (non-git path, dirty tree, truncated
  output) → stop, report the exact error, do NOT hand-write or
  hand-edit the JSON to work around it.
- Static-server verification failing (port busy, 404, invalid JSON)
  → fix the app/README cause, never skip the check.
- Smoke gate failing on either dataset → fix the app code, never
  lower the draw-op floor or drop a dataset from the gate.

## What this spec deliberately excludes

- Any new feature, visual change, or behaviour change in the app —
  fixes only where a check proves something is broken.
- Rewriting Spec #1–#3 specs or tests (their own tasks own them).
- Submission itself (Devpost form, video) — this spec only delivers
  the clean, verified submission-candidate HEAD.
