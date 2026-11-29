# Requirements — Git Data Pipeline (Spec #1)

> Authority note (added 2026-11-29): the validated prototype design in
> `DESIGN.md` (repo root) is the acceptance oracle for this spec. Where
> this file, `design.md`, or `tasks.md` conflicts with `DESIGN.md`, the
> prototype design wins. The prototype itself (`pipeline.py`) is a
> reference only — its code must NOT be copied into this repo; Kiro
> re-implements from these specs.

## Introduction

The pipeline converts a git repository's history into a single JSON
"graveyard model" that the static web app renders. It is the foundation of
Git Graveyard: no model, no graveyard. It runs offline, shells out to the
`git` CLI, and produces deterministic output.

## Glossary

- **Tombstone**: one commit rendered as one gravestone.
- **Path**: one branch rendered as a walkway.
- **Ghost**: a file that was deleted at some commit and never re-added
  afterwards.
- **Model**: the `graveyard.json` document (schema in `design.md`, which
  mirrors `DESIGN.md` §1).

## Requirements

### Requirement 1: Read a repository's commit history

**User story:** As the pipeline operator, I want to point the tool at any
local git repository so that its full history becomes model data.

#### Acceptance Criteria

1. WHEN the operator runs `node tools/pipeline/generate.mjs <repoPath> <outPath>`
   THEN the system SHALL invoke `git -C <repoPath> log` with a machine-readable
   format capturing, per commit: full hash, parent hashes, author name,
   author email, author date (ISO 8601), and subject line. Log order SHALL
   be `--all --topo-order --reverse` (parents before children, oldest first).
2. IF `<repoPath>` is not a git repository THEN the system SHALL exit
   **2** with a one-line error naming the path, and SHALL NOT write an
   output file.
3. WHEN a repository has zero commits THEN the system SHALL exit **0** and
   write a valid empty graveyard (`meta.empty: true`, zeroed meta,
   empty arrays) instead of crashing.
4. THE SYSTEM SHALL also capture, per commit, the list of files changed
   with their change type (added / modified / deleted / renamed /
   copied / type-changed), using `git log --name-status -M`, and per-file
   line counts using `--numstat` (binary files report 0/0), joined on the
   *new* path for renames.
5. Merge commits SHALL have their file lists filled via `diff-tree`
   against the first parent, diffing FIRST PARENT -> MERGE
   (`diff-tree <merge>^1 <merge>`, two separate calls for --name-status
   and --numstat). The reversed order reports the branch files as
   DELETED and manufactures a phantom ghost — the DESIGN.md §4.1 trap;
   an "A" event at a merge for an already-live path is an arrival,
   never a death (see `DESIGN.md` §4.1).

### Requirement 2: Tombstones

**User story:** As a visitor, I want every commit to be a tombstone with a
readable epitaph and life story.

#### Acceptance Criteria

1. THE SYSTEM SHALL emit one tombstone per commit containing (exact field
   names per `DESIGN.md` §1): `hash` (full), `short` (7 chars),
   `parents` (only parents present in the emitted set), `parent_count`
   (true parent count), `is_merge` (true iff more than one parent),
   `author`, `email`, `date` (ISO 8601 author date), `message` (commit
   subject line), `files_changed` (count), `files` (array of
   `{path, status, insertions, deletions}`), `insertions` and `deletions`
   (commit totals), `lane`, `x`, `y`.
2. WHERE a commit subject is empty THE SYSTEM SHALL use the message
   `"(no message)"`.
3. THE SYSTEM SHALL order tombstones in topo order, oldest first (the
   layout index order of `DESIGN.md` §2).

### Requirement 3: Paths (branches)

**User story:** As a visitor, I want branches to appear as paths so the
graveyard's shape reflects how the work actually flowed.

#### Acceptance Criteria

1. THE SYSTEM SHALL emit one path per branch reported by
   `git branch -a --format=...`, containing: `name`, `tip` (full hash),
   `tip_short` (7 chars), `lane`, and `is_head` (true for the HEAD
   branch).
