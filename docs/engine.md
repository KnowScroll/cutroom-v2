# Engine tools

## Replay and prompt snapshot (#157)

Run a change through every recorded run and every template before it merges. No model call, no cost.

```
node engine/replay.mjs run --out <dir> [--root <checkout>] [--runs-file <file>] [<run folder>...]
node engine/replay.mjs prompts --out <dir> [--root <checkout>]
node engine/replay.mjs compare <before.json> <after.json> [--strict]
```

- `run` takes each run's recorded plan, kit, drawings and shots and puts them through the stage page's own `validateKit`, `validateAsset` and `validateShot` (CPU canvas, one page at a time) and the plan checks of `plan_checks.mjs`. It writes `verdict-<sha>.json` to `--out`. A run folder is only read; `--out` inside a run is refused.
- A run is a harness folder (`reel-work/`, `reel-v1/`) or a fastreel name (`<name>-work/`, `<name>-v1/` side by side). The first cut with a plan and a timeline is replayed. Runs come from the command line, `--runs-file` (one path a line) or `CUTROOM_REPLAY_RUNS` (paths joined by `;` on Windows, `:` elsewhere). A missing run is skipped with a line, so CI passes with none.
- `prompts` builds the system request of every step (facts, spine, script, viewer, fact check, plan, poses, kit, asset, sheet, shot, director, review) for every template and writes `prompts-<sha>.json`. A step that throws is listed and the command exits 1.
- `--root <checkout>` uses that checkout's engine, templates and prompts, so two checkouts are replayed with one tool. `compare` lists every changed verdict by template, run, shot and message and exits 1 when something that passed now fails. For two snapshots it lists the templates and steps that changed, and exits 1 only when a step now throws (`--strict`: on any change).
- A recorded shot that fails is not a replay fault: the engine sometimes keeps a shot with only craft problems left. Compare before and after, not pass and fail.
- `asset_reel.mjs` cannot be imported, so `engine/replay_context.mjs` repeats its template reading. `test/replay.test.ts` fails when those lines change there.
