-- Every step after the start (confirm, resend, editing the signup) must come from the browser that
-- started it. The start returns a random attempt token and only its SHA-256 is kept here; anyone who
-- merely knows the 학번 cannot touch the signup. Left NULL only on rows that were already waiting
-- for the 회장 before this change (no browser step remains for them).
ALTER TABLE pending_signups ADD COLUMN attempt_token_hash VARCHAR(64);
-- Rows still at the code step when this deploys have no token, so their owners could never confirm
-- them, and they carry the old 24-hour expiry, which would keep a roster row without an email blocked
-- for up to a day. Drop them so the person can simply apply again. Verified rows waiting for the 회장
-- need no token and stay.
DELETE FROM pending_signups WHERE attempt_token_hash IS NULL AND approval_requested_at IS NULL;
