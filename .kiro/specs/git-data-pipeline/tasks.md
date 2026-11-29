# Tasks — Git Data Pipeline (Spec #1)

> Implementation order is top-to-bottom. Each task is one focused Kiro
> session prompt. Do not start a task before the previous one is committed.

- [ ] 1. Scaffold `tools/pipeline/` with `generate.mjs` CLI skeleton:
      arg parsing (`<repoPath> <outPath> [--max-commits N]`), repo/empty
      validation, temp-file-then-rename write. (Req 1.2, 1.3, 6.x errors)
- [ ] 2. Implement `parse.mjs`: `parseLog` + `parseNameStatus` with
      `\x1e`/`\x1f` separators; unit tests incl. multi-line bodies,
      empty subjects, merge parents. (Req 1.1, 1.4, 2.x)
- [ ] 3. Implement `model.mjs` tombstones + paths: fields per design
      schema, newest-first order, `isMerge`, default-branch marking.
      (Req 2, 3)
- [ ] 4. Implement ghost detection in `model.mjs`: last-change-is-deletion
      rule vs HEAD tree, born/died/killer fields, 200 cap + flag. (Req 4)
- [ ] 5. Implement `layout.mjs`: chronological rows of 8, merge gap,
      ghost offsets, bounds, injectivity test. (Req 5)
- [ ] 6. Truncation (`maxCommits`, root commit always kept) + meta fields
      (`repoName`, `generatedFrom`, `commitCount`, `schemaVersion`).
      (Req 6.2, 6.3)
- [ ] 7. Fixture repo script (`tools/fixtures/make-fixture.sh`): known
      history with a branch, a merge, and a file deletion; end-to-end
      test asserting the full expected model. (All reqs)
- [ ] 8. PBT suite for parser + layout properties listed in design.md.
- [ ] 9. Generate the shipped example: run the pipeline on the chosen
      example repository, write `web/data/graveyard.json`, document
      provenance in `examples/README.md`. (Req 6.4 timing check here too)
- [ ] 10. README section: how to generate a graveyard from any local repo.
