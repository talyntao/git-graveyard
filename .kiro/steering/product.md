# Product Steering — Git Graveyard

## What this product is

**Git Graveyard** (Kiroween 2026, **Frankenstein** category) stitches three
seemingly incompatible things into one app:

1. **Git version history** — the raw material.
2. **A 2D graveyard you can walk through** — the interface.
3. **A graveyard keeper who answers questions** — the archaeology layer.

A command-line pipeline reads a repository's history and generates a
"graveyard model" (JSON). A static web app renders that model as a top-down
2D graveyard and lets a visitor wander it:

- **Every commit is a tombstone.** Its epitaph is the commit subject; its
  dates are the commit date; clicking it shows the full commit "life story"
  (author, message, files changed, parents).
- **Branches are paths** winding between the plots.
- **Deleted code is a ghost.** Files (and later, functions) that were deleted
  haunt the spot where their last commit lies; ghosts are translucent and
  drift slightly.
- **The Keeper** answers repository-archaeology questions ("When did the
  login module die?", "Who buried `auth.ts`?", "What is the oldest code
  still alive?") using a **local, rule-based engine over the graveyard
  model** — deterministic templates and intent patterns, **no external LLM,
  no network calls, no API keys**.

## Who it is for

- Developers onboarding onto an old codebase ("show me where the bodies are
  buried").
- Maintainers doing archaeology on their own projects.
- Anyone who has ever run `git log` and wished it felt like a place.

## Hard product constraints (cut spec — do not exceed)

- **Keeper Q&A is 100% local**: template/rule-based, computed from the
  graveyard JSON. No external LLM, ever. If a question matches no rule, the
  Keeper says so in character and suggests questions he can answer.
- **One map, limited scroll**: a single graveyard whose size scales with
  commit count; the camera scrolls but is clamped to the map bounds. No
  infinite world, no multi-map engine.
- **Example data is pre-generated and shipped**: the demo runs on a
  `graveyard.json` produced ahead of time from a real public example
  repository, so judges can open the static site with zero setup.
- **Zero backend**: the app is static files only (HTML/CSS/JS + JSON data).
  It must run from any static host or a local file server.

## Build order (demo-first)

At every stop point there must be a submittable, walkable skeleton:

1. Data pipeline (git → graveyard.json) + example data. ← spec #1
2. Renderer: map, tombstones, camera, click-a-tombstone detail.
3. Ghosts + branch paths.
4. Keeper Q&A (rule-based).
5. Polish: ambience, epitaph typography, demo script support.

## Tone

Spooky but warm. The graveyard is a place of respect for dead code, not a
horror show. Epitaphs and Keeper lines are wry, never mean.
