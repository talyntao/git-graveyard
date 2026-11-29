# Structure Steering — Git Graveyard

## Repository layout

```
git-graveyard/
├── LICENSE                  # MIT
├── README.md
├── .kiro/
│   ├── steering/            # product.md / tech.md / structure.md (this file)
│   ├── specs/
│   │   └── git-data-pipeline/   # requirements.md / design.md / tasks.md
│   ├── hooks/               # (later) save→test, task-done→docs automations
│   └── agents/              # (later) builder / reviewer custom agents
├── tools/
│   ├── pipeline/            # git → graveyard.json (Node, zero deps)
│   │   ├── generate.mjs     # CLI entry: node generate.mjs <repo> <out.json>
│   │   ├── parse.mjs        # git log text → raw commit records
│   │   ├── model.mjs        # raw records → graveyard model (tombstones/paths/ghosts)
│   │   └── layout.mjs       # model → grid coordinates
│   └── fixtures/            # scripted tiny repos + expected outputs for tests
├── web/                     # the static app (deployable as-is)
│   ├── index.html
│   ├── styles.css
│   ├── src/
│   │   ├── main.js          # boot, data load
│   │   ├── render.js        # canvas painter (map, stones, paths, ghosts)
│   │   ├── walk.js          # avatar movement + camera (clamped scroll)
│   │   ├── detail.js        # tombstone detail panel
│   │   └── keeper.js        # rule-based Q&A over the model
│   └── data/
│       └── graveyard.json   # pre-generated example data (shipped)
└── examples/
    └── README.md            # which repo the example data came from, how to regenerate
```

## Rules

- `/.kiro` lives at the repo root and is **never gitignored** (contest
  requirement).
- `web/` must stay deployable by copying the folder — no paths that escape
  it, no build artifacts required inside it.
- `tools/pipeline` writes into `web/data/` only via an explicit output
  argument; generation is a deliberate, reviewable step.
- Tests live next to what they test (`tools/pipeline/*.test.mjs`) and run
  with plain `node --test`.
