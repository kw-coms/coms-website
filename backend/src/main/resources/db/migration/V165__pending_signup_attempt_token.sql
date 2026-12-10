-- Every step after the start (confirm, resend, editing the signup) must come from the browser that
-- started it. The start returns a random attempt token and only its SHA-256 is kept here; anyone who
-- merely knows the 학번 cannot touch the signup. NULL for rows from before this change: they can
-- only be replaced or left to expire.
ALTER TABLE pending_signups ADD COLUMN attempt_token_hash VARCHAR(64);
