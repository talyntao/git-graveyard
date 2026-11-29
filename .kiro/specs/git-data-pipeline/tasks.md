# Tasks — Git Data Pipeline (Spec #1)

> Implementation order is top-to-bottom. Each task is one focused Kiro
> session prompt. Do not start a task before the previous one is committed.
>
> Authority: `DESIGN.md` (repo root, the validated prototype design) is
> the acceptance oracle. Where any spec file conflicts with it, `DESIGN.md`
> wins. Prototype code is a reference only — re-implement from the specs,
> do not copy it.

- [ ] 1. Scaffold `tools/pipeline/` with `generate.mjs` CLI skeleton:
      arg parsing (`<repoPath> <outPath> [--max-commits N]`, default
      2000), repo/empty validation (non-git → exit 2; empty repo →
      valid empty graveyard, exit 0), temp-file-then-rename write.
      (Req 1.2, 1.3, 6.x errors)
- [ ] 2. Implement `parse.mjs`: `parseLog` + `parseNameStatus` +
      `parseNumstat` with `\x1e`/`\x1f` separators; `--topo-order
      --reverse`; unit tests incl. multi-line bodies, empty subjects,
      merge parents, renames joined on new path, binary 0/0.
      (Req 1.1, 1.4, 1.5, 2.x)
- [ ] 3. Implement `model.mjs` tombstones + paths: exact fields per
      `DESIGN.md` §1 (`hash`, `short`, `parents`, `parent_count`,
      `is_merge`, `author`, `email`, `date`, `message`, `files_changed`,
      `files[]`, `insertions`, `deletions`, `lane`, `x`, `y`; paths
      `name`, `tip`, `tip_short`, `lane`, `is_head`), topo order
      oldest-first. (Req 2, 3)
- [ ] 4. Implement ghost detection in `model.mjs`: file-life walk in
      topo order; last-change-is-deletion vs HEAD tree; `born_commit`,
      `born_date`, `died_commit`, `died_date`, `died_by`,
      `lifespan_days`, `lifespan_commits`, `how` (`deleted` |
      `replaced`); renames continue the life; merge arrivals never
      kill; delete → re-add = exactly one ghost; unknown birth → null
      birth/lifespan fields, never dropped. NO ghost cap. (Req 4)
- [ ] 5. Implement `layout.mjs` per `DESIGN.md` §2 (NOT rows-of-8):
      HEAD first-parent chain = lane 0, other branches (name order)
      next lanes, orphan commits inherit first child's lane (hash
      order) else fresh lane; `x = lane × 170 + jitter(hash, ±18)`,
      `y = (n−1−i) × 110 + jitter(hash, ±22)`; ghosts at death stone
      + (46, −30); determinism + injectivity tests. (Req 5)
- [ ] 6. Truncation (`--max-commits`, default 2000, keep most recent N
      in topo order) + `meta` fields per `DESIGN.md` §1 (`repo`,
      `commit_count`, `repo_commit_total`, `truncated`, `empty`,
      `branches`, `authors`, `ghost_count`, `generated_at`).
      (Req 6.2, 6.3)
- [ ] 7. Fixture repo script (`tools/fixtures/make-fixture.sh`): known
      history with a branch, a merge, and a file deletion; end-to-end
      test asserting the full expected model — the `DESIGN.md` §5
      acceptance #2 case (12 commits, main+feature, one merge:
      exactly 4 ghosts with lifespans 1, 2, 4, 11 days; the merge
      tombstone has 2 parents; ≥2 lanes used). (All reqs)
- [ ] 8. PBT suite for parser + layout properties listed in design.md.
- [ ] 9. Generate the shipped example: run the pipeline on the chosen
      example repository, write `web/data/graveyard.json`, document
      provenance in `examples/README.md`. (Req 6.4 timing check here too)
- [ ] 10. README section: how to generate a graveyard from any local repo.
