# Example Graveyard Data

The pre-generated graveyard data for the shipped demo lives in `web/data/`; this directory holds only this provenance note.

## Provenance

The `web/data/graveyard.json` file in the shipped demo was generated from the
git-graveyard repository itself (`/home/talyn/kiroween/git-graveyard`).

- **HEAD commit:** `7813ce0e369aa6d1867c797bf9eb16265ec8a0aa`
- **Generated:** 2026-12-01T00:48:42.369Z
- **Total commits in repo:** 32
- **Truncated:** No

## Regeneration

The example data is generated at build time by the same pipeline. To regenerate
it, run:

```bash
~/.local/bin/node tools/pipeline/generate.mjs /home/talyn/kiroween/git-graveyard web/data/graveyard.json
```

The generated file is **never hand-edited**. It is produced automatically from
the repository's Git history each time the pipeline runs.

## Superseded

Previous provenance (replaced by this generation):
- **HEAD commit:** `715ece53cc85d463a6493f4f397b44e71fadec72`
- **Generated:** 2026-11-29T03:25:21.303Z
- **Total commits in repo:** 13
- **Truncated:** No
