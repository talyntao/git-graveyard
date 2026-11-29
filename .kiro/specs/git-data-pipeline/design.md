# Design — Git Data Pipeline (Spec #1)

## Architecture

Three pure stages plus a thin CLI shell, mirroring `tools/pipeline/`:

```
git CLI ──► parse.mjs ──► model.mjs ──► layout.mjs ──► graveyard.json
(raw text)  (records)     (semantics)   (x, y coords)
```

- `generate.mjs` — CLI: validates args, runs git, wires stages, writes
  JSON (2-space indent, keys in schema order, trailing newline).
- `parse.mjs` — `parseLog(text) → CommitRecord[]`, `parseNameStatus(text)
  → Map<hash, FileChange[]>`. Uses `\x1e`/`\x1f` separators in the git
  format string so subjects/bodies can never corrupt record boundaries.
- `model.mjs` — records → `{ tombstones, paths, ghosts, meta }` without
  coordinates. Ghost detection: walk file histories; a file is a ghost iff
  its last-ever change is a deletion (equivalently: deleted at some point
  and absent from `git ls-tree -r --name-only HEAD`).
- `layout.mjs` — assigns coordinates per requirements §5: chronological
  rows of 8 (oldest first from the entrance at bottom), merges push the
  next stone one column further; ghost position = diedCommit stone + offset.

## Git invocations (exact)

```bash
git -C <repo> log --all --format=%H%x1f%P%x1f%an%x1f%aI%x1f%s%x1f%b%x1e
git -C <repo> log --all --name-status --format=commit:%H
git -C <repo> branch -a --format=%(refname:short)%x1f%(objectname)
git -C <repo> symbolic-ref --short HEAD            # may fail if detached
git -C <repo> ls-tree -r --name-only HEAD           # files alive today
git -C <repo> rev-parse HEAD
```

`--all` so branch-only commits are not lost. Duplicate hashes across the
two log calls are joined by hash.

## Output schema (`graveyard.json`, schemaVersion 1)

```jsonc
{
  "schemaVersion": 1,
  "repoName": "litpatrol",
  "generatedFrom": "<HEAD hash>",
  "commitCount": 123,
  "truncated": false,
  "ghostsTruncated": false,
  "bounds": { "width": 12, "height": 34 },
  "tombstones": [
    { "id": "<hash>", "shortId": "abc1234", "epitaph": "fix: ...",
      "message": "...", "author": "Talyn Tao", "date": "2026-11-28T...",
      "parents": ["<hash>"], "filesChanged": 3, "isMerge": false,
      "x": 4, "y": 17 }
  ],
  "paths": [
    { "name": "main", "tipCommit": "<hash>", "isMain": true }
  ],
  "ghosts": [
    { "path": "src/old_auth.ts", "bornCommit": "<hash|null>",
      "diedCommit": "<hash>", "diedDate": "2026-…", "killer": "Talyn Tao",
      "x": 4.5, "y": 16.5 }
  ]
}
```

## Correctness properties (for PBT)

1. Parser never throws on arbitrary text input; malformed records are
   skipped, never half-emitted.
2. Every tombstone's `parents` ⊆ set of emitted ids ∪ {hashes cut by
   truncation} — no invented hashes.
3. Layout injectivity: `(x, y)` unique across tombstones.
4. Ghost soundness: every ghost path is absent from HEAD's tree.
5. Determinism: `generate(repo) === generate(repo)` byte-for-byte.

## Error handling

- Not a repo / empty repo / git missing → one-line stderr, exit 1, no
  partial output file (write to temp file, rename on success).

## What this spec deliberately excludes

- Function-level ghosts (file-level only; function granularity is a later
  spec if budget allows).
- Any rendering, walking, or Keeper logic — later specs consume this model.
- Remote fetching: the repo must already exist locally.
