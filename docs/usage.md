# Using cutroom-v2

How to make a reel, what you can ask for, where the output lands and how to read it. Setup and Linux installs: [README](../README.md). Architecture: [design.md](design.md).

## What a job does

One request becomes one job:

1. **Intake** (one MiniMax-M3 call) reads the request and picks a template. It also sets the audience, goal, tone and target length.
2. **Cut 1:** the engine writes, draws, voices, scores and renders the reel.
3. **Gates and review:** 12 measured gates check the mp4, then an M3 vision review grades it.
4. **Fix rounds** run if the cut is not approved and something that blocks it can be fixed, up to 3, and each one makes a new cut:
   - a *notes* round re-runs from the engine's checkpoints with the review's blocking fixes only (`polish` notes are never sent);
   - a *template* round patches the working template, only for a blocker that came back (a kit that ships failing, or a blocking gate that failed in two cuts running); the job undoes the patch when it ends if the next cut was not better;
   - a *voice* round switches voice;
   - an *intake* round (at most once, only when you did not name the template) picks another template when the review finds the template cannot show the subject, and starts the reel over.
5. **The best cut** is selected and the job writes `run.json` and `report.md`. Best means approved first, then no fact error found by the review, then the fewest blocking gate FAILs, then the highest review score, then the later cut.

A job ends `done` even when no cut is approved: you still get the best cut and a report that says why it was not approved. It ends `failed` when an error stops it: the engine exits non-zero twice on a cut, the writer gives up, or every voice is refused. Cuts made before the error stay recorded, and the best of them is still selected and served (report.md flags the failure).

**Cost and time.** The five CP5 jobs (2026-11-27, four cuts each) took 10-24 minutes and cost $0.27-0.55 each. Real jobs cost money: there is one engine run at a time per machine (`$CUTROOM_VAR/engine.lock`), and other jobs wait their turn.

## Make a reel

### From the CLI

```sh
node src/cli.ts make "How does a microwave oven actually heat your food?"
node src/cli.ts make "Why is Point Nemo so remote?" --template globe-zoom-explainer --seconds 40
```

`make` runs in the foreground, prints progress, and ends with the run folder and the report path. Exit code 0 means the job is done; 1 means it failed (the error is printed).

### Approve the look before the video is made

Almost all of a cut's money is spent before the video: in a recorded run $0.231 of the cut's $0.239 was spent by the time the stills exist. The render is local and free and the music is small. So stopping at the stills does not save cut 1. It saves what follows when you dislike the look: the review and the fix rounds (cut 1 is roughly 30 to 40% of a four-cut run). Add `--stills` to look first. It is off by default, and the HTTP API never sets it.

```sh
node src/cli.ts make "How does a microwave oven actually heat your food?" --stills
```

The run does the intake, script, voice, plan and drawing, then stops. It saves one full-size still per shot (at the cue word plus 0.8 s, the moment the review looks at; 55% of the shot when it has no cue) and a contact sheet with the shot numbers, prints their paths and the cost so far (the intake call included), and ends with the line to continue. No music is bought and no video is made.

```
contact sheet: ...\runs\<id>\reel-stills\contact-sheet.jpg
still: ...\runs\<id>\reel-stills\shot-01.jpg
cost so far: $0.214
to finish this run from its saved work: cutroom continue <id>
```

Open the sheet. If you like the look, finish the same run:

```sh
node src/cli.ts continue <id>
```

`continue` takes the script, voice, plan, kit, assets and shots from the run's checkpoints, buys the music, renders, and then the normal review and fix rounds follow. The cost so far is counted in the job's total as "earlier attempts". The voice is made before the stop (it is needed for the timing) and kept in `$CUTROOM_VAR/cache/voice`, so it costs once. If you do not like the look, start a new `make`; a waiting run costs nothing more and is left as it is.

If `continue` crashes (the PC restarts, you close the window), run `continue <id>` again: it takes over its own dead run from the checkpoints, and `serve` would finish it too. If `continue` ends `failed`, that is final, like any failed job: start a new `make`. Two `continue`s on one run are refused: the second says it is already being continued.

