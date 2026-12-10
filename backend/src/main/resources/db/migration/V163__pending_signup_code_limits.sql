-- The email code is six digits and its confirm endpoint needs only a 학번, so the five-try cap per
-- code has to hold across new codes too. codes_sent counts every code mailed for this signup (the
-- first one included); at the limit it must be started again once it expires. code_locked_until is
-- set when a code is used up by wrong guesses: no new code is mailed before then.
ALTER TABLE pending_signups ADD COLUMN codes_sent INTEGER NOT NULL DEFAULT 1;
ALTER TABLE pending_signups ADD COLUMN code_locked_until TIMESTAMP;
