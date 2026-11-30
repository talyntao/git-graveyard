# Requirements — Keeper Q&A (Spec #2)

> Authority note: the validated prototype design in `DESIGN.md` (repo
> root) is the acceptance oracle for this spec — §3 (Keeper Q&A) and
> §5.7 (keeper acceptance cases) in particular. Where this file,
> `design.md`, or `tasks.md` conflicts with `DESIGN.md`, the prototype
> design wins. The prototype itself (`keeper.py`) is a reference only —
> its code must NOT be copied into this repo; Kiro re-implements from
> these specs.

## Introduction

The Keeper is the graveyard's archaeology layer: a **local, rule-based**
question-answerer over the `graveyard.json` model produced by Spec #1.
It routes a free-text question to an intent by regex, computes the
answer from the model, and phrases it with light graveyard flavor. It
has **no external LLM, no network calls, no API keys** — ever. If a
question matches no rule, the Keeper says so in character and lists
what he can answer. He never invents a grave: every date, author, and
hash in an answer is literal model data.

## Glossary

- **Model**: the `graveyard.json` document (schema in the
  git-data-pipeline spec's `design.md`): `meta`, `tombstones[]`,
  `paths[]`, `ghosts[]`.
- **Ghost**: one deleted file life (see Spec #1 glossary).
- **Intent**: one question shape from the `DESIGN.md` §3 table.
- **Fragment**: a path substring used to resolve "module" questions
  (e.g. "login" matches `src/login.py`).

## Requirements

### Requirement 1: Module shape and purity

**User story:** As the app, I want the Keeper as one pure module so the
renderer can wire it to a panel and tests can drive it headlessly.

#### Acceptance Criteria

1. THE SYSTEM SHALL provide `web/src/keeper.js` as an ES module
   exporting `createKeeper(model)` returning an object with
   `answer(question)` → string and `capabilities()` → string[].
2. `keeper.js` SHALL import nothing, touch no DOM, make no network
   calls, and use no `Date.now()` / `Math.random()` — the same model
   and question SHALL always produce the same answer.
3. THE SYSTEM SHALL add a root `package.json` with `"type": "module"`
   (name `git-graveyard`, `private: true`, no dependencies) so Node
   treats `web/src/*.js` as ES modules for `node --test`; the browser
   is unaffected.
4. WHEN the model is the empty graveyard (`meta.empty: true`) THEN
   `answer()` SHALL return the empty-yard answer ("this yard is
   empty" in character) for every question.

### Requirement 2: Intent routing

**User story:** As a visitor, I want to ask questions in my own words
and have the Keeper understand the shapes he knows.

#### Acceptance Criteria

1. THE SYSTEM SHALL route questions by an ordered list of
   case-insensitive regex intents implementing the `DESIGN.md` §3
   table:
   a. when-did-die: `when did <path> die|died|perish`,
      `when was <path> deleted|removed|killed`;
   b. who-buried: `who buried|killed|deleted|removed <path>`;
   c. who-changed-most: `who changed|touched|edited <fragment> most`;
   d. oldest-commit: `oldest|first|earliest commit`;
      newest-commit: `newest|latest|last|most recent commit`;
   e. died-young: `died young`, `short-lived`, `shortest-lived`,
      `youngest deaths`;
   f. counts: `how many commits|ghosts|branches`;
      branch-list: `what branches|which branches|list branches`;
   g. most-active-author: `most active author`,
      `who committed the most`, `who has the most commits`.
2. Intents SHALL be tried in an order that keeps specific shapes ahead
   of generic ones (path questions before superlatives before counts),
   and routing SHALL be total: every input returns some answer string.
3. IF no intent matches THEN the system SHALL return the fallback
   answer (Requirement 7).

### Requirement 3: Entity resolution

**User story:** As a visitor, I want to name a file loosely — full
path, file name, or just a module word — and have the Keeper find it.

#### Acceptance Criteria

1. WHEN a question carries a quoted string THEN that string SHALL be
   the path/fragment token; otherwise the token SHALL be extracted
   from the words around the intent's verb phrase.
2. Ghost resolution SHALL try, in order: exact `path` match →
   basename match → substring match; among substring matches the
   longest matching ghost path wins; ties break by path name
   ascending (deterministic).
3. "Who changed" fragments SHALL resolve by substring over tombstone
   `files[].path` values (module questions), never by ghost lookup.
4. IF a token resolves to no ghost THEN the answer SHALL be the
   not-a-ghost answer: the file "still walks among the living, or
   died before my memory begins" (`DESIGN.md` §3) — with no date,
   author, or lifespan stated.

### Requirement 4: Death and burial answers

**User story:** As a visitor, I want to know when a file died, how
long it lived, and who buried it.

#### Acceptance Criteria

1. WHEN a when-did-die question resolves to a ghost THEN the answer
   SHALL state: the path, its death date (`YYYY-MM-DD` from
   `died_date`), its burier (`died_by`), and — when known — its birth
   date and lifespan in days (e.g. "lived 11 days"; "1 day"
   singular).
2. WHEN a who-buried question resolves to a ghost THEN the answer
   SHALL name `died_by` and the death date.
3. IF the ghost's birth was never observed (`born_commit: null`) THEN
   the answer SHALL say its birth is lost/unrecorded and SHALL NOT
   state a lifespan or birth date.
4. Answers SHALL include the deleting commit's short hash
   (`died_commit` → its tombstone's `short`) when that tombstone is
   present in the model.

### Requirement 5: Activity answers

**User story:** As a visitor, I want to know who tends each part of
the yard and who works the most overall.

#### Acceptance Criteria

1. WHEN a who-changed-most question's fragment matches files in
   tombstones THEN the answer SHALL count, per author, the tombstones
   whose `files[]` contain a path containing the fragment, and name
   the top author with their count (e.g. "Ada Grave, 2 commits").
2. Ties in any author ranking SHALL break by author name ascending,
   so answers are deterministic.
3. IF the fragment matches no file in any tombstone THEN the answer
   SHALL say no stone records that name (no fabricated author).
4. WHEN asked for the most active author THEN the answer SHALL name
   the author with the most tombstones and their commit count.

### Requirement 6: Superlatives and counts

**User story:** As a visitor, I want the yard's extremes and census
at a glance.

#### Acceptance Criteria

1. WHEN asked for the oldest (resp. newest) commit THEN the answer
   SHALL name the tombstone with the minimum (resp. maximum) author
   date — ties break by topo order (first / last in the array) — with
   its subject, author, date, and short hash.
2. WHEN asked about died-young files THEN the answer SHALL list up to
   5 ghosts with known `lifespan_days`, shortest first (ties by path
   ascending), each with path and lifespan; ghosts with unknown
   lifespan SHALL be noted as of unknown age, never ranked. IF no
   ghost has a known lifespan THEN the answer SHALL say so.
3. WHEN asked "how many commits" THEN the answer SHALL state
   `meta.commit_count`; "how many ghosts" → `meta.ghost_count`;
   "how many branches" → the number of `paths[]`. WHEN asked what the
   branches are THEN the answer SHALL list the path names from
   `paths[]`.

### Requirement 7: Fallback — never fabricate

**User story:** As a visitor, I want the Keeper to admit the limits
of his memory instead of making something up.

#### Acceptance Criteria

1. IF a question matches no intent THEN the answer SHALL be the
   fallback: an in-character admission plus the capability list from
   `capabilities()` (the question shapes of Requirement 2, phrased as
   examples).
2. THE SYSTEM SHALL never emit a date, author, hash, or count that is
   not present in, or directly counted from, the model.
3. `capabilities()` SHALL return the same list the fallback prints,
   so the UI can offer exactly the questions the Keeper can answer.

## Acceptance fixture (binding ground truth)

The scripted fixture repo (`tools/fixtures/make-fixture.sh`) yields a
model with: 12 commits; authors Ada Grave (7 commits) and Bob Tomb
(5); branches main + feature; 4 ghosts — `phoenix.py` (1 day, buried
by Bob Tomb, died 2024-01-16), `temp.txt` (2 days, Bob Tomb,
2024-01-05), `legacy.py` (4 days, Bob Tomb, 2024-01-12),
`src/login.py` (11 days, born 2024-01-01, died 2024-01-12, Bob Tomb);
`src/main.py` changed most by Ada Grave (2 vs 1); oldest commit
2024-01-01 "init: raise the first stones" by Ada Grave; newest
2024-01-20 "main: final touch" by Ada Grave; `src/feature.py` alive
(arrived via merge, never a ghost); `phoenix.py` alive at HEAD (its
second life). Keeper tests SHALL assert against these facts
(`DESIGN.md` §5.7).
