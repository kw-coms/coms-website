CREATE TABLE study_course_progress (
    id BIGSERIAL PRIMARY KEY,
    student_id VARCHAR(255) NOT NULL REFERENCES members(student_id) ON DELETE CASCADE,
    course_id VARCHAR(30) NOT NULL,
    item_type VARCHAR(20) NOT NULL,
    item_id VARCHAR(80) NOT NULL,
    completed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_study_course_completion UNIQUE (student_id, course_id, item_type, item_id)
);

CREATE INDEX idx_study_course_progress_student ON study_course_progress(student_id, course_id);
