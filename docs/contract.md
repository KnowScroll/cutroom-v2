# API contract for KnowScroll

Contract version: `cutroom-v2.reel-result.v1`. The schema is `src/contract.ts` (zod); the route checks its own answer against it before sending. A breaking change (a removed or renamed field, a changed meaning or type) needs a new version string; adding an optional request field does not.

Every route needs `Authorization: Bearer $CUTROOM_API_TOKEN`.

## POST /reels

JSON body, at most 512 KB, no other fields.

| field        | required | rules                                                          |
| ------------ | -------- | -------------------------------------------------------------- |
| `request`    | yes      | 1-4000 characters                                              |
| `template`   | no       | a template name; unknown is 400                                |
| `seconds`    | no       | 30-90                                                          |
| `request_id` | no       | 1-128 characters of `A-Za-z0-9._:-`; the caller's key for the order |
| `max_seconds` | no      | 30-120 and at least `seconds`; the cut's longest accepted length (the `length` gate: the larger of the mp4's duration and `film_s` must be at most this) |
| `facts`      | no       | 1-60 of `{id, text}`; id 1-80 characters of `A-Za-z0-9._:-`, unique; text 1-600 characters |
| `research`   | no       | boolean; default `false` with `facts`, `true` without; `false` needs at least 3 facts and makes the engine fetch nothing |

Answers:

- 202 `{"id"}`: a new job is queued.
- 200 `{"id", "existing": true}`: this `request_id` is known and the body is the same; nothing is queued. The body is compared by the sha256 of `{request, template, seconds, max_seconds, facts, research}` (key order and `request_id` do not count).
- 409 `{"error": "request_id reused with a different body"}`.
- 400 for a bad body (also a bad `request_id`).

The id is stored in `job.json` and in `var/requests/<sha256(request_id)>.json`, so the lookup holds across restarts; `job.json` is the truth and the index file is rebuilt from it when missing. Two quick POSTs with one id make one job.

## GET /reels/by-request/<request_id>

Answers what `GET /reels/<id>` answers for the job made for that `request_id`; 404 if there is none.

## GET /reels/<id>/result

404 until the job is `done` or `failed` with a selected cut. Then one JSON object. It is derived from the files on disk each time, so it also works for runs made before this route (their `request_id` is `null`). It writes nothing into the run folder. If the selected cut's `plan.json` and `timeline.json` have a different number of shots, the answer is 500 (the cause is on the server's stderr), never a guessed mapping.

| field            | type             | meaning                                                                                                |
| ---------------- | ---------------- | ------------------------------------------------------------------------------------------------------ |
| `contract`       | string           | `cutroom-v2.reel-result.v1`                                                                            |
| `id`             | string           | job id                                                                                                 |
| `request_id`     | string or null   | the POST's `request_id`                                                                                |
| `status`         | `done`, `failed` | the job's status                                                                                       |
| `approved`       | boolean          | the job's own verdict for the selected cut (design 6.5): reviewed, score sum 15 or more of 30, no blocking gate FAIL, no fact error, no `must_fix` note, no `wrong_template` (D26, D30, D33) |
| `selected_cut`   | integer          | the cut `reel.mp4` serves; a cut over `max_seconds` is never chosen over one within it                 |
| `template`       | string           | the cut's template                                                                                     |
| `voice_model`    | string           | the voice model the cut was made with                                                                  |
| `cost_usd`       | number           | the whole job: every cut plus the harness's model calls (`run.json` totals)                            |
| `film_s`         | number           | the cut's film length from `run.json`                                                                  |
| `mp4`            | object           | of the file `GET /reels/<id>/reel.mp4` serves: `sha256`, `bytes`, `width`, `height`, `fps`, `audio_hz`, `channels`, `duration_s` (ffprobe and a hash of the file) |
| `title`, `question`, `answer` | string | the cut's story, from `reel-v<n>/plan.json`                                              |
| `facts`          | array            | `{id, text, source}`: the fact sheet the cut was written from (`plan.json` `story.facts`); `source` is kept as written (`reference`, `brief`, `general`, `supplied` or `derived`), so a derived fact stays distinguishable; a supplied fact keeps its `id` and `text` exactly (with `research: false` every non-derived fact is one)           |
| `shots`          | array            | `{n, start_s, end_s, facts, lines}`: times from the cut's `timeline.json` (`end_s` = start + dur); `facts` are fact ids from `plan.json`; `lines` are `{who, text, start_s, end_s}` as spoken, in film time (the timeline holds them relative to their shot; the result adds the shot's start). Shots tile the film: the first starts at 0, each starts where the last ended, the last ends at `film_s`; each line lies inside its shot |
| `credits`        | string           | the cut's `CREDITS.md`                                                                                 |
| `review`         | object or null   | `{summary, scores}` of the cut's review; null if the cut was never reviewed                            |
| `blocking_fails` | array of string  | names of the gates that failed in `block` mode                                                         |

2026-12-11 (#109, D26): `approved` means the selected cut's review says approve, no blocking gate FAILs, there is no fact error, no `must_fix` note and no `wrong_template`, and the review carries no template patch. KnowScroll publishes only approved cuts, so every doubt counts as not approved. `approved` is recomputed from the recorded cut each time the result is read, not copied from `run.json`. Every condition is the old rule's or stricter (the old rule: the review says approve, no blocking FAIL, no fact error), so a job read again can only go from approved to not approved, never the other way. A review recorded before severities existed counts every note as `must_fix`. 2026-12-13 (#129): a template patch entry the review sent that could not be used (kept in the review's `unusable_patches`) counts as a template patch here, so it also blocks `approved`.

2026-12-15 (#190, D30): the fields are unchanged and `approved` still means safe to publish. It no longer needs the review's own `approve`, and a template patch (usable or not) no longer blocks it: code decides from the findings. `must_fix` is a shorter list of serious faults, and a `must_fix` note the full-size frames contradict is dropped before it counts. Because this rule is calmer, `approved` is also false whenever the run itself ended not approved, so reading an old job again still never turns it into approved.

2026-12-18 (#209, D33): the fields are unchanged. `approved` also needs the six scores of the selected cut to add up to 15 or more (the raw sum). Small and medium flaws no longer block it. A job read again is still never turned into approved: a run that ended not approved stays so, and an old approved run whose selected cut scores below 15 now reads as not approved.

2026-12-19 (#211, D34): the fields are unchanged. On a service started with `CUTROOM_APPROVAL=render` (KnowScroll's MVP), `approved` means the selected cut plays: its `format` gate passes, and its `length` gate when `max_seconds` was asked. Its score, notes, fact errors and other gates do not count, and the job stops at the first such cut. `blocking_fails` still lists every blocking gate the cut failed, so a reader that also refuses on `blocking_fails` must stop doing so to publish these cuts.

Why `plan.json` of the cut and not `reel-work/script.json`: a notes round changes lines and facts in the work files, so `reel-work/script.json` holds the last cut's script. Each `reel-v<n>/plan.json` is what the engine shipped for that cut, and its lines equal those in `timeline.json`.
