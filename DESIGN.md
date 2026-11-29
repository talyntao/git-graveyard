# Git Graveyard — Design (validated by prototype, 2026-11-28)

Status: **design reference / test oracle only.** The prototype in this
directory was built on Muse compute to validate the design end-to-end.
It will NOT be submitted, and its code will NOT be transplanted into the
contest entry. The Kiro build re-implements from the specs derived from
this document.

Contest frame (locked): **Kiroween 2026, Frankenstein category** — git
history × 2D graveyard walk × keeper Q&A. Cut spec: keeper answers are
LOCAL template/rule-based (no external LLM); single map, limited scroll;
example data pre-generated and shipped with the app.

Prototype validation: 25/25 end-to-end checks pass
(`test_prototype.py`), including git ground-truth count matches on a
synthetic repo with branches/merges/deletions and on a real local repo.

---

## 1. Data model — `graveyard.json`

Produced by the pipeline from a git repo path. Three arrays + meta.

```jsonc
{
  "meta": {
    "repo": "/abs/path",
    "commit_count": 12,          // tombstones actually emitted
    "repo_commit_total": 12,     // git rev-list --all --count
    "truncated": false,          // true when --max-commits cut history
    "empty": false,
    "branches": ["feature", "main"],
    "authors": ["Ada Grave", "Bob Tomb"],
    "ghost_count": 4,
    "generated_at": "ISO-8601"
  },
  "tombstones": [ /* one per commit */ {
    "hash": "full sha", "short": "7 chars",
    "parents": ["only parents present in the emitted set"],
    "parent_count": 2,           // true parent count (may exceed parents[])
    "is_merge": true,
    "author": "Ada Grave", "email": "ada@example.com",
    "date": "ISO-8601 author date",
    "message": "commit subject line",
    "files_changed": 3,
    "files": [{"path": "src/login.py", "status": "D",
               "insertions": 0, "deletions": 12}],
    "insertions": 40, "deletions": 12,   // commit totals
    "lane": 0, "x": 123, "y": 456       // layout, see §2
  }],
  "paths": [ /* branch structure */ {
    "name": "main", "tip": "full sha", "tip_short": "7 chars",
    "lane": 0, "is_head": true
  }],
  "ghosts": [ /* one per file life that ended in deletion */ {
    "path": "src/login.py",
    "born_commit": "sha | null", "born_date": "ISO | null",
    "died_commit": "sha", "died_date": "ISO",
    "died_by": "author of the deleting commit",
    "lifespan_days": 11.0,               // float, null if birth unknown
    "lifespan_commits": 5,               // topo-index distance, or null
    "how": "deleted | replaced",
    "x": 0, "y": 0                       // floats near the death stone
  }]
}
```

Rules that matter:

- **File status letters** come from `git log --name-status -M`
  (A/M/D/R/C/T); line counts from `--numstat`, joined on the *new* path
  for renames. Binary files report 0/0.
- **A file life** = (add … delete) interval tracked in topological
  order. Re-adding a path after death starts a *new* life (the prototype
  test repo's `phoenix.py` dies once and lives again — exactly one
  ghost). A file still alive at HEAD is not a ghost.
- **Ghost with unknown birth** (`born_commit: null`): the file was
  deleted but its add was never observed (born before the walked
  window, or its history was truncated). Renderers and the keeper must
  tolerate null lifespans.

## 2. Layout algorithm (validated)

Deterministic — same repo ⇒ same coordinates, byte-for-byte across runs
(asserted by the test suite).

1. **Order**: `git log --all --topo-order --reverse` (parents before
   children). Index `i` = position in that order.
2. **Lanes**: the HEAD branch's first-parent chain is lane 0. Each other
   branch (name order) claims the next lane for its first-parent chain.
   Commits on no surviving branch's chain (e.g. from deleted branches)
   inherit the lane of their first child (hash order) that has one,
   else a fresh lane.
3. **Coordinates**: `x = lane × 170 + jitter(hash, ±18)`,
   `y = (n−1−i) × 110 + jitter(hash, ±22)` — oldest at the bottom,
   newest at the top. Jitter derives from hash bytes, so the yard looks
   organic but never changes between runs.
4. **Ghosts** float at their death stone's position + (46, −30).
5. **Paths** in the renderer connect each tombstone to its present
   parents (dashed gravel lines in the prototype).

Known limitation, accepted for the cut spec: a long linear history
becomes a tall single-lane strip. The art direction (§6) governs how
the final renderer relaxes rows visually; the *data* contract above is
what specs should encode.

