-- A lab start is now two steps (docs/ctf-live-labs.md section 2): the row goes in as 'starting' and becomes 'running'
-- once coms-labd answers that the lab's socket is up. A starting row already holds the member's one slot, so a second
-- start of the same member waits for or replaces it, and it counts toward the global cap.
ALTER TABLE ctf_lab_instance DROP CONSTRAINT IF EXISTS ck_ctf_lab_instance_state;
ALTER TABLE ctf_lab_instance ADD CONSTRAINT ck_ctf_lab_instance_state CHECK (
    (state IN ('starting', 'running') AND running_member_id IS NOT NULL AND running_member_id = member_id)
    OR (state = 'stopped' AND running_member_id IS NULL));
