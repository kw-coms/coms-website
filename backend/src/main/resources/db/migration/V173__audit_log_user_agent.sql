-- The browser a sign-in came from, shown in the admin 로그인 기록 tab. Only login rows
-- (LOGIN_SUCCESS / ADMIN_LOGIN_SUCCESS / LOGIN_FAILURE) fill it; PersonalDataRetentionJob clears it
-- together with ip_address once the audit IP retention period has passed.
ALTER TABLE audit_logs ADD COLUMN user_agent VARCHAR(255);
