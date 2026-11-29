# Example Graveyard Data

This directory contains pre-generated graveyard data for demonstration.

## Provenance

The `web/data/graveyard.json` file in the shipped demo was generated from the
git-graveyard repository itself (`/home/talyn/kiroween/git-graveyard`).

- **HEAD commit:** `a2888563eac588f100cae6f6a74b9ebce479444b`
- **Generated:** 2026-11-29T03:16:21.812Z (from commit date 2026-11-29 11:15:20 +0800)
- **Total commits in repo:** 12
- **Truncated:** No

## Regeneration

The example data is generated at build time by the same pipeline. To regenerate
it, run:

```bash
node tools/pipeline/generate.mjs /home/talyn/kiroween/git-graveyard web/data/graveyard.json
```

The generated file is **never hand-edited**. It is produced automatically from
the repository's Git history each time the pipeline runs.
