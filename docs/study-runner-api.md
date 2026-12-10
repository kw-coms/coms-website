# Study code runner — API contract

Lets club members edit and run the code examples on the study pages (C, Java, Python) and see the output.
HTML/CSS/JS run client-side in the existing `/study-sandbox.html` iframe; Arduino opens the Circuit Lab.

## Endpoint
`POST /study/api/run` (same origin, behind the frontend nginx; members only via nginx `auth_request` → backend `/api/auth/me`).

Request (JSON, ≤ 112 KiB body after escaping):
```json
{ "lang": "c" | "cpp" | "java" | "python" | "javascript", "code": "<source ≤ 64 KB>", "stdin": "<optional ≤ 16 KB>" }
```
For grading, replace `stdin` with `"tests": ["<case 1 stdin>", "<case 2 stdin>"]`.
`tests` must contain 1–10 strings, each at most 16 KiB UTF-8 and at most 32 KiB UTF-8 in total.
Sending both `stdin` and `tests` (even if one is empty), or an invalid case list, returns 400 `rejected` with a Korean `messageKo`.
The entire multi-case request counts as one member run and occupies one queue slot.

Response 200 (the program ran or failed to compile — both are normal outcomes):
```json
{
  "ok": true,                      // false only when compilation failed
  "stage": "compile" | "run",      // where it stopped
  "stdout": "…", "stderr": "…",    // UTF-8, each capped at 64 KB; stderr/diagnostics have system paths stripped, stdout only the job dir
  "exitCode": 0,                   // null when killed
  "signal": null,                  // e.g. "SIGKILL"
  "timedOut": false,               // wall or CPU limit hit
  "truncated": false,              // output cap hit
  "timeMs": 37,
  "diagnostics": [ { "line": 3, "column": 5, "severity": "error", "message": "…", "hintKo": "…" } ]
}
```

With `tests`, the runner compiles C, C++, or Java once and runs cases in request order. The response is:
```json
{
  "ok": true,
  "stage": "run",
  "stderr": "",
  "diagnostics": [],
  "timeMs": 10042,
  "results": [
    { "stdout": "…", "stderr": "…", "exitCode": 0, "signal": null,
      "timedOut": false, "truncated": false, "timeMs": 12 },
    { "skipped": true }
  ]
}
```
`stderr` at the top level contains compile diagnostics, capped at 8 KiB in multi-case mode; the serialized diagnostics array is also bounded to 8 KiB. On compile failure, `ok` is `false`, `stage` is `"compile"`, and `results` is absent. A runtime error or timeout belongs to its individual case; `ok` remains `true` when compilation succeeded. A `{ "skipped": true }` entry means the shared 10 s run wall budget was exhausted before that case could start; it has no output or exit fields. Each executed case's stdout and stderr are capped at 8 KiB UTF-8 and marked `truncated` when the cap is hit; output containing many JSON-escaped characters may truncate sooner to bound the serialized response. Top-level `timeMs` includes compilation and all started cases; each result's `timeMs` measures that case only. As in single-run responses, stdout strips only the private job directory and stderr strips system paths. Single-`stdin` requests retain the response shape shown above.

### Numbered problems and progress

Submit a numbered problem with `lang`, `code`, and an integer `problemNumber`. Omit `stdin` and `tests`. The runner selects the stored cases and assembles any function harness. A response contains `judge` with `passed`, `total`, `solved`, `verdicts`, `diagnostics`, `compileError`, `stderr`, and `timeMs`. Cases return verdicts without input or expected output. The runner records a first solve only when every case passes.

Some bank problems also have generated hidden cases ([docs/judge-hidden-cases.md](judge-hidden-cases.md)). Their verdicts follow the visible ones in `verdicts`, `total` and `passed` count them, and `judge.hiddenCount` (present only then) says how many of the last verdicts they are. They run only when every visible case passed and stop at the first failure (the rest are `skipped`), so the first failing hidden case reads like "숨은 테스트 3에서 시간 초과". The response never carries their input, output or stderr.

A problem may set its own limits, `timeLimitMs` (250–1000, default 1000; a problem can only tighten the judge) and `memoryLimitMb` (32–256, default 256), on its bank entry (and, for club problems, on the draft; see [runner/README.md](../runner/README.md) 자원 제한). Without them the global rule applies unchanged. A failed case whose run died of memory (`std::bad_alloc`, `MemoryError`, `java.lang.OutOfMemoryError`, JavaScript heap out of memory, an unrequested SIGKILL) carries `"memory": true` in `results` and reads `memory` ("메모리 초과") in `judge.verdicts` and the submission record. A C program that ignores a failed `malloc` just crashes and still reads `runtime`.

Authenticated `GET /study/api/progress` returns `solved` (problem numbers), `solvedToday`, and `streak` for the authenticated member. Dates use Korean standard time. First solves are stored in the existing runner state volume. A numbered submission also returns the member's latest `progress`. The achievement-sharing control shares a summary and problem link.

### Club problem features

Authenticated `POST /study/api/club` accepts an `action` for private `battle-*` rooms, `sets-*` problem collections, and `vote-*` difficulty votes. nginx supplies the member identity. The runner stores room, collection, and vote state in its existing private state volume. Only the collection owner can edit sharing, and only members with a verified solve can vote on that problem. `vote-stats` adds `votes` and `votedTier` (the median vote, rounded between the middle two) to a problem once at least three members have voted, and the catalog and problem header then show that tier in place of the problem's own.

Attach a `battleCode` to a numbered submission to enter it in a live room. The runner checks the participant, problem number, and server receipt time before queuing. An accepted result records that receipt time for the room. A result from a submission received within the match can arrive during the settling window. Battle drafts stay separate from practice drafts.

The same authenticated club endpoint serves `tournament-*` actions. nginx forwards the verified role and encoded display name from the backend session check. Only the president can save, publish, or cancel a tournament. Send both `tournamentId` and `matchId` with a numbered submission for an assigned live match. A round allows 60 seconds for work already queued at the deadline, then advances winners by accepted receipt time or by the best case count and its receipt time. Tournament drafts use a separate editor key per match.

New tournament configurations can specify 1–12 weighted problems and a duration for each round, a separate registration cutoff, and full-answer or partial scoring. Final scores sum the best result for each problem. The earlier time to reach a tied positive score breaks the tie. Existing tournament records retain their original result calculation.

The authenticated `problem-*` club actions manage drafts, review and the published catalog. `problem-catalog` returns the numbered problem statement and examples. To verify a saved draft, send `{ "action": "problem-verify", "authoringId": "…" }` to `/study/api/run`. The runner executes the stored reference against the stored examples and private cases, using its regular queue. Publication assigns a durable COM’s number once the current draft passes and the president publishes it. Case inputs and expected outputs stay in the private state volume.

Reference answers of the built-in exercises are not in the repository, the web build or the image: the problem files keep only each exercise's `solution` language keys (empty strings) and an empty `explain`, and the text lives in `answers.json` of the server-only directory (`docs/server-only-answers.md`). `tests/serverOnlyAnswers.test.mjs` fails when answer text appears in a problem file again. The runner loads the file only if it is a regular file owned by root with no group or other permission bits; otherwise (or if it is missing or malformed) it logs one error with the reason and starts with no answers, and the `answer-*` actions behave as if no answer exists. 