# cutroom-v2 design

Source of truth for the architecture. Later sections never override §1; a change to a decision in §1 needs the user's approval and a dated line here.

Motto: **Lightweight. Fast. Simple.**

## 1. Decisions

2026-11-27. D1-D13, D20-D23: the user's answers (D20 confirmed 2026-11-27). D14-D19: defaults proposed to the user, then accepted with "yes to all" on 2026-11-27.

| id | decision |
|---|---|
| D1 | One engine: fastreel's (`KnowScroll/fastreel`, private), imported into this repo. Its creative steps, prompts, validators and render are improved only as D24 allows. |
| D2 | From `KnowScroll/cutroom-test-skill` take only: the director rubric (hook, clarity, visual, pacing, audio, fit, 1-5), its JSON decision style, the rule that a measured gate FAIL is never approved, the mp4-level frame audit, and its "read the request" questions for intake. Not its HyperFrames build, style kits or agent skill. |
| D3 | The harness is a custom TypeScript program (no pi, no agent framework). MiniMax-M3 is called only at fixed points with fixed prompts and schema-checked JSON answers; everything else is code. |
| D4 | Templates: developers write originals in `templates/` with Claude Code (`studio/`, `/new-template`, `/fix-template`). The harness never writes there. It keeps working copies (read-write) and may patch them while fixing a reel (§5). |
| D5 | Sync: a new original is copied into the working folder; otherwise nothing changes (refined by D15-D16). |
| D6 | Both a CLI and an HTTP API; the API runs as its own service on a Linux VM. |
| D7 | When the fix rounds run out without approval: return the best cut plus a report. Every run keeps complete logs and metadata (§7). |
| D8 | Keys live in `.env` at the repo root only. Never printed, copied or committed. |
| D9 | New code is strict TypeScript with lint, typecheck and tests. The engine stays JavaScript, in its existing style, with no lint or type rules; its edits are those in §4.2 and D24. |
| D10 | VM OS is Linux. Open fonts are bundled and loaded by the stage; templates name the new fonts (§4.3). Dev machine and VM render with the same fonts. |
| D11 | The repo `KnowScroll/cutroom-v2` stays public and imports everything, including `studio/refs` (user's explicit choice). `.env`, keys, reference `.mp4` files and run outputs are never committed. |
| D12 | API output: job id, poll, download. Bearer token. Files on the VM's disk. |
| D13 | No template creation by the harness, ever. |
| D14 | fastreel's `classic/` pipelines are not imported. |
| D15 | Sync detail: an original that changed while its working copy was never patched replaces the working copy; if both changed, the working copy stays and a conflict is logged and flagged in reports. A deleted original leaves its working copy in place (logged). |
| D16 | The harness may not patch `## about`, `## checks`, `## director` or `_base.md`. |
| D17 | No template fits the request: use the closest one and flag it (`fit: none`) in the report. |
| D18 | One reel at a time (parallel runs slow every MiniMax call): a FIFO queue with one worker. |
| D19 | The working folder is not in Git; the template edit history (§5.3) is the trail. |
| D20 | "max 3" = the first cut plus at most 3 fix rounds (at most 4 cuts per job), from "review, re send with fixes (max-3)". A constant (`MAX_FIX_ROUNDS`), so a different answer is a one-line change. |
| D21 | Voice is not locked to one model or provider (user, 2026-11-27): an ordered list of every engine voice model, with fallback (§6.7). Keys for OpenRouter and ElevenLabs are both optional; a job needs at least one voice that works. |
| D21a | (2026-12-10, user, #96) Amends D21's list and §6.7's default: every voice goes through OpenRouter (`OPENROUTER_API_KEY` only; no `ELEVENLABS_API_KEY` is needed on the server), and the default list is the bake-off's passing models: `gemini-tts, mai, eleven-v4-turbo, heygen-paid, qwen-tts`. |
| D22 | Deploying to the VM is out of scope for now (user, 2026-11-27). Linux is verified in WSL Ubuntu only; D6 and D10 still shape the code. |
| D23 | Frame-gate calibration is decided by a fixed rule, not by the user (user, 2026-11-27): for each template and each frame gate, if more than half of that template's existing fastreel reels (every `reel.mp4` cut on disk) fail the gate at cutroom's threshold, the gate is `info` for that template (a `gate <name>: info` line in its `## checks`); otherwise the gate is `block` at cutroom's threshold. A template with no reel on disk gets cutroom's thresholds. The orchestrator applies it and posts the table for the user to look at later. |
| D25 | (2026-12-10, owner): API for KnowScroll: request id, lookup, result contract. `POST /reels` takes an optional `request_id` (a repeat returns the first job), `GET /reels/by-request/<request_id>` finds a job, `GET /reels/:id/result` returns the publish-ready result `cutroom-v2.reel-result.v1` (`docs/contract.md`). Additions only; the job flow and the old routes are unchanged. 2026-12-10 (#94): `POST /reels` also takes `facts`, `research` and `max_seconds` (§6.2, §6.3). 2026-12-11 (owner, KnowScroll D-477): max_seconds up to 120. |
| D24 | (2026-11-27, user): reel-quality repairs are made in cutroom-v2: engine code, prompts, stage, templates and harness. fastreel is frozen as a read-only baseline. An engine change needs run evidence of the failure in its issue, keeps the §4.1 contract and checkpoints, and is verified by a test, a re-render or a real run. Amends D1, D9, §2 Out, §3 and §4.2. |
| D26 | (2026-12-11, owner, #109) A review note is `must_fix` or `polish`, and approved means the review says approve, no blocking gate FAIL, no fact error, no `must_fix` note, no `wrong_template` and no template patch (§6.4, §6.5). Fail closed: KnowScroll publishes only approved cuts. Before this, 0 of 45 reviews ever approved. |
| D27 | (2026-12-13, owner, #136) A template is retired from automatic choice with `retired: yes` under its `## checks`. Intake and the intake round (§6.2) never offer or pick it; the engine ignores the mark. Naming it (`--template`, the order's `template`) still works, so old runs resume and can be re-reviewed. A template counts as retired if its original in `templates/` or its working copy is marked, because the sync keeps a patched or unrecorded copy and so would never bring the mark in. The engine's own `pickTemplate` (used only when the engine is run by hand without `--template`) does not look at the mark. Retired: `mirror-parable`, `lowpoly-chain-explainer` (their looks are not good enough). The files stay. |
| D28 | (2026-12-13, owner, #135) The language model is a setting, not a constant: `CUTROOM_LLM_MODEL` / `CUTROOM_LLM_PROVIDER` (§6.6). Unset keeps MiniMax-M3 exactly. Amends D3 ("MiniMax-M3 is called only at fixed points": the fixed points, prompts and schema checks stay; the model behind them may be an OpenRouter one) and D8 (`OPENROUTER_API_KEY` may be the only LLM key). |

2026-12-10 (user, #95): music order changes to Lyria 3 first, every Lyria track saved to a music library, then the library, then the synth (§6.7). It replaces the old line "music needs no change".

## 2. Scope

In: request in, reel out. Intake, one engine, measured gates, an M3 review, up to 3 fix rounds, best cut, report, run record. CLI and HTTP service. Template working copies with sync and patching. A Linux run verified in WSL Ubuntu.

Out: new templates or new styles (developer work in `studio/`); improving the engine's prompts, drawing, voice or music except as D24 allows; a web UI; multiple workers; object storage; user accounts; deploying to the VM (D22).

## 3. Layout

```
AGENTS.md  CLAUDE.md  HANDOFF.md  PROGRESS.md  README.md
docs/design.md  docs/plan.md
engine/        fastreel engine, JS (asset_reel.mjs + fastreel's engine/* + prompts/), package-local paths only; edits per §4.2 and D24
templates/     ORIGINAL templates: _base.md, <kind>.md, <kind>.log (developer-owned)
studio/        developer-only: fastreel reference-lab (README, method-results, REA_VIDEO_HANDOFF, tools/, refs/,
               rea-video-patches/), briefs/; .claude/skills/new-template, fix-template point here
fonts/         bundled open fonts + their licences
src/           TypeScript: harness and service
test/          node:test tests, fixtures (fake engine, fake MiniMax server)
var/           runtime, gitignored (CUTROOM_VAR): templates/, runs/, cache/, engine.lock
```

## 4. Engine

### 4.1 Contract (after the edits in 4.2)

```
node engine/asset_reel.mjs --brief-file <run>/brief.txt --template <kind> --seconds <n> --rounds 0 --out <run>/reel --cut <n> [--voice-model <m>]
node engine/asset_reel.mjs ... same flags ... --apply-notes <run>/notes-<n>.json
env: CUTROOM_TEMPLATE_DIR (var/templates), CUTROOM_ENV_FILE (repo .env), CUTROOM_VAR (cache in $CUTROOM_VAR/cache)
```
- Writes `<out>-v<n>/` (reel.mp4 1080x1920 30 fps, timeline.json, plan.json with every asset and shot's code, audio.json, CREDITS.md, assets*.jpg), `<out>-work/` (checkpoints: reference.txt, facts.json, spine.json, script.json, script.md, plan.json, poses.json, kit.js, asset_*, sheet-review*.json, photos.json, shot_*.js, music.json, calls.json, rejected_*.js), `<out>-summary.json`, `<out>-cost.txt`. Stdout is the run log; the harness saves it per invocation.
- Rerunning with the same `--out` resumes from checkpoints. Each checkpoint file is restored on its own (kit.js, asset_*.js and shot_*.js do not check what came before them), so rebuilding a step means deleting its checkpoint and every later one (§5.4). `--out` is always an absolute path under `$CUTROOM_VAR/runs/`.
- The engine waits by itself when the MiniMax Token Plan quota runs out (error 2056), up to 24 h.

### 4.2 Allowed engine edits (E1-E4, and D24 repairs)

- E1 Paths: the engine lives in `engine/`; templates, keys and the var folder come from the env vars above (defaults: `<repo>/templates`, `<repo>/.env`, `<repo>/var`); the cache is `$CUTROOM_VAR/cache` and a run without `--out` goes to `$CUTROOM_VAR/runs/<slug>-<stamp>` (never `<repo>/reels/`). Replaces the hard-coded `C:/Users/XZNON/cutroom-v2/.env` and `FASTREEL_ENV_FILE`.
- E2 `--cut <n>` names the output `<out>-v<n>`. `--apply-notes <file>` restores the checkpoints, applies a notes file exactly as fastreel's director round does today (same schema, same speaker mapping, same `h.cue` re-timing rule, `script: yes` ignores line notes), saves the redrawn assets and shots and the changed lines (the work folder's `plan.json`) back to the checkpoints, then renders cut n. The director-round body becomes one function used by both `--rounds` and `--apply-notes`; `--rounds` keeps working for developers.
  2026-12-11 (#124, D24): `--apply-notes` may now drop label entries from the `carry` lists in the work folder's `plan.json` (the shape is unchanged): the labels a shot's fix note names, and the carried-out labels its changed lines no longer say. The neighbour that started with a dropped label is redrawn. `plan.json` is saved after the shots are, so a crashed run repeats the drop.
  2026-12-13 (#140, D24): the template's `hero centre y` check no longer clashes with the carry check. When the plan carries the hero out of a shot (`carry` entry for the hero) at a place whose centre is outside the band (20 px tolerance, the hero box's offset included), the centre is judged on the payoff frames (55%, 80% and the end of the shot) as: one of them must have the hero in the band at the template's minimum `hero width` or `hero size`. So the shot shows the hero centred and full size (still there at 55% of the shot), then moves it to the carried place by `dur - max(0.8, hold)` (the `h.cue` landing rule and the hold), where the carry check holds. If the hero has several carried-out entries the largest counts. In a shot where the 55% frame falls after that arrival, the hold and the 0.8 s are enforced only for cued changes, so the writer is told to keep the hero centred until just after 55% and make a quick (about 0.3 s) move not timed to a cue. A last frame in the band (hero small at the carried place inside the band) still passes as before. A hero never centred still fails, with an error that says centre first and carry last; the shot prompt says it too. A hero left high with no carry out, or carried out inside the band, is judged on the last payoff frame as before. The size checks already take the widest payoff frame. A storyboard idea that keeps the hero small all shot (as shot 4's) still needs it shown large and centred once; that clash is not fixed here.
  2026-12-13 (#141, D24): opt-in lines for a template's `## checks`; without them nothing changes. `journey: strip`: the plan has `journey` (2 to 4 stops) and a `stop` per shot (0: the shots before the first stop, and the answer), and the stage draws the strip over y 190 to 290 from the first stop on. The plan step refuses a stop nobody says, a way that jumps or goes back, two stops on one background, and a hero carried smaller than `hero width`. `charts: explained` (with `charts at most: <n>`, default 2): a shot's chart is declared in the plan (`chart`: `x` and `y` each with `name`, `low`, `high`; `x.places`; `lines`; `dot`) and drawn whole by `h.chart`. Its words are exempt from `labels: from narration` in the shot, because the plan step holds each one to the script, the fact sheet or a short list of scale words, and each number to the script or the facts. The stage refuses a declared chart that is not drawn, an axis without a name, more than one line without names, chart words under 34 px, a chart on top of an asset or a label on the chart, and `h.graph`. `chart hero width` and `chart hero centre y` replace the hero checks in a chart shot. `caption plate: on`: phrase captions sit on a solid plate. Both first lines make the plan name the palette colours `ink`, `paper`, `hero`, `follow`, `other`, `strong`, with a least contrast between them.
  2026-12-13 (#141, D24, after the owner's "too fast, explain one thing more"): opt-in lines for pace and story. `breath: <s>` is the least pause before each further line, `land: <s>` the least silence after the line that says the cue word (in a chart shot after every line); both count in the word budget and the timeline (writer.mjs `shotTimes`). `words per second: <n>` caps the script at length x n words, silence counted in. `story: one why` adds prompts/spinewhy.txt and scriptwhy.txt and the checks `stepErrors` and `roomErrors`: a step is a "show" shot with its "why" and "so" shots; `steps at most` (hard; fewer below 70 s: (length - 25) / 15), `facts at most`, links that start with so, but or because, `words per sentence` and an end in the question's words (soft: asked for, never the reason a run ends). `close hero width: <a> - <b>`: each shot has a `view` (wide, middle, close), never the same three times in a row, at least one close; a close shot uses this width and has no `hero centre y`. `length: <a> - <b>`: intake keeps the Reel in this range unless the caller or the request gives a length (6.2); `max_seconds` still caps it. `h.chart` takes `axes: [s, s]`, and with `charts: explained` the stage refuses both axes at once or a curve before both.
- E3 Fonts (§4.3): `@font-face` for the bundled fonts in the stage, and a wait for `document.fonts` before validation and render.
- E4 Linux: anything else that breaks on Linux (found in M5), fixed minimally.

Any other engine change needs D24's conditions: run evidence of the failure in its issue, the §4.1 contract and checkpoints kept, and a test, a re-render or a real run to verify it. A change that breaks those is an architecture change: escalate.

### 4.3 Fonts

Windows fonts in templates, prompts and stages today: Segoe UI (21 uses), Georgia (17), Arial (12, stage_asset.html and the 3D stages), Consolas (7), Bahnschrift (6), Arial Rounded MT Bold (3), Times New Roman, Segoe UI Black, Impact, Courier New, Century Gothic, Trebuchet MS. Replace each with an open (OFL or Apache) font with close metrics, vendored in `fonts/` with its licence; candidates: Selawik for Segoe UI (Microsoft's open, metric-compatible fallback), Gelasio for Georgia, Arimo for Arial, Cascadia Mono for Consolas, Tinos for Times New Roman, Cousine for Courier New, Anton for Impact; Bahnschrift, Century Gothic, Arial Rounded MT Bold and Trebuchet MS need a pick by look. The stage loads them with `@font-face`; templates and prompts name the new families. Verify per replaced font: "before" = frames of an existing fastreel reel; "after" = the same reel's work folder copied, the font names in its code rewritten to the new families, and re-rendered from checkpoints (no model calls).

## 5. Templates

### 5.1 Folders

Originals: `templates/` (git, developer-owned, read-only to the harness). Working copies: `var/templates/` (`CUTROOM_TEMPLATE_DIR`), read by the engine and the harness. `_base.md` is copied too but never patched. `.log` files are not copied.

### 5.2 Sync

Runs at service start and before each job. `var/templates/manifest.json` records per file: `source_sha256` (original at last copy), `working_sha256`, `patched` (bool). Rules: D5, D15. Every sync action is a line in the job's events and in `var/templates/sync.log`.

### 5.3 Patches

A review may return `template_patch` (§6.4). The harness applies it only if:
- the section is one of `story`, `plan`, `sound`, `look`, `motion`, `assets`, `shots` (D16);
- `op` is `append` (a new bullet at the end of the section) or `replace` (an `old` string that occurs exactly once in the section);
- the text holds no content word of the request (no topic words: M3 copies examples literally).

Before applying: snapshot to `var/templates/history/<kind>/<k>.md` and write `<k>.json` (job, cut, round, patch, reason, gates and scores of the cut that triggered it; the next cut's gates and scores are added when it is reviewed). The manifest marks the template `patched`. A patched copy is used by all later jobs.

2026-11-27 (#54): a patch may not widen what a template is for, so none is applied when the intake fit is not `good` or the review says `wrong_template` (§6.4). A look/motion/assets/shots patch must not re-roll the writer: when a review sends one, its story/plan/sound patches are rejected (they wait for a round of their own). A patch stays only if the cut it made ranks better (§6.5) than the cut that asked for it. One that does not, or whose cut was never reviewed (the job failed), is undone when the job ends, latest first: the working copy goes back to `<k>.md`, the entry gets `reverted: true` and the manifest's `patched` follows the restored text. Not sooner, because the job's later cuts resume from checkpoints built with the patch. A patch that a kept later patch builds on stays, and this is logged.

### 5.4 Rerun after a patch

The harness deletes the checkpoints from the earliest step that reads the patched section, then reruns the engine (resume):

| section | read by (verified in fastreel at asset_reel.mjs:351, 580, 674, 775; writer.mjs:125, 185) | delete from |
|---|---|---|
| story | facts, spine, script | facts.json |
| plan, sound | spine, script, production plan | spine.json |
| look, motion, assets, shots | production plan, kit, assets, shots | plan.json |

"Delete from X" means X and every checkpoint after it in the chain of §4.1 (the implementer confirms whether music.json must go too). The implementer re-verifies this table against the imported code.

2026-11-27 (#10, re-verified in the imported engine): the readers and the "delete from" column are right; the sheet review (asset_reel.mjs:633) also reads look, assets and the director (732) reads every section but writes no checkpoint. Correction to the chain: music.json goes with the script, not after the shots. The track is picked for the script's music field (writer.mjs:409, 429, copied into the plan unchanged at asset_reel.mjs:365) and reused while music.json exists (audio.mjs:335-338); the plan step changes no line, music or payoff, so a plan.json rerun keeps it. Exact sets in `src/templates.ts`: from facts.json: facts.json, then the spine.json set; from spine.json: spine.json, script.json, script.md, music.json, music_lyria.mp3, music_synth.wav, then the plan.json set; from plan.json: plan.json, poses.json, photos.json, photos/, kit.js, asset_*, sheet*.jpg, sheet-review*.json, shot_<n>.js, rejected_*.js. Never deleted: reference.txt (from the brief; the facts step only adds articles to it) and calls.json (the live cost log, never read back).

## 6. Harness

### 6.1 Flow of one job

```
sync templates -> intake (M3) -> cut 1 (engine) -> gates -> review (M3)
  -> approved (no blocking FAIL, no fact error, no must_fix note): done
  -> else, rounds < 3: fix round (notes -> --apply-notes, or template patch -> invalidate + rerun) -> cut n -> gates -> review -> ...
  -> select best cut -> report -> done
```
- A review that approves while a blocking gate FAILs is asked once more with the FAIL lines ("approve is not allowed"); still no fixes: the loop stops.
- A round is either a notes round or a template round, never both (a patch makes the shots regenerate anyway).
- The last cut is reviewed too (its scores grade it); its fixes are recorded, not applied.
- Engine crash: rerun the same command once (it resumes). Second crash: the job fails with the error; the report covers what exists. A voice refusal is not a crash: it switches the voice (§6.7) and does not count as a fix round.
- 2026-11-27 (#54): a review with `wrong_template` makes an intake round, once per job and never when the caller named the template: intake again without that template, a new `brief.txt`, every checkpoint from facts.json deleted, and the next cut is made from the start with the new template (its notes and patches are not passed on). An approve that lists fact errors is re-asked like one with a blocking FAIL.

2026-12-11 (#113): a fix round copies each review fact error (`shot <n>, <seconds>: <claim>; true: <value>`) into the notes of the shot it names, as extra text in that shot's existing note in `notes-<n>.json` (the §4.1 shape is unchanged). It is worded as the review's claim ("the review says this is wrong ...; it says the value is ..."), never as a fact: a number of the true value that the reference and brief do not state gets "show only numbers the reference states, or leave the number out" and is listed in `ignored_notes`, so the note never contradicts `numbers: reference`. Shots are read only before the first `:`; more than one only after "and", "&" or "shot". An error naming no shot goes to every shot whose lines or picture share at least two of its subject words, one of them a number or a capitalised name; one that matches no shot is listed in `ignored_notes` (the contract has no plan-level note). A fact error alone starts a notes round. When the shot before carries something into a shot, that shot's prompt also gets what the shot before planned to show at the cut, cut at a sentence end; the reference and the shot's own notes win over it.

### 6.2 Intake

One M3 call, thinking off. Input: the request, the optional `template` and `seconds`, and every working template's name and `## about`. Prompt adds cutroom's read-the-request questions (audience, goal, tone, subject kind). Output (zod-checked, one retry on bad JSON):
`{ template: string, fit: "good" | "partial" | "none", reason: string, audience: string, goal: string, tone: string, seconds: number }`.
A request that names a template uses it (fit is still judged), retired or not. A template with `retired: yes` under `## checks` (in the original or the working copy) is left out of the list the model sees and of the intake round that follows `wrong_template` (D27); a model answer that names one is refused like an unknown name; if every template is retired, intake fails with a clear error. `brief.txt` = the request verbatim + three lines (audience, goal, tone); always passed with `--brief-file`.
2026-11-27 (#54): the output adds `subject`, `subject_kind`, `covers` (the words of the chosen about that cover the subject, copied) and `excludes` (its "Not for" words the subject falls under). A fit other than `none` holds only if `covers` is found in the about and `excludes` is empty (blank, null or "none"); otherwise the answer is sent back once with why, and a second miss becomes `fit: none` on that template (D17). The goal names the question, never a predicted answer.
2026-12-10 (#94, D25): the order may carry `facts: [{id, text}]` (1-60, id 1-80 of `A-Za-z0-9._:-`, text 1-600), `research` and `max_seconds` (30-120, >= `seconds`; 90 until 2026-12-11). `research` is `false` when facts are given and `true` when not; `false` without at least 3 facts is a 400. They are stored in `job.json`, the facts and the flag go to the engine as `<run>/facts.json` (`--facts-file`, never on the command line), and `max_seconds` also caps the intake's length. With research off the engine fetches nothing (no model call that names articles, no Wikipedia, no passages added later); the reference is the supplied facts; every non-derived fact on the sheet is a supplied one with its id and text kept exactly (source `supplied`; code puts the text back and drops anything else after the facts step); derived facts (`calc`) stay `derived` and may only use supplied facts. M3 never copies a long caller id (they can be 48 characters): when every supplied id is at least 12 characters and none looks like `s<digits>`, the facts step shows it short aliases `s1`, `s2`, ... in supplied order, code maps them back to the caller's ids before the sheet is checked (a supplied fact repeated on the sheet is dropped, the first stays; an unknown alias is an error; a derived fact may not take an alias), and later steps show aliases too and are mapped back, so `facts.json`, `script.json` and the result keep the caller's ids. Otherwise (one short or alias-like id is enough) every id reaches M3 unchanged, as before #104. The sheet's minimum is 3 facts then (6 with research). With research on and facts given, the facts head the reference and research runs as before.

### 6.3 Gates

Code only. Each gate: `{ name, value, threshold, pass, mode: "block" | "info" }`.
- `format`: ffprobe 1080x1920, 30 fps, an audio stream, duration = timeline total +-0.1 s. block.
- `shipped_failing`: engine log lines `using the last` (a shot or asset shipped failing its validator). block. 2026-11-27 (#54): plus every step that failed in the previous cut whose code (in `reel-v<n>/plan.json`) is unchanged, since a restored checkpoint or a failed redraw logs nothing; the value names the cut it failed in.
- `voice_pitch` (>= 4 st), `music_fit` (engine PASS), `voice_over_music` (10-14 dB): from `audio.json`. block. Kokoro cannot pass `voice_pitch` (measured 2.2-3.9 st on 10 fastreel reels; it ignores tone tags), so a reel voiced by Kokoro can never be approved; it was the last resort so a job still returned a cut, and is out of the default list since the #96 bake-off (§6.7, D21a).
- Frame audit, ported from cutroom `scripts/frame_audit.py` (v1.7): `same_view` <= 14 s, `frame0` detail >= 0.05, `blank` none, `balance`, `flat` <= 60%, `static_band` <= 14 s, `alive` gap <= 3 s and still <= 20%. Caption band left out per the template's `captions:` check. Fastreel's looks differ from cutroom's (dan-koe is flat by design), so per-template modes are set from the 42 local fastreel reels by the rule in D23. Per-template overrides are developer lines in the template's `## checks`: `gate <name>: off | info | <threshold>`.
  2026-11-27 (#13): the D23 rule set the modes. Each template's `info` gates are `gate <name>: info` lines in its original; every other frame gate is `block` at the thresholds above (table in #13). `blank` does not count a sample inside the engine's 0.2 s cut transition at the start of a shot after the first (orchestrator ruling, a measurement fix).
- Length against the target is passed to the review, not gated. 2026-12-10 (#94): when the order has `max_seconds`, `length` (block): the larger of the mp4's ffprobe duration and `film_s` is <= `max_seconds`, so an approved file is never over it; an unreadable file fails. Without `max_seconds` there is no `length` gate.

### 6.4 Review

One M3 vision call per cut, separate from every maker call (it sees only the packet). Packet, as fastreel's `review()` builds it today: brief, target and actual length, the story's question and answer, the asset sheets, and per shot its point, storyboard, lines with times and three frames (20%, 55%, 92%); plus the gate lines, the engine's rejections, and the fact sheet. System prompt: fastreel `prompts/director.txt` + the template's sections (as `guide(...SECTIONS)`) + cutroom director.md items that apply to canvas reels (picture says what the words say; nothing clipped, overlapping, unreadable or under a caption; frame 0 is the subject; name test; on-screen text is true and the right way round; filler is a defect; the ending shows the payoff and holds >= 2 s; at most 6 fixes, each where / what / do). Output (zod):
```
{ approve: boolean, summary: string,
  scores: { hook, clarity, visual, pacing, audio, fit },          // 1-5
  notes: { lines?: { [shot]: { who, text, tone? }[] }, assets?: { [id]: string }, shots?: { [shot]: string } },
  severity?: { [key: "shot <n>" | "lines <n>" | "asset <id>"]: "must_fix" | "polish" },   // D26
  template_patch?: { section, op: "append" | "replace", old?: string, text: string, reason: string }[] }
```
`notes` is exactly fastreel's director schema, so `--apply-notes` takes it unchanged. The prompt asks for a template patch only for a flaw the template's directions cause (it would come back on any topic); reel notes otherwise.

2026-11-27 (#54): each shot's strip adds a frame at its cue word (the stage's `h.cue` timing from timeline.json) and one 0.8 s later, and a full-size frame per shot (at cue + 0.8 s, else 55%) is sent for small text; the fact sheet shows each `calc` (an opaque string) and the packet lists the claims the writer's last fact check flagged (work `script.json`). The prompt says the brief wins on facts and the template on style, adds identity and occlusion checks, and says captions are the engine's. The answer adds `fact_errors?: string[]` and `wrong_template?: string` (§6.1); a null or blank value (M3 sends empty fields rather than leaving them out) is absent, and so is a blank fact error.

2026-12-13 (#129): a malformed `template_patch` entry never ends a job and is never asked again (a re-ask would invite the model to drop a patch that blocks approval). A missing, null or blank `reason` is read as "no reason given" and the entry stays. An entry with no section, an op other than `append`/`replace`, an `append` without text, or a `replace` without `old` or text is unusable: on any answer, the first included, it is left out of `template_patch` and kept as sent, with its problem, in the review's `unusable_patches` (in `review-<n>.json`, `run.json`, the `review.patch_unusable` event and the report). It counts as a template patch for approval, so the cut is not approved (D26), and the rest of the review is kept. A `replace` with empty text is a deletion and usable. A single patch object is read as a list of one; any other non-list value (a non-blank string, a number, a boolean) is recorded as one unusable entry. When only unusable entries exist, the loop-end reason says "n patch(es) unusable". The one retry is left for other flaws. When a review is asked again for another reason (a fact error, an approve against a blocking gate, an unusable answer) the later answer replaces the earlier one whole, as before #129. A null or blank `template_patch`, `severity` or line `tone` is absent. A malformed `approve`, `scores`, `notes`, `fact_errors` or an unknown key is still an unusable answer.

2026-12-11 (#109, D26): every note has a severity, `must_fix` or `polish`, in the review's `severity` map (keys `shot <n>`, `lines <n>`, `asset <id>`; an unknown key is an unusable answer). `must_fix` is only: a wrong fact; unreadable, clipped or overlapping text a viewer notices; a broken, blank or frozen shot; an audio problem; a length over the cap. A note without an entry is `must_fix`, so a review recorded before D26 never approves by accident. A cut is approved only when the review says `approve: true`, no blocking gate FAILs, there is no fact error, no note counts as `must_fix` and the review says no `wrong_template` and carries no `template_patch` (a patch counts as a `must_fix` note). `approve: false` is never approved, even with only polish notes; when the review says no but marks nothing that blocks, it is asked once more ("mark the note that blocks publication must_fix, or set approve true"), and a contradiction that remains is not approved. What counts as `must_fix`: a note the map does not mark `polish`; every `lines <n>` note whatever the map says (the prompt allows line changes only for a wrong fact or a line the picture contradicts); a note marked `polish` whose text has a defect word (word-bounded: clipped, clipping, cut off, overlapping, overlaps, unreadable, illegible, frozen, blank, wrong fact, number, label or place); a failing blocking gate blocks on its own. When two severity keys collapse to one, `must_fix` wins. Severity keys are read case-insensitively and with `shots`/`shot_`/`lines`/`line` variants; a key that still names no note is an unusable answer. Old reviews: `approved` is recomputed on read and the rule is stricter than the old one, so a recorded job can only go from approved to not approved. Polish notes of an unapproved cut go to the next fix round with the must-fix ones; an approved cut ends the job. Lines the review writes are checked by the writer's fact check (`engine/prompts/factcheck.txt`, one M3 call per notes round with line notes, step `review-lines-<n>`) before `notes-<n>.json` is written: a shot whose new lines have a wrong or unsupported claim keeps its old lines, and an unusable answer, an M3 error, or a problem naming no readable shot drops every line note (a shot key such as `SHOT 2` or `shot_2` is read as its digits). `cutroom review <run-folder> --cut <n>` reviews a recorded cut again with the same code and writes `review-<n>-rerun.json` and `review-<n>-rerun/` beside the originals (it never overwrites or deletes).

2026-12-11 (#122): the review is sent the plan's storyboard as the plan, which may be outdated; it judges the frames and the lines, a fact error must cite what is on screen or said, and a fact error whose "true" part is the claim again (after the `shot n, t:` prefix, case and quotes ignored, `.` `-` `−` kept; equal or whole words inside it) makes the review be asked once more ("state what is wrong on screen or in the lines and the correct value, or remove it"; event `review.fact_error_restated`). The second answer is kept as it comes; code never drops a fact error, and the first answer's fact errors stay in `review-<n>.json` as `first_fact_errors` (a re-review reports `restated` too). A fix round adds a `must_fix` shot note, naming the failing check, for every shot in the cut's `shipped_failing` that the review gave no shot note, and drops a line note equal to the shot's current lines. Approval rules are unchanged.

### 6.5 Best cut

Order: fewest blocking FAILs, then highest score sum, then the later cut. Approved with no blocking FAIL ends the job early with that cut.
2026-11-27 (#54): a fact error blocks: approved means no blocking FAIL and no `fact_errors` (and, since D26, no `must_fix` note), and the order is approved, then no fact error, then fewest blocking FAILs, then highest score sum, then the later cut (a factually wrong cut never beats a correct one).
2026-12-10 (#94): a cut that fails the `length` gate ranks after every cut that does not, ahead of the blocking-FAIL count, so a cut within the cap is always chosen over one over it.
2026-12-11 (#122): the fact errors are counted, not just present: the order is approved, then fewest fact errors, then within the length cap, then fewest blocking FAILs, then fewest `must_fix` notes, then highest score sum, then the later cut. Job 5's cuts 2 to 4 tied on "has a fact error" and the later cut 4 (3 errors) beat cut 2 (1).
2026-12-11 (#122): grading a template patch (§5.3) compares the two cuts without the `template patch` must-fix note, so a patch is not held against the cut that asked for it.

### 6.6 Language model client

`fetch` to `https://api.minimax.io/anthropic/v1/messages`, Bearer `MINIMAX_API_KEY`, streamed like the engine's `m3Request` (no header timeout), retries network errors with growing waits, waits on quota error 2056, returns text + usage; price from the engine (`in 0.30, cached 0.06, out 1.20` USD per M tokens). No SDK.

2026-12-13 (#135, D28): `CUTROOM_LLM_MODEL` (unset: MiniMax-M3 as above; a value with `/`: an OpenRouter model id at `https://openrouter.ai/api/v1/messages`, Bearer `OPENROUTER_API_KEY`) and `CUTROOM_LLM_PROVIDER` (an OpenRouter provider slug, sent as `provider: {only: [slug], allow_fallbacks: false}`) choose the model of every creative step and every harness call. Model, endpoints, price table, request body and HTTP error classes are one definition, `engine/llm.mjs`, imported by `engine/asset_reel.mjs`, `engine/cost_report.mjs` and `src/minimax.ts`/`src/config.ts` (a test fails if either side grows its own copy). The harness gives its engine child the same two values (the environment or `CUTROOM_ENV_FILE` carry them to a standalone engine). A call costs its response's `usage.cost` when there is one, else tokens times the table price (cached tokens are not part of `input_tokens`, the Anthropic format, so each is priced once); a model with no table entry is refused at start, never priced as MiniMax. Prices (USD per M): MiniMax-M3 in 0.30 / cached 0.06 / out 1.20; `deepseek/deepseek-v4.1-flash-1017` in 0.15 / cached 0.003 / out 0.60. Thinking off is `thinking: {type: "disabled"}`, effort is `thinking: {type: "adaptive"}` plus `output_config.effort`: the same for both services, which OpenRouter maps to its `reasoning` setting. OpenRouter HTTP 402 (out of credits) is not retried; 429 and mid-stream errors are retried like MiniMax's; the quota wait (2056) is MiniMax only. `calls.json`, `reel-summary.json`, `run.json` (`llm: {model, provider}`) and `report.md` name the model; older files without it are MiniMax-M3. An empty `CUTROOM_LLM_*` value in the environment beats the env file, and the harness always gives its child both values, so the two sides never run on different models. HTTP 401, 402, 403 or 404 from the model service (a bad key, no credits, an excluded provider) cannot be fixed by a retry or another step: the engine stops with that message at once (no step may swallow it) and keeps its finished checkpoints, so a resume continues. A job resumed under another model records the last one in `run.json`; no event marks the change (not done). The result contract (`docs/contract.md`) is unchanged.

### 6.7 Voice fallback

Every engine voice goes through OpenRouter (`/audio/speech`), except ElevenLabs, which the engine calls directly when `ELEVENLABS_API_KEY` is set. Any provider can be out of credits, so the voice is an ordered list, `CUTROOM_VOICE_MODELS` (engine `--voice-model` keys; default `gemini-tts, mai, eleven-v4-turbo, heygen-paid, qwen-tts`, the models that passed the 2026-12-10 bake-off (#96), each with a narrator and a second voice at 4 st or more; development starts with the cheapest, AGENTS.md). Measured pitch spread, best voice of each: eleven-v4-turbo 6.19 st, qwen-tts 4.96, mai 4.83, heygen-paid 4.79, gemini-tts 4.71. Fish Audio had one passing voice each and is out. The other keys (`eleven-v4`, `eleven-v3`, `minimax`, `kokoro`, free `heygen`, the fish models, `local`) stay in the engine so old checkpoints resolve, but are in no default list; kokoro measured 2.2-3.9 st and cannot pass the gate.
- A cut runs with the first model not yet ruled out for this job.
- The engine stops with a voice refusal: its log's `FAILED` line matches `(OpenRouter|ElevenLabs) speech <id> HTTP 4xx` (the engine's own error format, `engine/audio.mjs`; a 429 counts too, because the engine retries 429 itself before it stops). That model is ruled out for this job only; every new job starts from the top of the list again, so credits added later are picked up with no config change (the keys stay the same). The same cut reruns with the next model (the engine resumes from its checkpoints and voices again). This is not a fix round.
- A blocking `voice_pitch` FAIL: the next fix round also switches to the next model not yet tried (the voice cannot be fixed by notes).
- No model left: the job fails with every refusal listed. Never a silent default.
- The model of every cut, and every switch and why, go into events and run.json.
- Music (changed 2026-12-10, §1): Lyria 3 first (OpenRouter; the clip model for a reel of 30 s or less, the pro model above), every Lyria track saved in `$CUTROOM_VAR/music-library/` (`<sha256>.mp3` and one `index.jsonl` line); when Lyria fails or its track does not fit, the saved Lyria tracks and the CC BY library are searched; then the procedural synth. `--music-source library` is that whole chain, `lyria` is Lyria then the synth, `synth` is the synth. `CUTROOM_OPENROUTER_URL` replaces the OpenRouter base URL for tests only. 2026-12-11 (#112): the choice in `music.json` is reused only if it passes `music_fit` measured again at the new film length (the track must still cover the film); otherwise only the free chain runs again (the saved Lyria tracks, then the CC BY library), with the failing choice kept as a candidate so a real track still beats the synth: a job buys at most one Lyria track. The procedural synth is not measured, so its `music.fit` is a stated fail (`pass: false`, `reason: procedural synth is not measured`) and the `music_fit` gate fails for it, as it did before with `pass: null`. A reel on the synth cannot be approved. A failed CC BY library search is logged on one line with its error. 2026-12-13 (#131): when no real track passes `music_fit` as it is, the engine rides the level of the best candidates (`shapeTracks` in `engine/audio.mjs`): a smooth gain curve on the chosen window, at most +6 dB lift and -6 dB cut, at most 1.5 dB per second, no lift where the music is under -50 dB. The shaped copy is `music_shaped.wav` in the work folder (the library file is never changed), and `music_fit` is measured again on that file, so no threshold moves. A track that passes as it is, or a saved or library track that passes, is always preferred and never shaped; a track that cannot pass within the bounds stays a fail. `music.json` and `audio.json` (`music.shaping`, `null` when none) record `applied`, `original_file`, `max_lift_db`, `max_cut_db`, `max_slope_db_s` and the fit `before` the ride. A reused choice is measured again on its shaped file; if it no longer fits (new length or payoff) it is shaped again from the original, never from the shaped copy. When the shaped file is gone (deleted, or the work folder moved), the original is tried first, and only then the free chain; nothing is bought again. `fitTrack` picks a start that passes before one that only scores higher. A shaped CC BY track's credit line ends with `(edited: cut and level adjusted)`.

## 7. Run record

`var/runs/<job-id>/` (job id: `YYYYMMDD-HHMMSS-<slug>`):
- `job.json`: request, status (`queued | running | done | failed`), stage, timestamps, error.
- `brief.txt`, `notes-<n>.json`, `review-<n>.json`, `engine-<n>.log`, engine outputs (`reel-v<n>/`, `reel-work/`, `reel-summary-<n>.json`).
- `events.jsonl`: one line per event `{ t, stage, event, data }` (sync, intake, engine start/end, gate results, review, patch, selection, errors).
- `run.json`: everything needed later to find what failed and where: request, intake, git commit, template name + working sha per cut, per cut (dir, film_s, wall_s, engine cost and tokens by phase from the summary, gates, review scores, summary, notes or patch applied, engine rejections), harness calls (step, tokens, USD), selected cut and why, totals.
- `report.md`: the human summary of run.json (selected cut, why, scores, gates, what is still wrong, cost, time, credits line, flags such as `fit: none` or a sync conflict).

`var/runs/index.jsonl`: one line per finished job (id, date, template, sha, fit, cuts, selected, approved, blocking FAILs, cost, wall) for cross-run analysis. Developers read these and `var/templates/history/` when improving originals with `/fix-template`.

## 8. Service

- CLI (`npm exec --no-install cutroom -- <cmd>` or `node src/cli.ts`): `make "<request>" [--template k] [--seconds n]` (runs one job in the foreground, same code path), `serve`, `status <id>`, `sync`.
- HTTP (`node:http`, no framework): `POST /reels {request, template?, seconds?}` -> 202 `{id}`; `GET /reels/:id` -> job status, stage, cuts so far, report when done; `GET /reels/:id/reel.mp4` (selected cut); `GET /reels/:id/report` (run.json); `GET /reels/by-request/:request_id` (the job of a `request_id`, answered like `GET /reels/:id`); `GET /reels/:id/result` (D25: the publish-ready result, derived from the files of the selected cut, contract in `docs/contract.md`); `GET /health`. `POST` takes an optional `request_id` (D25): the id is kept in `job.json` and in `var/requests/<sha256(id)>.json` (an index, rebuilt from `job.json` when missing); the same id with the same body (sha256 of the canonical body) returns 200 `{id, existing: true}` and queues nothing, another body is 409. Bearer `CUTROOM_API_TOKEN`; binds `CUTROOM_HOST:CUTROOM_PORT` (default 127.0.0.1:8080).
- Queue: jobs are files in `var/runs`; one worker takes the oldest `queued`. On start, a job left `running` is resumed (the engine resumes from checkpoints).
- `var/engine.lock` keeps every CLI and service process to one engine run at a time on a machine. It records the harness pid and the engine child's pid; it is stale only when the engine pid is gone. On shutdown the harness stops its engine's process tree; on start, a live engine pid in the lock was started by a harness, so its tree is stopped (`taskkill /PID <pid> /T /F` on Windows, the process group on Linux, where the engine is spawned detached) before the job resumes. Two writers never share one `--out`.
- Voice: `CUTROOM_VOICE_MODELS` (§6.7).

## 9. Linux

Node 22 LTS (>= 22.18, runs `.ts` by type stripping, no build step), FFmpeg, Google Chrome (`CHROME_PATH`), the bundled fonts, `npm ci`, `.env` at the repo root (or `CUTROOM_ENV_FILE`). Verified in WSL Ubuntu on the dev machine. `studio/` is not needed to run. Deploying to the VM (service unit, hosting) is out of scope for now (D22).

## 10. Known risks

- Self-review: M3 reviewing M3 tends to approve. Guard: gates the review cannot waive; the review sees only the packet.
- Template drift: patches change every later reel. Guards: D16, the topic-word check, the history with before/after grades, sync conflict flags.
- A template round from the script costs about one full reel (fastreel: $0.25-0.35, 10-15 min); worst case 4 cuts per job.
- Frame-audit thresholds come from cutroom's looks. 2026-11-27 (#13): per-template modes were set by the D23 rule on the 42 fastreel reels. A template with few reels (2 for most) or none (toon3d-story-2d) may still block on a look it was designed for; the guard is a developer `gate` line.
