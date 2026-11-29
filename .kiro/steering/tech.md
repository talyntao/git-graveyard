# Tech Steering — Git Graveyard

## Stack

- **Pipeline**: Node.js (>= 18) script, **no runtime dependencies** beyond
  Node itself. It shells out to the `git` CLI (`git log`, `git branch`,
  `git log --diff-filter=D --name-only`) and parses the output. Pure
  functions where possible: git output in → model out, so the transform is
  unit-testable without a repo.
- **Frontend**: vanilla HTML/CSS/JS + **Canvas 2D**. No framework, no build
  step, no bundler. ES modules loaded directly by the browser. This keeps
  the demo bulletproof: static hosting, file server, or GitHub Pages all
  work identically.
- **Data interchange**: a single JSON document, `graveyard.json`, schema
  defined in `.kiro/specs/git-data-pipeline/design.md`. The frontend never
  runs git; the pipeline never renders.

## Non-negotiables

- **No network calls in the shipped app.** No CDNs, no fonts from Google,
  no analytics. Everything vendored or system-provided.
- **No external LLM anywhere** — not in the app, not in the pipeline.
  Keeper answers are computed from the model by rules and templates.
- **Deterministic pipeline**: same repo state → identical `(hash, x, y)`
  triples and identical model, except `meta.generated_at` (a generation
  timestamp, allowed to differ). Stable sort orders, no other timestamps
  inside the model.
- **Layout is part of the model**: the pipeline assigns each tombstone
  lane + coordinates (x, y) per `DESIGN.md` §2 (branch lanes + hash
  jitter) and each path its lane, so the renderer is a dumb painter and
  layout logic is testable headlessly.
- **Scale guardrails**: cap rendered commits at a configurable `maxCommits`
  (default 2000, most recent first in topo order); the model records
  `truncated: true` when capped. Ghosts are NOT capped.
- **Acceptance oracle**: `DESIGN.md` at the repo root (the validated
  prototype design) outranks every spec file where they conflict.
  Prototype code is a reference only — never copy it into this repo.

## Testing

- Pipeline: fixture-based tests — a tiny scripted git repo (created by a
  shell script in `tools/fixtures/`) with known commits, a branch, a merge,
  and a file deletion; assert the model matches the known history.
- Property tests (PBT) on the parser: generated git-log lines must never
  crash the parser; every parsed commit keeps hash/date invariants.
- Frontend: manual + a headless smoke check that the page loads the
  example JSON and draws a non-blank canvas.

## Kiro usage discipline

- Spec-first: implementation follows `.kiro/specs/<name>/` (requirements →
  design → tasks). No code before its spec section exists.
- Steering files are the standing context; keep them short and current.
