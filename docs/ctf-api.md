# CTF API

Challenges are packaged in `backend/src/main/resources/ctf/*.json` and loaded by `CtfCatalog`. The folder comes from the private repository `kw-coms/coms-content` ([private-content.md](private-content.md)). Every challenge has a stable, unique positive `number` (checked at startup). `/api/ctf/challenges` is public; every other endpoint needs an ASSOCIATE or higher session.

## Challenges

- `GET /api/ctf/challenges` returns `[{ id, number, title, category, difficulty, points, summary, solvedCount, tier, votes?, votedTier? }]`. `votes` (vote count) and `votedTier` (median vote) are present only once a challenge has 3 or more votes. The list carries no names.
- `GET /api/ctf/challenges/{id}` returns `{ challenge: <summary above>, briefing, hint, flagFormat, artifacts }`.
- `GET /api/ctf/challenges/{id}/solvers`, `GET /api/ctf/progress`, `POST /api/ctf/challenges/{id}/submissions` are unchanged.

## Difficulty votes

Same shape as the runner's `vote-get` and `vote-put` club actions.

- `GET /api/ctf/challenges/{id}/vote` returns `{ count, median, ownVote, canVote }`. `median` is the rounded mean of the two middle votes when the count is even, and null without votes. `canVote` is true when the caller solved the challenge.
- `PUT /api/ctf/challenges/{id}/vote` with `{ "tier": 1..20 }` (an integer; fractional values such as 31.9 are refused) returns the same shape. 400 for a tier outside 1..20 (the catalog's top tier) (or missing), 403 when the caller has not solved it, 404 for an unknown challenge. Table `ctf_tier_votes`, one vote per member and challenge.

## Comments ("후기")

Same shapes as the runner's `comment-*` club actions (see `docs/study-runner-api.md`). A comment is `{ id, name, content, at, mine }` with `id` a string, `at` epoch milliseconds and `name` the author's display name.

- `GET /api/ctf/challenges/{id}/comments` returns `{ canView, canPost, total, comments }`, oldest first, every comment of the challenge (at most 500). Readers who may not view get `canView: false`, `comments: []` and the real `total`.
- `POST /api/ctf/challenges/{id}/comments` with `{ "content": "..." }` (1 to 1000 characters after trimming, no control characters except newline; spaces including NBSP and U+3000 are trimmed from both ends) returns the created comment. 400 for bad content, 403 for non-solvers, 429 past 6 posts per minute per member, 409 when the member already has 20 comments on the challenge or the challenge holds 500. A full challenge refuses the post; no comment is ever evicted. The 500 cap is soft: posts by different members that arrive at the same moment can exceed it by a few. The per-member cap is exact.
- `DELETE /api/ctf/challenges/{id}/comments/{commentId}` returns 204 for the author or a moderator, 403 for anyone else, 404 for an unknown comment.

Who may read and post: members who solved the challenge, and moderators. A moderator is a member with the `COMMUNITY_MODERATE` permission, which `PermissionService` always grants to the ADMIN role. This is the permission used for other moderation in the club. Tables: `ctf_comments` (migration `V141__ctf_votes_comments.sql`).

## Problem error reports

`POST /api/ask` with `topic: "PROBLEM_REPORT"` and `pagePath` set to the problem URL sends a mail titled "문제 오류 신고" through the existing ask inbox and its rate limits.