## 3. Keeper Q&A (local, rule-based — no LLM)

Reference behavior in `keeper.py`. Pattern router over the question
text (case-insensitive regex), answers computed from `graveyard.json`:

| Question shape | Answer source |
|---|---|
| `when did <path> die/died/perish`, `when was <path> deleted/removed/killed` | ghost lookup → born/died dates, lifespan, burier |
| `who buried/killed/deleted/removed <path>` | ghost `died_by` |
| `who changed/touched/edited <path or module> most` | count tombstones touching a path fragment, per author |
| `oldest/first/earliest commit`, `newest/latest/last commit` | min/max author date |
| `died young / short-lived / shortest-lived` | ghosts sorted by `lifespan_days` asc, top 5 |
| `how many commits/ghosts/branches` | meta counts / paths list |
| `most active author`, `who committed the most` | author histogram over tombstones |
| anything else | fallback listing what the keeper *can* answer |

Entity resolution for `<path>`: exact path match > basename match >
substring match (longest fragment wins). "Module" questions resolve by
path substring (e.g. "login" matches `src/login.py`). Answers carry
light graveyard flavor but the facts (dates, authors, hashes) are
always literal data. The keeper must never invent a grave: unknown
paths get "it still walks among the living, or died before my memory
begins."

## 4. Edge cases found during validation

1. **Merge commits (the big one).** `git log --numstat/--name-status`
   silently skips merge diffs. Worse, diffing a merge against its first
   parent re-lists branch files as "added" — the prototype initially
   manufactured a phantom ghost for `src/feature.py` this way. Rules:
   (a) fill merge file lists via `diff-tree` vs first parent;
   (b) an "A" event at a merge for an already-live path is an arrival,
   never a death. Both rules are encoded in the test suite.
2. **Empty repo** (no commits): pipeline emits a valid empty
   graveyard (`empty: true`, zeroed meta incl. `ghost_count`) instead
   of crashing; keeper answers "this yard is empty."
3. **Huge repos — cap behavior.** `--max-commits N` (default 2000)
   keeps the *most recent* N commits in topo order and sets
   `truncated: true`. Consequences specs must own: parents outside the
   window are dropped from `parents[]` (true count kept in
   `parent_count`), and files whose birth fell outside the window
   produce ghosts with null birth/lifespan.
4. **Renames** are continuations, not deaths: `-M` detection, the
   file's life (and birth date) carries to the new path.
5. **Reincarnation**: delete → re-add of the same path = two lives,
   one ghost. Verified by test.
6. **Death without observed birth** (shallow clones, truncated
   windows): ghost recorded with null birth fields — never dropped.
7. **Binary files**: numstat reports `- -`; stored as 0/0 insertions/
   deletions.
8. **Deleted branches**: their commits still appear (`--all` walks all
   refs that remain; truly unreferenced commits are out of scope for
   the cut spec — and are the joke-tier "gc'd ghosts" in §6 if ever
   added).
9. **Non-git path**: pipeline exits 2 with a clear error; bare repos
   are accepted.

## 5. Acceptance tests the Kiro specs should encode

Each maps to a passing prototype check in `test_prototype.py`:

1. Given any repo, `tombstones.length == git rev-list --all --count`
   (or `== max_commits` with `truncated: true` when capped).
2. Given the synthetic test repo spec (12 commits, main+feature, one
   merge): exactly 4 ghosts with lifespans 1, 2, 4, 11 days; the merge
   tombstone has 2 parents; ≥2 lanes used.
3. A file arriving via a merge never produces a ghost.
4. A deleted-then-re-added file produces exactly one ghost and is
   alive at HEAD.
5. Running the pipeline twice yields identical (hash, x, y) triples.
6. Empty repo → valid empty graveyard JSON, no exception.
7. Keeper: "when did src/login.py die?" names the true death date and
   burier; "who changed src/main.py most?" names the true top author;
   "oldest commit" returns the root commit; an unrecognized question
   returns the capability fallback, never a fabricated fact.
8. Every ghost's `died_commit` exists in tombstones; every tombstone's
   `parents[] ⊆ tombstones`.
9. Example-data build: the shipped demo repo's `graveyard.json` is
   generated at build time by the same pipeline (no hand-edited JSON).

---

## 6. Art direction (from visual research, 2026-11-28)

Full report: `~/workspace/kiroween/visual-research-20261128.md`.
This section is the binding summary for the Kiro specs.

