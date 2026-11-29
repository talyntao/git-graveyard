# Design — Git Data Pipeline (Spec #1)

> Authority: this design mirrors the validated prototype in `DESIGN.md`
> (repo root). `DESIGN.md` is the acceptance oracle; where this file
> differs from it, `DESIGN.md` wins. Prototype code is a reference only
> and must NOT be copied.

## Architecture

Three pure stages plus a thin CLI shell, mirroring `tools/pipeline/`:

```
git CLI ──► parse.mjs ──► model.mjs ──► layout.mjs ──► graveyard.json
(raw text)  (records)     (semantics)   (x, y coords)
```

- `generate.mjs` — CLI: validates args, runs git, wires stages, writes
  JSON (2-space indent, keys in schema order, trailing newline).
- `parse.mjs` — `parseLog(text) → CommitRecord[]`, `parseNameStatus(text)
  → Map<hash, FileChange[]>`, `parseNumstat(text) → Map<hash, Map<path,
  {insertions, deletions}>>`. Uses `\x1e`/`\x1f` separators in the git
  format string so subjects/bodies can never corrupt record boundaries.
- `model.mjs` — records → `{ meta, tombstones, paths, ghosts }` without
  coordinates. Ghost detection: walk file lives in topo order; a file is
  a ghost iff its last-ever change is a deletion (equivalently: deleted
  at some point and absent from `git ls-tree -r --name-only HEAD`).
  Re-adding a path after death starts a new life. Renames continue the
  life under the new path. Merge arrivals never kill.
- `layout.mjs` — assigns coordinates per `DESIGN.md` §2: branch lanes +
  hash jitter (see requirements §5). No rows-of-8 grid.

## Git invocations (exact)

```bash
git -C <repo> log --all --topo-order --reverse --format=%H%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%s%x1e
git -C <repo> log --all --topo-order --reverse --name-status -M --format=commit:%H
git -C <repo> log --all --topo-order --reverse --numstat --format=commit:%H
git -C <repo> branch -a --format=%(refname:short)%09%(objectname)
git -C <repo> symbolic-ref --short HEAD            # may fail if detached
git -C <repo> ls-tree -r --name-only HEAD           # files alive today
git -C <repo> rev-list --all --count
git -C <repo> rev-parse HEAD
git -C <repo> diff-tree -r --no-commit-id --name-status -M <merge>^1 <merge>   # merge file fill-in, first parent -> merge
git -C <repo> diff-tree -r --no-commit-id --numstat <merge>^1 <merge>            # (separate call: one call with both flags interleaves the two formats)
```

`--all` so branch-only commits are not lost. Duplicate hashes across the
log calls are joined by hash. `--topo-order --reverse` gives parents
before children. Numstat is joined to name-status on the *new* path for
renames; binary files (`- -`) store 0/0. Note: `git branch --format`
does NOT expand `%x1f` (verified on git 2.43 — it stays literal), so
the branch listing uses `%09` (tab) as separator instead.

## Output schema (`graveyard.json`)

Exact field names and shape per `DESIGN.md` §1:

```jsonc
{
  "meta": {
    "repo": "/abs/path",
    "commit_count": 12,
    "repo_commit_total": 12,
    "truncated": false,
    "empty": false,
    "branches": ["feature", "main"],
    "authors": ["Ada Grave", "Bob Tomb"],
    "ghost_count": 4,
    "generated_at": "ISO-8601"
  },
  "tombstones": [
    { "hash": "<sha>", "short": "abc1234",
      "parents": ["<sha>"], "parent_count": 2, "is_merge": true,
      "author": "Ada Grave", "email": "ada@example.com",
      "date": "2026-11-28T...", "message": "commit subject",
      "files_changed": 3,
      "files": [{"path": "src/login.py", "status": "D",
                 "insertions": 0, "deletions": 12}],
      "insertions": 40, "deletions": 12,
      "lane": 0, "x": 123, "y": 456 }
  ],
  "paths": [
    { "name": "main", "tip": "<sha>", "tip_short": "abc1234",
      "lane": 0, "is_head": true }
  ],
  "ghosts": [
    { "path": "src/login.py",
      "born_commit": "<sha|null>", "born_date": "ISO|null",
      "died_commit": "<sha>", "died_date": "ISO",
      "died_by": "Ada Grave",
      "lifespan_days": 11.0, "lifespan_commits": 5,
      "how": "deleted",
      "x": 0, "y": 0 }
  ]
}
```

## Correctness properties (for PBT)

1. Parser never throws on arbitrary text input; malformed records are
   skipped, never half-emitted.
2. Every tombstone's `parents` ⊆ set of emitted hashes — no invented
   hashes. `parent_count` holds the true count.
3. Layout injectivity: `(x, y)` unique across tombstones.
4. Ghost soundness: every ghost path is absent from HEAD's tree.
5. Determinism: two runs on the same repo give identical `(hash, x, y)`
   triples (only `meta.generated_at` may differ).
6. Merge safety: no file arriving via a merge ever becomes a ghost.
7. Reincarnation: delete → re-add yields exactly one ghost for the
   earlier life, and the path is alive at HEAD.

## Error handling

- Not a repo → one-line stderr, exit 2, no partial output file (write to
  temp file, rename on success).
- Empty repo → valid empty graveyard, exit 0 (see requirements §1.3).
- git missing → one-line stderr, exit 1, no partial output file.

## What this spec deliberately excludes

- Function-level ghosts (file-level only; function granularity is a later
  spec if budget allows).
- Any rendering, walking, or Keeper logic — later specs consume this model.
- Remote fetching: the repo must already exist locally.