2. THE SYSTEM SHALL mark the repository's default branch (HEAD target)
   with `is_head: true`; exactly one path SHALL have `is_head: true`
   when HEAD is attached.

### Requirement 4: Ghosts (deleted files)

**User story:** As a visitor, I want deleted files to haunt the graveyard
so I can discover what used to exist.

#### Acceptance Criteria

1. WHEN a file is deleted in some commit AND is not present in the tree at
   HEAD THEN the system SHALL emit one ghost for it containing:
   `path`, `born_commit` (first commit that added it, or null if its
   birth was never observed), `born_date` (or null), `died_commit` (the
   deleting commit's hash), `died_date`, `died_by` (author of the
   deleting commit), `lifespan_days` (float, or null if birth unknown),
   `lifespan_commits` (topo-index distance, or null), `how`
   (`deleted` | `replaced`), `x`, `y` (death stone's position + (46, −30)).
2. IF a file was deleted and later re-added and still exists at HEAD THEN
   the system SHALL NOT emit a ghost for it; the delete → re-add pair
   SHALL produce exactly one ghost for the earlier life.
3. Renames are continuations, not deaths: a file's life (and birth date)
   carries to the new path under `-M` detection.
4. A file arriving via a merge SHALL NEVER produce a ghost.
5. THE SYSTEM SHALL NOT cap the ghost count (no 200 cap; the prototype
   design carries no cap).
6. A deletion that surfaces AGAIN at a merge commit (the merge's
   diff-tree vs its first parent re-lists a deletion made on the merged
   branch) SHALL NOT create a second ghost: the life was already closed
   by the branch commit's deletion. One file life = one ghost. (The
   validated prototype double-counts this edge — two ghosts for one
   file — and this spec deliberately diverges from it; verified
   2026-11-29 on a branch-delete-then-merge repo.)

### Requirement 5: Layout coordinates

**User story:** As the renderer, I want every tombstone pre-positioned so
I can paint without thinking.

#### Acceptance Criteria

1. THE SYSTEM SHALL assign coordinates per `DESIGN.md` §2 (authoritative,
   NOT rows-of-8): order is `git log --all --topo-order --reverse`;
   the HEAD branch's first-parent chain is lane 0, each other branch
   (name order) claims the next lane for its first-parent chain, and
   commits on no surviving branch's chain inherit the lane of their
   first child (hash order) that has one, else a fresh lane;
   `x = lane × 170 + jitter(hash, ±18)`, `y = (n−1−i) × 110 +
   jitter(hash, ±22)` with hash-derived jitter, oldest at the bottom,
   newest at the top.
2. THE SYSTEM SHALL assign each ghost the coordinates of its `died_commit`
   tombstone, offset by (46, −30).
3. THE SYSTEM SHALL guarantee no two tombstones share the same `(x, y)`.
4. THE SYSTEM SHALL guarantee determinism: the same repo state yields
   identical `(hash, x, y)` triples across runs.

### Requirement 6: Determinism and scale guardrails

#### Acceptance Criteria

1. WHEN the pipeline runs twice on the same repository state THEN the two
   outputs SHALL be identical except for `meta.generated_at` (a
   generation timestamp, which is allowed to differ).
2. WHEN a repository has more than `maxCommits` commits (CLI flag,
   default **2000**) THEN the system SHALL keep the most recent
   `maxCommits` commits in topo order and SHALL set `truncated: true`
   in the model. Parents outside the window are dropped from
   `parents[]` (true count kept in `parent_count`); files whose birth
   fell outside the window produce ghosts with null birth/lifespan.
3. THE SYSTEM SHALL record in the model a `meta` object with: `repo`
   (absolute path as given), `commit_count` (tombstones emitted),
   `repo_commit_total` (`git rev-list --all --count`), `truncated`,
   `empty`, `branches` (names), `authors` (sorted), `ghost_count`, and
   `generated_at` (ISO 8601).
4. THE SYSTEM SHALL complete a 400-commit repository in under 5 seconds
   on the build node (i5-6500 class hardware).
5. Bare repos are accepted; a non-git path exits 2 (see Req 1.2).
