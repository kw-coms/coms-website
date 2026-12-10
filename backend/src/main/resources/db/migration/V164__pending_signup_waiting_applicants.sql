-- A roster row without an email cannot tell its real member from someone who knows the name and
-- 학번, so a verified signup waiting for the 회장 must not keep everyone else out. Several verified
-- applicants may wait for the same row (the service caps how many) and the 회장 picks one; only the
-- email-code step stays one per 학번.
DROP INDEX uq_pending_signups_student_id;
CREATE UNIQUE INDEX uq_pending_signups_student_id_code_step
    ON pending_signups(student_id) WHERE approval_requested_at IS NULL;
CREATE INDEX idx_pending_signups_student_id ON pending_signups(student_id);