A run waiting for you has `status: waiting` and `stage: stills` (`status <id>`). It is not failed and not done, and `serve` never takes it or resumes it at start. The HTTP API shows such a run as `running` at stage `stills` and has no result for it.

Other commands:

| command                       | what it does                                                                        |
| ----------------------------- | ----------------------------------------------------------------------------------- |
| `node src/cli.ts status <id>` | Prints the job's status, stage, error and folder.                                   |
| `node src/cli.ts continue <id>` | Finishes a run that is waiting for its stills (`make --stills`).                  |
| `node src/cli.ts sync`        | Brings `$CUTROOM_VAR/templates` in line with `templates/` and prints what changed.  |
| `node src/cli.ts serve`       | Starts the HTTP API and the queue worker.                                           |

Never run a bare `npx cutroom`: that name belongs to an unrelated public npm package.

### From the HTTP API

Start `node src/cli.ts serve`. It needs `CUTROOM_API_TOKEN` and listens on `CUTROOM_HOST:CUTROOM_PORT`, by default `127.0.0.1:8080`. Every route except `/health` needs `Authorization: Bearer <token>`.

```sh
T="Authorization: Bearer $CUTROOM_API_TOKEN"
curl -H "$T" -H "content-type: application/json" \
  -d '{"request":"How small is an atom compared to a grain of sand?","template":"kurzgesagt","seconds":45}' \
  http://127.0.0.1:8080/reels
# 202 {"id":"20261127-060125-how-small-is-an-atom-compared-to-a-grain"}

curl -H "$T" http://127.0.0.1:8080/reels/<id>                  # poll: status, stage, cuts so far
curl -H "$T" http://127.0.0.1:8080/reels/<id>/report           # the full run.json
curl -H "$T" -o reel.mp4 http://127.0.0.1:8080/reels/<id>/reel.mp4
curl http://127.0.0.1:8080/health                              # {"ok":true}, no token
```

**`POST /reels` body:** JSON, at most 512 KB, no other fields allowed.

