# Requirements — Git Data Pipeline (Spec #1)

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
- **Model**: the `graveyard.json` document (schema in `design.md`).

## Requirements

### Requirement 1: Read a repository's commit history

**User story:** As the pipeline operator, I want to point the tool at any
local git repository so that its full history becomes model data.

#### Acceptance Criteria

1. WHEN the operator runs `node tools/pipeline/generate.mjs <repoPath> <outPath>`
   THEN the system SHALL invoke `git -C <repoPath> log` with a machine-readable
   format capturing, per commit: full hash, parent hashes, author name,
   author date (ISO 8601), subject line, and body.
2. IF `<repoPath>` is not a git repository THEN the system SHALL exit
   non-zero with a one-line error naming the path, and SHALL NOT write an
   output file.
3. WHEN a repository has zero commits THEN the system SHALL exit non-zero
   with a clear "empty repository" error.
4. THE SYSTEM SHALL also capture, per commit, the list of files changed
   with their change type (added / modified / deleted / renamed), using
   `git log --name-status`.

### Requirement 2: Tombstones

**User story:** As a visitor, I want every commit to be a tombstone with a
readable epitaph and life story.

#### Acceptance Criteria

1. THE SYSTEM SHALL emit one tombstone per commit containing: `id` (full
   hash), `shortId` (7 chars), `epitaph` (commit subject, trimmed, max 120
   chars), `message` (full body, may be empty), `author`, `date`,
   `parents` (array of hashes), `filesChanged` (count), and
   `isMerge` (true iff more than one parent).
2. WHERE a commit subject is empty THE SYSTEM SHALL use the epitaph
   `"(no message)"`.
3. THE SYSTEM SHALL order tombstones newest-first in the output array.

### Requirement 3: Paths (branches)

**User story:** As a visitor, I want branches to appear as paths so the
graveyard's shape reflects how the work actually flowed.

#### Acceptance Criteria

1. THE SYSTEM SHALL emit one path per branch reported by
   `git branch -a --format=...`, containing: `name`, and `tipCommit`
   (hash the branch points at).
2. THE SYSTEM SHALL mark the repository's default branch (HEAD target)
   with `isMain: true`; exactly one path SHALL have `isMain: true` when
   HEAD is attached.

### Requirement 4: Ghosts (deleted files)

**User story:** As a visitor, I want deleted files to haunt the graveyard
so I can discover what used to exist.

#### Acceptance Criteria

1. WHEN a file is deleted in some commit AND is not present in the tree at
   HEAD THEN the system SHALL emit one ghost for it containing: `path`,
   `bornCommit` (first commit that added it, if discoverable), `diedCommit`
   (the deleting commit's hash), `diedDate`, and `killer` (author of the
   deleting commit).
2. IF a file was deleted and later re-added and still exists at HEAD THEN
   the system SHALL NOT emit a ghost for it.
3. THE SYSTEM SHALL cap ghosts at 200, keeping the most recently died;
   WHEN capped, the model SHALL record `ghostsTruncated: true`.

### Requirement 5: Layout coordinates

**User story:** As the renderer, I want every tombstone pre-positioned so
I can paint without thinking.

#### Acceptance Criteria

1. THE SYSTEM SHALL assign each tombstone integer grid coordinates
   `(x, y)`: commits laid out in chronological order (oldest at the
   entrance, i.e. smallest y), in rows of 8, with merge commits offset by
   one extra column gap after them.
2. THE SYSTEM SHALL assign each ghost the coordinates of its `diedCommit`
   tombstone, offset by (0.5, -0.5).
3. THE SYSTEM SHALL include `bounds: { width, height }` covering all
   assigned coordinates plus a margin of 2 cells.
4. THE SYSTEM SHALL guarantee no two tombstones share the same `(x, y)`.

### Requirement 6: Determinism and scale guardrails

#### Acceptance Criteria

1. WHEN the pipeline runs twice on the same repository state THEN the two
   outputs SHALL be byte-identical.
2. WHEN a repository has more than `maxCommits` commits (CLI flag,
   default 400) THEN the system SHALL keep the newest `maxCommits - 1`
   plus the root commit, and SHALL set `truncated: true` in the model.
3. THE SYSTEM SHALL record in the model: `repoName` (basename of the
   path), `generatedFrom` (HEAD hash), `commitCount`, and
   `schemaVersion: 1`.
4. THE SYSTEM SHALL complete a 400-commit repository in under 5 seconds
   on the build node (i5-6500 class hardware).
