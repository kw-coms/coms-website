-- A roster row without an email gives the signup nothing only the real person controls: name and
-- 학번 are known to classmates. Such a signup still verifies the applicant's email, then waits here
-- for the 회장 to approve it before any account exists. NULL = still at the email-code step.
ALTER TABLE pending_signups ADD COLUMN approval_requested_at TIMESTAMP;