**Style.** Cozy-gothic pixel art, top-down (slight ¾ view), drawn
entirely in code (canvas shapes / procedural pixel sprites) — no
downloaded assets. Chunky flat shapes, 1-px dark outline, no dithering.
Sprites designed on a 16-px grid, displayed at 3–4× with smoothing off.
If pixel rendering runs short on time, the same silhouettes work as
flat vector-style canvas shapes; silhouette + palette carry the look.

**Tombstones — parametric, metric-bound.** Six base silhouettes:
rounded slab, square slab, Gothic point, cross, obelisk, wooden
marker. Each passes through an aging filter: tilt (−8°…+8°), base
moss, corner chips, crack line, desaturation. Visual channels are
bound to data, and the bindings are printed in an in-app legend:

- stone **height** = commit size (insertions + deletions)
- stone **style era** = commit age band (old commits → old styles)
- **tilt / moss** = neglect (time since the stone was laid / touched)
- **plot section** = branch (lane), one stable muted tint per branch
- **ghost size** = deleted file's size

**Layout feel.** Branches are winding gravel paths between *loose
rows* of stones — never a perfect grid (a uniform grid reads as
wallpaper). The §2 lane/jitter data layout is the contract; the
renderer may relax rows visually but must keep branch sections
legible.

**Palette — "Moonlit Slate" (binding).**

| Role | Hex |
|---|---|
| Sky / far background | `#14182E` |
| Grass (mid / deep shadow) | `#3F4A3D` / `#1E2A24` |
| Path gravel | `#685E4F` |
| Tombstone (mid / shadow / highlight) | `#8A9B98` / `#2B2E30` / `#D4DCD9` |
| Bone text / UI light | `#F2E1C7` |
| Lantern orange (interactive ONLY) | `#FF7A00` |
| Candle amber | `#B3661D` |
| Ghost glow / ectoplasm | `#6E9F81` |
| Merge-commit plum accent | `#893C73` |
| Branch-path blue accent | `#467392` |

Orange `#FF7A00` is reserved **exclusively** for interactive elements
(hover candlelight, selection, the keeper's lantern) so players learn
"warm = clickable." Everything else stays in the cool blue-green
family. Never a pure-black background.

**Mood effects (where the atmosphere budget goes).** Two cheap effects
do ~80% of the mood work: (1) **warm light pools** in the cool scene —
keeper's lantern radius, a candle glow on the hovered/selected stone
(selection is a *light change*, not an outline box); (2) **one
seamless drifting ground-mist layer** (looping, grid-invisible). Value
layering: plots farther from the keeper render darker/bluer.

**Color returns as you explore** (Cozy Grove lesson, git-native form):
plots start muted; opening a stone's detail card ("paying respects")
lights a candle on it and permanently restores full color to its plot.
Exploration progress is visible at a glance.

**History replay — flagship demo feature** (Gource lesson): a play
button replays the repo chronologically — stones rise from the ground
in date order, ghosts depart at their file's deletion, the keeper's
lantern follows the action. This is the centerpiece of the 3-minute
demo video.

**Stones carry no real text.** On the stone itself: only 2–4 glyphs /
a rune-like mark (author initials, a type icon). Full text lives in
the detail card — a "stone rubbing" record card: commit subject as
epitaph headline, author as "survived by," date as death date, parent
hashes as "family plot," diffstat as the autopsy report.

**Epitaph microcopy templates** (string templates only, most of the
charm): "Here lies `<subject>` · b. `<born>` · d. `<date>` · survived
by `<n>` children · cause of death: refactored." Merge commits:
"united in matrimony." Reverts: "back from the dead." Initial commit:
"the founding burial." Loading: "Exhuming history…" Empty repo:
"No burials yet."

**Ghosts stay cute; the world stays spooky.** Ghosts are bedsheet
ghosts — white/sage dome, 3-point wavy hem, two big dark eyes —
bobbing and drifting on a sine float, never walking. Personality via
props/posture, not redesign. Reserve the spookiest treatment
(hollow eyes, tattered hem) for unreachable/`gc`'d objects — a joke
only git users get.

**Minimap = surveyor's plot map** on aged paper: sections labeled by
branch name, one dot per stone, keeper as a lantern icon.

**Avoid:** uniform darkness, horror/gore, text on stones, perfect
grids, rainbow branch colors, and any copied sprite/tile artwork —
all silhouettes are our own parametric shapes.
