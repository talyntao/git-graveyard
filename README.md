# Git Graveyard

**Kiroween 2026, Frankenstein category** — git history × 2D graveyard walk × keeper Q&A.

Explore a repository's version history as a walkable 2D graveyard where every commit is a tombstone, branches are winding paths, and deleted code haunts the spot where it died. The graveyard keeper answers questions about your dead code—**locally, with no external LLM or network calls**.

## Generate a graveyard

**Prerequisites:** Node.js >= 18 and git on PATH. No other dependencies.

**Command:**

```bash
node tools/pipeline/generate.mjs <repoPath> <outPath> [--max-commits N]
```

- `repoPath` — path to a local git repository
- `outPath` — output `graveyard.json` path
- `--max-commits N` — cap history at N commits (default 2000, most recent kept)
  - `truncated: true` when capped
  - Parents outside the window are dropped from `parents[]` (true count in `parent_count`)

**Produces** `graveyard.json` with:
- `meta` — repo info, commit counts, branch list, author list, ghost count, generation timestamp
- `tombstones` — one per commit (hash, author, date, message, files, layout coords)
- `paths` — one per branch (name, tip, lane)
- `ghosts` — one per deleted file life (birth/death commit, author, lifespan, coords)

**Error behavior:**
- Non-git path → exit 2 with one-line error, no output file
- Empty repo → writes valid empty graveyard, exits 0

**Shipped example:** `web/data/graveyard.json` (generated from this repo; see `examples/README.md` for provenance and regeneration command).

**Determinism:** Same repo state yields identical `(hash, x, y)` triples and identical model, except `meta.generated_at`.

## Run tests

```bash
node --test tools/pipeline/*.test.mjs
```

**Fixture repo:** Create a test repo with branches, merges, and deletions:

```bash
bash tools/fixtures/make-fixture.sh [dir]
```

See `.kiro/specs/git-data-pipeline/` for full specs and task list.
