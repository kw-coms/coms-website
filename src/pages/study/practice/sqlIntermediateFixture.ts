// The SQL intermediate lesson database after its chapter extensions.
export const SQL_INTERMEDIATE_FIXTURE = String.raw`
CREATE TABLE activity (
  id       INTEGER PRIMARY KEY,
  name     TEXT    NOT NULL,
  held_on  DATE    NOT NULL,
  kind     TEXT    NOT NULL,
  place    TEXT,
  capacity INTEGER CHECK (capacity IS NULL OR capacity > 0)
);
INSERT INTO activity VALUES(1,'웹 세미나','2026-12-02','세미나','301호',30);
INSERT INTO activity VALUES(2,'앱 제작','2026-12-05','프로젝트',NULL,NULL);
INSERT INTO activity VALUES(3,'보안 기초','2026-12-09','세미나','301호',30);
INSERT INTO activity VALUES(4,'SQL 스터디','2026-12-09','스터디','동아리방',8);
INSERT INTO activity VALUES(5,'알고리즘 스터디','2026-12-12','스터디','동아리방',8);
INSERT INTO activity VALUES(6,'해커톤','2026-12-19','프로젝트','대강당',40);
INSERT INTO activity VALUES(7,'CTF 연습','2027-01-06','세미나',NULL,30);
INSERT INTO activity VALUES(8,'총회','2027-01-10','행사','대강당',NULL);
INSERT INTO activity VALUES(9,'SQL 스터디','2026-12-16','스터디','동아리방',8);
INSERT INTO activity VALUES(10,'SQL 스터디','2026-12-23','스터디','동아리방',8);
INSERT INTO activity VALUES(11,'SQL 스터디','2026-12-30','스터디','동아리방',8);
INSERT INTO activity VALUES(12,'SQL 스터디','2027-01-06','스터디','동아리방',8);
INSERT INTO activity VALUES(13,'SQL 스터디','2027-01-13','스터디','동아리방',8);
CREATE TABLE member (
  code      TEXT NOT NULL PRIMARY KEY,
  grade     INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 4),
  track     TEXT,
  joined_on DATE NOT NULL
, mentor_code TEXT REFERENCES member(code), email_opt_in INTEGER NOT NULL DEFAULT 0
  CHECK (email_opt_in IN (0, 1)));
INSERT INTO member VALUES('A',1,'웹','2026-03-02','F',1);
INSERT INTO member VALUES('B',2,'보안','2025-03-04','D',1);
INSERT INTO member VALUES('C',2,'웹','2025-09-01','D',1);
INSERT INTO member VALUES('D',3,'앱','2024-03-05','G',0);
INSERT INTO member VALUES('E',1,'보안','2026-09-01','B',0);
INSERT INTO member VALUES('F',3,'웹','2024-09-02','G',0);
INSERT INTO member VALUES('G',4,'앱','2023-03-06',NULL,0);
INSERT INTO member VALUES('H',1,NULL,'2026-11-16','C',0);
CREATE TABLE attendance (
  id          INTEGER PRIMARY KEY,
  activity_id INTEGER NOT NULL REFERENCES activity(id),
  member_code TEXT    NOT NULL REFERENCES member(code),
  status      TEXT    NOT NULL DEFAULT 'present'
              CHECK (status IN ('present', 'late', 'absent')),
  UNIQUE (activity_id, member_code)
);
INSERT INTO attendance VALUES(1,1,'A','present');
INSERT INTO attendance VALUES(2,1,'B','present');
INSERT INTO attendance VALUES(3,1,'C','late');
INSERT INTO attendance VALUES(4,1,'D','absent');
INSERT INTO attendance VALUES(5,3,'A','present');
INSERT INTO attendance VALUES(6,3,'B','present');
INSERT INTO attendance VALUES(7,3,'E','present');
INSERT INTO attendance VALUES(8,4,'A','present');
INSERT INTO attendance VALUES(9,4,'C','present');
INSERT INTO attendance VALUES(10,4,'F','late');
INSERT INTO attendance VALUES(11,5,'B','present');
INSERT INTO attendance VALUES(12,5,'C','present');
INSERT INTO attendance VALUES(13,5,'D','present');
INSERT INTO attendance VALUES(14,5,'G','present');
INSERT INTO attendance VALUES(15,6,'A','present');
INSERT INTO attendance VALUES(16,6,'D','present');
INSERT INTO attendance VALUES(17,6,'G','present');
INSERT INTO attendance VALUES(18,6,'H','late');
INSERT INTO attendance VALUES(19,9,'A','present');
INSERT INTO attendance VALUES(20,9,'B','present');
INSERT INTO attendance VALUES(21,9,'C','present');
INSERT INTO attendance VALUES(22,9,'F','absent');
INSERT INTO attendance VALUES(23,10,'A','present');
INSERT INTO attendance VALUES(24,10,'B','present');
INSERT INTO attendance VALUES(25,10,'C','late');
INSERT INTO attendance VALUES(26,10,'F','present');
INSERT INTO attendance VALUES(27,11,'B','absent');
INSERT INTO attendance VALUES(28,11,'C','present');
INSERT INTO attendance VALUES(29,11,'E','present');
INSERT INTO attendance VALUES(30,11,'F','present');
INSERT INTO attendance VALUES(31,12,'A','present');
INSERT INTO attendance VALUES(32,12,'B','present');
INSERT INTO attendance VALUES(33,12,'C','present');
INSERT INTO attendance VALUES(34,12,'E','present');
INSERT INTO attendance VALUES(35,12,'F','present');
INSERT INTO attendance VALUES(36,13,'A','present');
INSERT INTO attendance VALUES(37,13,'C','absent');
INSERT INTO attendance VALUES(38,13,'E','late');
INSERT INTO attendance VALUES(39,13,'F','present');
CREATE TABLE tag (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);
INSERT INTO tag VALUES(1,'웹');
INSERT INTO tag VALUES(2,'앱');
INSERT INTO tag VALUES(3,'보안');
INSERT INTO tag VALUES(4,'DB');
INSERT INTO tag VALUES(5,'알고리즘');
INSERT INTO tag VALUES(6,'입문');
CREATE TABLE activity_tag (
  activity_id INTEGER NOT NULL REFERENCES activity(id),
  tag_id      INTEGER NOT NULL REFERENCES tag(id),
  PRIMARY KEY (activity_id, tag_id)
);
INSERT INTO activity_tag VALUES(1,1);
INSERT INTO activity_tag VALUES(1,6);
INSERT INTO activity_tag VALUES(2,2);
INSERT INTO activity_tag VALUES(3,3);
INSERT INTO activity_tag VALUES(3,6);
INSERT INTO activity_tag VALUES(4,4);
INSERT INTO activity_tag VALUES(4,6);
INSERT INTO activity_tag VALUES(5,5);
INSERT INTO activity_tag VALUES(6,1);
INSERT INTO activity_tag VALUES(6,2);
INSERT INTO activity_tag VALUES(6,3);
INSERT INTO activity_tag VALUES(7,3);
INSERT INTO activity_tag VALUES(7,5);
CREATE TABLE signup (
  id          INTEGER PRIMARY KEY,
  activity_id INTEGER NOT NULL REFERENCES activity(id),
  member_code TEXT REFERENCES member(code),
  guest_name  TEXT,
  CHECK (member_code IS NOT NULL OR guest_name IS NOT NULL)
);
INSERT INTO signup VALUES(1,1,'A',NULL);
INSERT INTO signup VALUES(2,1,'B',NULL);
INSERT INTO signup VALUES(3,1,'C',NULL);
INSERT INTO signup VALUES(4,1,'D',NULL);
INSERT INTO signup VALUES(5,1,'E',NULL);
INSERT INTO signup VALUES(6,3,'A',NULL);
INSERT INTO signup VALUES(7,3,'B',NULL);
INSERT INTO signup VALUES(8,3,'E',NULL);
INSERT INTO signup VALUES(9,3,NULL,'손님1');
INSERT INTO signup VALUES(10,4,'A',NULL);
INSERT INTO signup VALUES(11,4,'C',NULL);
INSERT INTO signup VALUES(12,4,'F',NULL);
INSERT INTO signup VALUES(13,4,'G',NULL);
INSERT INTO signup VALUES(14,5,'B',NULL);
INSERT INTO signup VALUES(15,5,'C',NULL);
INSERT INTO signup VALUES(16,5,'D',NULL);
INSERT INTO signup VALUES(17,5,'E',NULL);
INSERT INTO signup VALUES(18,5,'G',NULL);
INSERT INTO signup VALUES(19,6,'A',NULL);
INSERT INTO signup VALUES(20,6,'B',NULL);
INSERT INTO signup VALUES(21,6,'D',NULL);
INSERT INTO signup VALUES(22,6,'G',NULL);
INSERT INTO signup VALUES(23,6,'H',NULL);
INSERT INTO signup VALUES(24,6,NULL,'손님2');
CREATE TABLE venue (
  place   TEXT NOT NULL PRIMARY KEY,
  manager TEXT NOT NULL
);
INSERT INTO venue VALUES('301호','M1');
INSERT INTO venue VALUES('동아리방','M2');
INSERT INTO venue VALUES('대강당','M1');
CREATE TABLE track (
  name   TEXT NOT NULL PRIMARY KEY,
  leader TEXT NOT NULL
);
INSERT INTO track VALUES('웹','L1');
INSERT INTO track VALUES('보안','L2');
INSERT INTO track VALUES('앱','L3');
CREATE VIEW activity_headcount AS
SELECT a.id AS activity_id,
       COUNT(t.id) FILTER (WHERE t.status IN ('present', 'late')) AS attended,
       COUNT(t.id) FILTER (WHERE t.status = 'absent')             AS absent
FROM activity AS a
LEFT JOIN attendance AS t ON t.activity_id = a.id
GROUP BY a.id;
CREATE VIEW member_summary AS
WITH grid AS (
  SELECT m.code, a.id AS activity_id
  FROM member AS m
  CROSS JOIN activity AS a
), sums AS (
  SELECT g.code,
         COUNT(*) FILTER (WHERE t.status IN ('present', 'late')) AS attended,
         COUNT(*) FILTER (WHERE t.status = 'late')               AS late,
         COUNT(*) FILTER (WHERE t.status = 'absent')             AS absent,
         COUNT(*) FILTER (WHERE t.id IS NULL)                    AS no_record,
         COUNT(*)                                                AS total
  FROM grid AS g
  LEFT JOIN attendance AS t
         ON t.member_code = g.code AND t.activity_id = g.activity_id
  GROUP BY g.code
)
SELECT code, attended, late, absent, no_record, total,
       ROUND(100.0 * attended / total, 1)  AS rate,
       RANK() OVER (ORDER BY attended DESC) AS rank_no
FROM sums;
CREATE UNIQUE INDEX uq_activity_name_day ON activity(name, held_on);
`

export const SQL_INTERMEDIATE_VARIANT = String.raw`
-- Change the no-show list, intersection, and weekly streak while retaining both matches and misses.
UPDATE attendance SET status = 'present' WHERE activity_id = 1 AND member_code = 'D';
UPDATE attendance SET status = 'absent' WHERE activity_id = 9 AND member_code = 'A';
INSERT INTO signup VALUES (25, 1, 'F', NULL), (26, 1, NULL, '손님3');

-- Exercise a deeper mentor branch and a member with no attendance.
INSERT INTO member VALUES ('I', 1, NULL, '2026-12-01', 'E', 0);

-- Exercise a same-day tie, an empty session and a place that has no venue record.
INSERT INTO activity VALUES
  (14, '데이터 세미나', '2027-01-13', '세미나', '301호', 30),
  (15, 'SQL 스터디', '2027-01-20', '스터디', '동아리방', 8);
INSERT INTO attendance VALUES
  (40, 14, 'A', 'present'), (41, 14, 'E', 'late'),
  (42, 14, 'B', 'present'), (43, 14, 'C', 'absent');
UPDATE activity SET place = '야외' WHERE id = 7;
`
