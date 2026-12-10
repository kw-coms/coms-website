-- One row (id = 1) remembering which daily dump was last mailed off the server (and which oversize one only got a notice), so a restart or a
-- second run never mails the same file twice and "no backup mailed for days" can be noticed.
CREATE TABLE backup_mail_state (
    id INT PRIMARY KEY,
    last_sent_file VARCHAR(255),
    last_sent_at TIMESTAMP,
    last_notice_file VARCHAR(255),
    last_stale_notice_date DATE,
    created_at TIMESTAMP NOT NULL
);
