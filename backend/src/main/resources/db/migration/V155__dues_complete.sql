-- 회비 완성: 기간별 납부 안내(계좌), 회원의 입금 신고(REPORTED), 마감 전 자동 안내 표식.
ALTER TABLE dues_periods ADD COLUMN bank_name VARCHAR(40);
ALTER TABLE dues_periods ADD COLUMN account_number VARCHAR(40);
ALTER TABLE dues_periods ADD COLUMN account_holder VARCHAR(40);
ALTER TABLE dues_periods ADD COLUMN deposit_format VARCHAR(80);
-- 마감 3일 전·1일 전 자동 안내를 보낸 날. 비어 있으면 아직 보내지 않았다.
ALTER TABLE dues_periods ADD COLUMN reminder_3d_sent_on DATE;
ALTER TABLE dues_periods ADD COLUMN reminder_1d_sent_on DATE;

ALTER TABLE dues_records ADD COLUMN report_note VARCHAR(200);
ALTER TABLE dues_records ADD COLUMN reported_at TIMESTAMP;
-- 납부로 바뀐 순간의 회비 금액. 나중에 기간 금액을 고쳐도 거둔 금액이 흔들리지 않는다.
ALTER TABLE dues_records ADD COLUMN paid_amount INTEGER;
-- 이미 납부된 행은 지금 기간 금액으로 채워 둔다. 이 마이그레이션 뒤로는 금액을 바꿔도 과거 합계가 움직이지 않는다.
UPDATE dues_records SET paid_amount = (SELECT p.amount FROM dues_periods p WHERE p.id = dues_records.period_id) WHERE status = 'PAID';
-- 납부 처리한 운영진. 그 계정이 지워져도 기록은 남고 이 칸만 비운다.
ALTER TABLE dues_records ADD COLUMN confirmed_by BIGINT REFERENCES members(id) ON DELETE SET NULL;

ALTER TABLE dues_records DROP CONSTRAINT ck_dues_status;
ALTER TABLE dues_records ADD CONSTRAINT ck_dues_status CHECK (status IN ('UNPAID', 'REPORTED', 'PAID', 'EXEMPT'));
