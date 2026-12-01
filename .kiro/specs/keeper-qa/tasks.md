# Tasks — Keeper Q&A (Spec #2)

> Implementation order is top-to-bottom. Each task is one focused Kiro
> session prompt. Do not start a task before the previous one is committed.
>
> Authority: `DESIGN.md` (repo root, the validated prototype design) is
> the acceptance oracle — §3 and §5.7. Where any spec file conflicts
> with it, `DESIGN.md` wins. Prototype code is a reference only —
> re-implement from the specs, do not copy it.

- [x] 1. Scaffold `web/src/keeper.js`: root `package.json`
      (`"type": "module"`, no deps); `createKeeper(model)` with
      `answer()` / `capabilities()`; the empty-yard answer; the
      fallback answer interpolating the capability list; a router
      skeleton with the intent table from design.md (handlers may be
      stubs that fall through to fallback). Unit tests: totality
      (gibberish/empty input → fallback), empty model → empty-yard
      answer, determinism (same question twice → same string).
      (Req 1, 2.2, 2.3, 7)
- [x] 2. Entity resolution + death/burial intents: token extraction
      (quoted span, else verb-phrase remainder), `resolveGhost`
      (exact > basename > substring-longest, path-ascending ties),
      when-did-die and who-buried handlers with literal facts
      (death date, burier, birth + lifespan when known, short hash of
      the deleting commit), null-birth phrasing, and the not-a-ghost
      answer. Unit tests on a hand-built mini model covering:
      exact/basename/substring precedence, unknown path, still-living
      path, null-birth ghost. (Req 2.1a–b, 3, 4)
- [x] 3. Activity intents: who-changed-most (per-author tombstone
      counts over `files[]` path-fragment matches, name-ascending
      tie-break, no-match answer) and most-active-author (tombstone
      histogram). Unit tests: fragment counting, tie-break,
      fragment with no matches. (Req 2.1c, 2.1g, 5)
- [x] 4. Superlatives, counts, and the fixture acceptance suite:
      oldest/newest commit (date min/max, topo tie-break), died-young
      top-5 (known lifespans only, unknown-age note), how-many
      commits/ghosts/branches, branch list. Then the end-to-end
      suite: build the fixture repo with
      `tools/fixtures/make-fixture.sh` into a temp dir, run
      `tools/pipeline/generate.mjs` on it, load the model, and assert
      the binding ground truth in requirements.md ("when did
      src/login.py die?" → 2024-01-12 + Bob Tomb + 11 days; "who
      changed src/main.py most?" → Ada Grave; oldest commit →
      2024-01-01 init; died-young order phoenix/temp/legacy/login;
      counts 12/4/2; an unrecognized question → fallback).
      (Req 2.1d–f, 6, and `DESIGN.md` §5.7)