| field      | required | rules                                                                      |
| ---------- | -------- | -------------------------------------------------------------------------- |
| `request`  | yes      | 1-4000 characters, passed to the engine word for word                      |
| `template` | no       | a template name (see [Templates](#templates)); an unknown name returns 400 |
| `seconds`  | no       | 30-90                                                                      |
| `max_seconds` | no    | 30-120, at least `seconds`; adds the blocking `length` gate (below)         |
| `facts`    | no       | 1-60 of `{id, text}`: id 1-80 characters of `A-Za-z0-9._:-`, unique; text 1-600 characters |
| `research` | no       | boolean; `false` when `facts` is given, `true` when not; `false` needs 3 or more facts |

**Facts from the caller.** With `facts` the reel is written from them and the engine looks nothing up. With `research: false` (the default when facts are given) the engine makes no network call for references: the reference is your facts, the fact sheet holds only those (same id, same text, `source` `supplied`) plus derived facts the engine computes from them (`source` `derived`, which a caller can treat as not its own claims), and the sheet may use as few as 3. A fact that is not supplied never reaches the sheet; the code drops it. With `research: true` and facts, your facts are added to the reference and research runs as usual. From the CLI: `make "..." --facts facts.json [--research true|false]`, where the file is a JSON array of `{id, text}`; `--max-seconds <n>` is the cap.

**Length cap.** With `max_seconds` the intake never picks a longer target, and the `length` gate fails a cut whose mp4 (ffprobe) or `film_s`, whichever is larger, is over it. A cut that fails a blocking gate is never approved and ranks like any other blocking FAIL.

**`GET /reels/<id>`** returns `id`, `status`, `stage`, `created`, `started`, `finished` and `error`.
- **`cuts`:** one entry per cut made so far, with `n`, `template`, `film_s`, `wall_s`, `usd`, `blocking_fails` and `review {approve, scores}`.
- **`report`:** null until the job ends, then `approved`, `selected`, `loop_end`, `totals` and `error`.

**`request_id`** (optional, 1-128 characters of `A-Za-z0-9._:-`) makes `POST /reels` safe to repeat: the same id with the same body returns `200 {"id": ..., "existing": true}` and queues nothing; the same id with another body returns 409. `GET /reels/by-request/<request_id>` answers like `GET /reels/<id>`, or 404. `GET /reels/<id>/result` is the publish-ready result (404 until the job is done or failed with a selected cut). Every field is in [contract.md](contract.md).

**`GET /reels/<id>/reel.mp4`** serves the selected cut. It returns 404 until a cut is selected.

**Status codes:**

| code | meaning                                                    |
| ---- | ---------------------------------------------------------- |
| 200  | `request_id` already known, same body: the first job       |
| 202  | job queued                                                 |
| 400  | bad body, with the reason in `error`                       |
| 401  | missing or wrong token                                     |
| 404  | unknown id or request id, or no report, reel or result yet |
| 409  | `request_id` reused with a different body                  |
| 413  | body over 32 KB                                            |
| 500  | internal error; the details go to the server's stderr only |

**Job states:**
- **`status`** is `queued`, `running`, `done` or `failed`.
- **`stage`** says where a running job is: `queued`, `sync`, `intake`, `cut-<n>`, `gates`, `review-<n>`, `round-<n>`, then `done` or `failed`.

Jobs run one at a time in the order they were posted. Ctrl+C or SIGTERM on `serve` kills the engine's process tree. After a crash of `serve` itself, the engine can keep running (and spending) until the next `serve` or `make` takes `engine.lock`, which kills the orphaned engine first. The next `serve` resumes the job that was running, from its last checkpoint.

## Writing a good request

- **One subject, one question.** "Why is a day on Venus longer than its year?" works better than a list of topics.
- **Say what kind of reel you want** when it isn't obvious: "a funny 30-second sketch about...", "explain to a 10-year-old...". Intake reads the audience, goal and tone from the request.
- **Name a template when you know which one fits.** Intake picks one otherwise, and sometimes picks badly. In CP5 it routed a scale question to a template that failed; the same request with `template: kurzgesagt` worked.
- **Length:** the CLI clamps `--seconds` to 30-90; the API returns 400 outside 30-90. Without a length, intake uses one the request states, else picks 30-90 s for the subject (45 s if it gives none). A template with `length: <a> - <b>` under `## checks` keeps it in that range (`breakdown-explainer`: 70-80 s).
- **Fit:** check the intake's `fit` in the report. `none` means no template really suits the request, and the report flags it (the CP5 ad request got a poor-fitting template with fit `none`). Rephrase the request or name a template.
- **Plain text only.** The request goes into the engine as the brief, so put no instructions to the harness in it.

## Templates

These are the originals in `templates/`. A job always uses the working copy in `$CUTROOM_VAR/templates/`.

| template                        | use it for                                                                                  | not for                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `breakdown-explainer`           | "how does it do that?": one thing followed through an organ, machine, device or procedure  | abstract ideas, stories, history, comedy                  |
| `comic-story`                   | a character living through a real experience (a condition, habit, job), with true facts     | machines or anatomy part by part                          |
| `countryball-map-story`         | wars, independence, borders, empires, treaties: countries on a map                          | machines, biology, personal stories                       |
| `dan-koe`                       | ideas, principles, mental models, habits, life and work lessons (minimal line art)          | machines, history, news, products, data, stories          |
| `globe-zoom-explainer`          | places, distances and extremes on Earth: coordinates, routes, time zones, map distortion    | machines, history without a map, biology                  |
| `kurzgesagt`                    | sizes, distances and numbers in space, nature, the body, physics: how big, small, far, many | history, people, machines, procedures                     |
| `low-poly`                      | true, emotional or strange stories of animals, people, places, odd events (PS1 look)        | mechanism explainers, data, lists, how-tos                |
| `lowpoly-chain-explainer` (retired) | families of kinds that differ by one change each, methods built step by step                | character stories, history, recipes, anatomy              |
| `lowpoly-cutaway-explainer`     | how a machine, device, organ, natural feature or building works inside                      | stories, history, many-thing comparisons, maps            |
| `minecraft`                     | how a thing is built or grew in stages, block by block                                      | comparisons, history with no physical result, ideas       |
| `mirror-parable` (retired)      | an everyday small case that mirrors and explains a big real thing                           | (no exclusions listed)                                    |
| `pixel-sim-explainer`           | explosions, collapses, chain reactions, outbreaks: a micro cause with a macro effect        | anatomy, procedures, history, stories                     |
| `sourced-cutaway-explainer`     | energy, industry, infrastructure, geology: "how does X really work / how is X made"         | stories, comedy, history, lists of kinds                  |
| `speedramp-mechanism-explainer` | machines whose cycle is too fast to see (motors, pumps, printers, screens)                  | slow processes, history, biology                          |
| `stick-figure`                  | everyday "why do people...?", myths with a real reason, body quirks, "what would happen if" | machine breakdowns, many-item comparisons, long stories   |
| `toon3d-story`                  | funny true anecdotes with a twist (a loophole, a lucky deal, an odd bet), real 3D toon look | mechanism explainers, lists, data, sad stories            |
| `toon3d-story-2d`               | the same stories in a toon-shaded cartoon look                                              | mechanism explainers, lists, data, sad stories            |

Each template's `## about` section in `templates/<name>.md` is the full description, and it is what intake reads when it chooses.

**Retired** templates (`retired: yes` under `## checks` in the original or the working copy: `lowpoly-chain-explainer`, `mirror-parable`) are never offered or picked by intake or by an intake round. Name one with `--template` or the order's `template` and it still works; so do resume and re-review. The engine's own template pick (when you run the engine by hand without `--template`) ignores the mark. To bring one back, remove the mark from the original and from any working copy the sync kept (a patched copy keeps its own mark).

**Working copies and patches.** The harness never writes to `templates/`. A template round patches the working copy and keeps the version before the patch in `$CUTROOM_VAR/templates/history/<name>/<k>.md`, with `<k>.json` holding the patch, its reason and before/after grades. Later jobs on that var use the patched copy. To go back to the original, delete `$CUTROOM_VAR/templates/<name>.md` and run `node src/cli.ts sync`: a missing copy is copied fresh from the original.

**Sync.**
- **New original:** copied into the var.
- **Changed original, copy never patched:** the copy is replaced.
- **Changed original, copy patched or edited:** reported as a `conflict`, and the copy is kept. `sync` exits 1, and `serve` logs the conflict.
- **Deleted original:** the working copy is left (and kept in the manifest) until you remove it by hand.

New templates and fixes to originals are developer work in Claude Code: the `/new-template` and `/fix-template` skills.

## Language model

Every creative step and every review call uses one language model, MiniMax-M3 on api.minimax.io unless you set `CUTROOM_LLM_MODEL`. Both settings go in the environment or in `.env` (`CUTROOM_ENV_FILE`); the engine gets the same values as the harness.

| setting                | meaning                                                                                                                                      |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `CUTROOM_LLM_MODEL`    | Unset: MiniMax-M3, key `MINIMAX_API_KEY`. A value with a `/` is an OpenRouter model id (openrouter.ai/api/v1/messages), key `OPENROUTER_API_KEY`. |
| `CUTROOM_LLM_PROVIDER` | Optional OpenRouter provider slug. The request carries `provider: {only: [slug], allow_fallbacks: false}`, so no other provider answers. A provider your OpenRouter account excludes (for example, under its setting against training on paid data) answers HTTP 404, so the job stops: pick one your account allows. |

Example, the whole job on DeepSeek served by DeepInfra (fp8):

```
CUTROOM_LLM_MODEL=deepseek/deepseek-v4.1-flash-1017
CUTROOM_LLM_PROVIDER=deepinfra/fp8
OPENROUTER_API_KEY=...
```

- Only the chosen service's key is needed; a missing one is named (`missing OPENROUTER_API_KEY`), never printed.
- Cost: the price the response reports (OpenRouter's `usage.cost`) when there is one, else the table in `engine/llm.mjs` (USD per million tokens: MiniMax-M3 in 0.30, cached 0.06, out 1.20; `deepseek/deepseek-v4.1-flash-1017` in 0.15, cached 0.003, out 0.60). A model with no table entry is refused at start; add its prices to the table first.
- Thinking is off by default and `--effort` turns it on, the same two request forms for both services (`thinking: {type: "disabled"}`, or `thinking: {type: "adaptive"}` with `output_config: {effort}`). OpenRouter maps them to its `reasoning` setting: [docs](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens).
- `run.json` has `llm: {model, provider}` and `report.md` a `Model:` line. The provider is the pinned one, else the one the response names. Run files from before this have no `llm` and count as MiniMax-M3.
- OpenRouter out of credits (HTTP 402), a rejected key (401), a flagged request (403) or an excluded provider (404) stops the job at once with a message naming OpenRouter; the engine keeps its finished checkpoints, so a resume continues. The MiniMax Token Plan wait (error 2056) applies to MiniMax only.
- The fixed prompts, checks and approval rules do not change with the model.

## Voices

The engine picks a voice from `CUTROOM_VOICE_MODELS`, a comma-separated list tried in order. If a voice is refused (no credit, rate limit) or fails the pitch gate, the job moves to the next one.

| key               | model                    | billed to                  | measured (bake-off, 2026-12-10) |
| ----------------- | ------------------------ | -------------------------- | ------------------------------- |
| `gemini-tts`      | Gemini 3.8 Flash TTS     | OpenRouter                 | Puck 4.71 st, Charon 4.58       |
| `mai`             | Microsoft MAI-Voice-2.1  | OpenRouter                 | jasper 4.83 st, iris 4.81       |
| `eleven-v4-turbo` | ElevenLabs v4 turbo      | OpenRouter                 | chris 6.19 st, george 5.63      |
| `heygen-paid`     | HeyGen Voice 1 Turbo     | OpenRouter (cheap)         | lucian 4.79 st, meredith 4.67   |
| `qwen-tts`        | Qwen-Audio-3.1-TTS Flash | OpenRouter (cheapest)      | brian 4.96 st, eric 4.78        |

- **Default** (when `CUTROOM_VOICE_MODELS` is unset): `gemini-tts, mai, eleven-v4-turbo, heygen-paid, qwen-tts`. Every voice goes through OpenRouter; `OPENROUTER_API_KEY` is enough (D21 amended, design §1).
- **Development list,** cheap first: `qwen-tts,heygen-paid,gemini-tts,mai,eleven-v4-turbo`.
- **Bake-off (#96):** `OPENROUTER_API_KEY=... node studio/tools/voice_bakeoff.mjs --out <dir>` speaks the same 4 lines in 4 voices of each candidate (`--models a,b` picks some, `--max-usd` stops it, default 3) and writes `results.md` and `results.json`: pitch spread, words per second, cost (about $0.15 for all seven). A model must have a narrator and a second voice at 4 st or more to be in the default list. Fish Audio (`fish-drama`, `fish-s3-free`) had one such voice each, so it is out.
- **Still known, in no default list:** `eleven-v4`, `eleven-v3`, `minimax`, `kokoro`, `heygen` (the free tier), `fish-drama`, `fish-s3-free`, `local`. The keys stay in the engine so old checkpoints and runs resolve; name one in `CUTROOM_VOICE_MODELS` to use it. `kokoro` never passes `voice_pitch`, so a Kokoro cut is never approved. With none of the five answering, a job fails with every refusal listed.
- Through OpenRouter there are no word timestamps: word times are estimated from each word's share of the line's letters, so cues may drift.

## Approval rule

`CUTROOM_APPROVAL` says what approves a cut (D34):

- **`review`** (the default): D33. The six scores add up to 15 or more, and there is no must-fix note, fact error, blocking gate FAIL or wrong template. Up to 3 fix rounds.
- **`render`**: KnowScroll's MVP. A cut is approved when it plays: the `format` gate passes, and the `length` gate when the request set `max_seconds`. The job ends at the first such cut, so one cut and no fix round. The review and the gates still run and are written in the report and `run.json`, so a weak reel can be found later.

The rule is stored on each cut. A job made under `render` and resumed after a restart under `review` keeps `render` for the cuts already made.

## Where the output goes

Everything a job writes is under `$CUTROOM_VAR` (default `<repo>/var`, never committed):

```
$CUTROOM_VAR/
  runs/
    index.jsonl                 one line per finished job: id, date, template, fit, cuts, selected, approved, cost, time
    <id>/                       one job; <id> = <yyyymmdd-hhmmss>-<request slug>
      report.md                 read this first: verdict, selected cut, intake, cuts table, gates, fixes, costs
      run.json                  the full record (design §7): every cut, gate, review, round, voice switch, cost
      job.json                  status, stage, timestamps, error (what the API's status route reads)
      reel-v<n>/reel.mp4        cut n: 1080x1920, 30 fps, AAC; the selected one is named in report.md
      reel-stills/              only with `make --stills`: shot-<k>.jpg and contact-sheet.jpg
      reel-v<n>/CREDITS.md      the sources and licences used in that cut
      reel-v<n>/audio.json      voice and music measures (pitch spread, music fit, voice over music)
      review-<n>/shot<k>.jpg    the frames the review looked at
      review-<n>.json           the review: approve, scores, fixes with severity (`dropped_notes`: must-fix notes the full-size frames contradict, with the reason; `softened_notes`: those that are real but small, now polish; `dropped_shapes`: complaints about the shape of a chart's curve that the drawn curve disproves; `first_fact_errors`: the first answer's fact errors, kept when a fact error restated its claim and the review was asked once more)
      notes-<n>.json            the fixes sent into cut n
      engine-<n>.log            the engine's log for cut n
      calls-<n>.json            the engine's model calls and token costs for cut n
      events.jsonl              every harness event, in order
      loop.json                 the fix loop's saved state (for resume)
      brief.txt                 the brief passed to the engine
      reel-work/                the engine's checkpoints (plan, script, assets, shots, music)
  templates/                    working copies, manifest.json, history/, sync.log
  cache/                        the engine's cache (voice clips, music)
  music-library/                every track Lyria 3 made: <sha256>.mp3 plus index.jsonl (sha256, file, model, prompt, mood, bpm, length_s, created, job); later jobs reuse a matching track when Lyria fails
  engine.lock                   present only while an engine runs
```

With the API, `reel.mp4` and `report` serve the same files, so you never need the folder. With the CLI, `make` prints the folder.

## Reading the result

**`report.md`**, from the top:
- **Flags:** not approved, intake fit `none`, a review that found the template wrong, sync conflicts, a failure, no cut produced.
- **Selected cut:** which cut, why it was picked, its template, voice and film length, and the review's summary.
- **Loop:** why the fix rounds stopped.
- **Intake:** the template, fit, audience, goal, tone and target length.
- **Cuts:** one row per cut with template, voice, score sum, blocking FAILs, fact errors, approved, film, wall time and cost.
- **Fix rounds:** one line per round.
- **Scores and gates:** the review's scores and the gate table for the selected cut.
- **Still wrong:** for the selected cut, its failing gates, its fact errors, the steps shipped failing (with the cut they first failed in), and the review's fixes that were not applied.
- **Voice switches, credits, cost and time.**

**Gates.** Gates are measured in code. A `block` gate that fails stops a cut from being approved. An `info` gate is reported only. The first 5 gates are always `block` at the thresholds shown. The 8 frame gates (`same_view` to `black_area`) can be set per template by `gate <name>: off | info | <threshold>` lines in its `## checks`; the thresholds shown are their defaults.

| gate               | passes when                                                                     |
| ------------------ | ------------------------------------------------------------------------------- |
| `format`           | 1080x1920, 30 fps, has audio, length = timeline +-0.1 s                         |
| `shipped_failing`  | no shot or asset shipped after failing the engine's own validator, in this cut or unchanged since an earlier one |
| `voice_pitch`      | the voice's pitch spread is at least 4 semitones (not monotone)                 |
| `music_fit`        | the engine's music fit check passed                                             |
| `voice_over_music` | the voice sits 10-14 dB over the music                                          |
| `same_view`        | no view is held longer than 14 s                                                |
| `frame0`           | the first frame has detail (frame 0 shows the subject)                          |
| `blank`            | no blank frames (the 0.2 s cut transitions are not counted)                     |
| `balance`          | at least 33% of the detail is in the lower half, its centre at 0.42-0.62 height |
| `flat`             | at most 60% of the frame is flat colour                                         |
| `static_band`      | neither the top nor the bottom band stays still longer than 14 s                |
| `alive`            | no still gap over 3 s, and at most 20% of the reel is still                     |
| `black_area`       | pure black over 5% of the frame (one connected area) in at most 2 of the 1 s samples; blocks for a template with a light `field:` colour or a `gate black_area: 0.05, 2` line, information for the others |

**Approved** (design D33) means the six review scores add up to 15 or more out of 30 (the raw sum: 14.99 fails), no blocking gate failed, and the review found no fact error, no wrong template and no `must_fix` note. `must_fix` is for a critical defect that misleads the viewer or stops them following the reel: a false claim, number or label; an essential action shown backwards; the main subject missing; a blank or frozen scene; the answer unreadable; broken sound or a length over the cap; the cause of a blocking gate FAIL. Small and medium flaws pass, even several together. Each `must_fix` note is checked once against the full-size frames, all in one call: dropped if they contradict it, made `polish` if the fault is small or medium. Code decides, not the review's own yes or no. `polish` notes do not block and are never sent to a fix round. A cut below 15 is not approved, and the job buys no new cut only to raise the score. The report's Decision section gives the score, the reviewer's blockers and the measured gates separately.

**Made simple by code**: a drawing or scene the model fails twice, or that two reviews running say must change, is replaced by a simple one that code builds (design D31). The report counts them and says why. A review recorded before severities existed counts every note as `must_fix`. To review a recorded cut again without a new job: `node src/cli.ts review <run-folder> --cut <n>` writes `review-<n>-rerun.json` beside the original files and prints the verdict (one M3 call, two when it has `must_fix` notes to check; the cost is printed per run, not yet measured; it never overwrites). Its verdict uses the same rule as the job, with the reason. Limits of the rerun: `reel-work` holds the last cut's script, and the templates are their current versions, not the ones the cut was made with, so an earlier cut is judged against a newer template. In CP5, no cut of 20 was approved: the gates and the review are strict and found real faults. The selected cut is still the best of the job.

## Rules for anyone running it

- **Keys** live only in `.env` (at the repo root, or wherever `CUTROOM_ENV_FILE` points). Never print, copy or commit them; the repo is public.
- **Never commit** `var/`, reels, run outputs or reference videos.
- **One engine at a time per machine.** On WSL use a Linux `CUTROOM_VAR` (for example `~/cutroom-var`) so it does not share a lock with Windows.
- **To stop a job,** stop `serve` (Ctrl+C or SIGTERM). Never kill Chrome or node by name. To stop one process tree by hand, use only the engine pid recorded in `$CUTROOM_VAR/engine.lock`, with `taskkill /PID <pid> /T /F` on Windows or the process group on Linux.
- **`templates/`** is edited by developers only.

## Troubleshooting

| symptom                                                          | cause and fix                                                                                                                                  |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `missing MINIMAX_API_KEY` / `missing OPENROUTER_API_KEY` / `missing CUTROOM_API_TOKEN` | The key is not in `.env`, or `CUTROOM_ENV_FILE` points at the wrong file.                                                                      |
| A job stays `queued`                                             | The worker is busy with an earlier job, or no `serve` is running on this `CUTROOM_VAR`. (A job waiting for another process's engine shows `running`, stage `cut-<n>`, with `engine.wait` in events.jsonl.) |
| `HTTP 402` ... `budget` in `engine-<n>.log`                      | The voice provider is out of credit. The job falls back to the next voice; top up OpenRouter or add `ELEVENLABS_API_KEY`.                      |
| Job `failed`: "no usable script" / "no usable fact sheet"        | The engine's writer could not fit the request to the template. Re-post naming a better template, or narrow the request.                        |
| `Unrecognized option 'fps_mode'`                                 | FFmpeg is older than 5.1 (Ubuntu 22.04's apt build). Install the build in the README.                                                          |
| `sync` prints `conflict:`                                        | The original changed and the working copy was patched. Compare `templates/<name>.md` with `$CUTROOM_VAR/templates/<name>.md`, then keep it or delete the copy and `sync`. |
| A template got worse after a template round                      | Look at `$CUTROOM_VAR/templates/history/<name>/`; reset by deleting the working copy and running `sync`.                                       |
