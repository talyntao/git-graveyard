# Design — Keeper Q&A (Spec #2)

> Authority: this design mirrors the validated prototype in `DESIGN.md`
> (repo root), §3. `DESIGN.md` is the acceptance oracle; where this
> file differs from it, `DESIGN.md` wins. Prototype code is a
> reference only and must NOT be copied.

## Architecture

One pure module, no stages, no I/O:

```
question ──► route (ordered regex intents) ──► resolve entities ──► compute from model ──► template answer
```

- `web/src/keeper.js` — the whole Keeper. Exports
  `createKeeper(model)` → `{ answer, capabilities }`. The model is
  captured once; light indexes are built lazily inside the closure
  (ghost list, tombstone list, author histogram). No imports, no DOM,
  no globals mutated.
- `web/src/keeper.test.mjs` — unit tests (mini hand-built models) plus
  a fixture end-to-end suite that builds the scripted fixture repo,
  runs the Spec #1 pipeline on it, and asserts the binding ground
  truth in `requirements.md`.

## Intent table (ordered; first match wins)

| # | Intent | Pattern sketch (case-insensitive) | Handler |
|---|--------|-----------|---------|
| 1 | when-did-die | `when (did …(die\|died\|perish)\|was …(deleted\|removed\|killed))` with a path token | ghost lookup → death answer |
| 2 | who-buried | `who (buried\|killed\|deleted\|removed) <token>` | ghost lookup → burier |
| 3 | who-changed-most | `who (changed\|touched\|edited) <fragment> (the )?most` | per-author touch counts over `files[]` |
| 4 | oldest-commit | `(oldest\|first\|earliest) commit` | min date tombstone |
| 5 | newest-commit | `(newest\|latest\|last\|most recent) commit` | max date tombstone |
| 6 | died-young | `died young\|short-lived\|shortest-lived\|youngest` | ghosts by `lifespan_days` asc, top 5 |
| 7 | count-commits | `how many commits` | `meta.commit_count` |
| 8 | count-ghosts | `how many ghosts` | `meta.ghost_count` |
| 9 | count-branches | `how many branches` | `paths.length` |
| 10 | branch-list | `(what\|which\|list) branches` | `paths[].name` |
| 11 | most-active | `most active author\|who committed (the )?most\|most commits` | author histogram |
| — | fallback | (no match) | capability list |

Order notes: path intents (1–3) precede superlatives and counts so
"who changed the oldest file most" style overlaps resolve to the
path intent; "how many" precedes most-active so "who has the most
commits" (11) is not shadowed by a count pattern — check patterns
carefully when implementing: intent 11's `most commits` must not be
captured by intent 7 (`how many commits` requires the literal
"how many", so it cannot).

## Entity resolution

Token extraction:
1. If the question contains a quoted span (`'…'` or `"…"`), the token
   is that span.
2. Else, for path intents, the token is the longest word sequence
   between the intent's verb phrase and the end of the question (or a
   trailing "?" / stop-words like "die", "most"), trimmed.
3. Normalize: strip trailing punctuation and a leading "the ".

Ghost resolution (`resolveGhost(token)`):
1. exact `ghost.path === token`;
2. basename equality (`path.split('/').pop() === token`);
3. substring: ghosts whose path contains the token; pick the longest
   path; tie → path ascending.
Returns the ghost or null.

Fragment counting (intent 3): iterate tombstones × `files[]`; a
tombstone counts once for its author if any file path contains the
fragment (case-insensitive). Return the per-author counts; the
handler picks max, tie → name ascending.

## Answer phrasing

- Dates: `iso.slice(0, 10)` (the ISO date part) — literal data, no
  locale formatting (determinism across machines).
- Lifespan: `1 day` / `N days` using the float's value as recorded;
  whole values print without decimals (the fixture's are whole).
- Short hashes: from the tombstone whose `hash === ghost.died_commit`
  (fall back to `died_commit.slice(0, 7)` if absent).
- Flavor: one short in-character clause per answer at most; the facts
  lead. Templates are string constants in the module.
- The not-a-ghost line (Req 3.4) and the fallback (Req 7) are fixed
  templates; the fallback interpolates `capabilities()`.

## Correctness properties (for tests)

1. **No fabrication**: every date/author/hash/count in an answer is
   present in, or counted from, the model. Unknown tokens never yield
   facts.
2. **Totality**: `answer()` returns a non-empty string for every
   input, including empty string and gibberish.
3. **Determinism**: same model + question → identical answer
   (no clocks, no randomness, stable tie-breaks everywhere).
4. **Null safety**: ghosts with null birth/lifespan, tombstones with
   empty `files[]`, and the empty model never throw.
5. **Resolution precedence**: exact > basename > substring-longest,
   verified by targeted unit tests.

## Error handling

- Malformed model (missing arrays) → treat missing arrays as empty;
  a model with `meta.empty` (or zero tombstones and zero ghosts)
  yields the empty-yard answer for factual intents and still answers
  counts with zeros. Never throw on user input.

## What this spec deliberately excludes

- Any UI: the keeper panel lives in the renderer spec (Spec #3),
  which imports this module.
- Natural-language parsing beyond the table above (no stemming, no
  synonyms beyond the listed alternations).
- Conversation state: each `answer()` is independent.
