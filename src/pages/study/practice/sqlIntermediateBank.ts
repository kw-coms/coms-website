import type { SqlExercise } from './sqlBank'

export const SQL_INTERMEDIATE_EXERCISES: SqlExercise<'sql-intermediate'>[] = [
  {
    "id": "sql-intermediate-above-avg",
    "chapter": "subq",
    "title": "평균보다 출석이 많은 활동",
    "task": "출석 기록(attendance 행)이 있는 활동만 대상으로, 활동별 전체 기록 수(결석 포함)가 활동당 평균 기록 수보다 많은 활동을 조회하세요. activity_id와 기록 수 n을 이 순서로 반환하고, n 내림차순, activity_id 오름차순으로 정렬하세요. 평균은 서브쿼리로 구하세요.",
    "starter": "SELECT activity_id, COUNT(*) AS n\nFROM attendance\nGROUP BY activity_id\n-- HAVING에서 평균과 비교해 보세요\nORDER BY n DESC, activity_id;",
    "solution": "SELECT activity_id, COUNT(*) AS n FROM attendance GROUP BY activity_id HAVING COUNT(*) > (SELECT AVG(c) FROM (SELECT COUNT(*) AS c FROM attendance GROUP BY activity_id) AS h) ORDER BY n DESC, activity_id",
    "explanation": "집계 위에 평균을 구하려면 한 번 감싼 파생 표가 필요합니다. 파생 표에는 별칭(AS h)을 붙입니다."
  },
  {
    "id": "sql-intermediate-signup-vs-attend",
    "chapter": "joins2",
    "title": "신청 수와 출석 수를 함께 보기",
    "task": "모든 활동의 id, 신청 수(signup 행 수), 출석 수(status가 present 또는 late인 attendance 행 수)를 구하세요. 신청이나 출석이 없으면 0이어야 하고, id 오름차순으로 정렬합니다. 표를 곧바로 함께 조인하면 행이 곱해지므로 각각 먼저 집계하세요.",
    "starter": "WITH s AS (\n  SELECT activity_id, COUNT(*) AS signups FROM signup GROUP BY activity_id\n)\nSELECT a.id, COALESCE(s.signups, 0) AS signups\nFROM activity AS a\nLEFT JOIN s ON s.activity_id = a.id\n-- 출석 수도 같은 방식으로 붙여 보세요\nORDER BY a.id;",
    "solution": "WITH s AS (SELECT activity_id, COUNT(*) AS signups FROM signup GROUP BY activity_id), t AS (SELECT activity_id, COUNT(*) AS attended FROM attendance WHERE status IN ('present', 'late') GROUP BY activity_id) SELECT a.id, COALESCE(s.signups, 0) AS signups, COALESCE(t.attended, 0) AS attended FROM activity AS a LEFT JOIN s ON s.activity_id = a.id LEFT JOIN t ON t.activity_id = a.id ORDER BY a.id",
    "explanation": "신청과 출석을 활동 단위로 먼저 한 행씩 만든 다음 붙이면 팬아웃이 생기지 않습니다. COALESCE는 기록이 없는 활동을 0으로 바꿉니다."
  },
  {
    "id": "sql-intermediate-noshow-codes",
    "chapter": "joins2",
    "title": "신청하고 오지 않은 회원",
    "task": "활동 1(웹 세미나)에 신청한 회원 중 출석(present 또는 late) 기록이 없는 member_code를 오름차순으로 조회하세요. 손님(member_code가 NULL)은 제외합니다.",
    "starter": "SELECT s.member_code\nFROM signup AS s\nWHERE s.activity_id = 1\n  AND s.member_code IS NOT NULL\n-- NOT EXISTS로 출석 기록이 없는 경우만 남겨 보세요\nORDER BY s.member_code;",
    "solution": "SELECT s.member_code FROM signup AS s WHERE s.activity_id = 1 AND s.member_code IS NOT NULL AND NOT EXISTS (SELECT 1 FROM attendance AS t WHERE t.activity_id = s.activity_id AND t.member_code = s.member_code AND t.status IN ('present', 'late')) ORDER BY s.member_code",
    "explanation": "NOT EXISTS는 안쪽에 짝이 하나도 없는 바깥 행만 남깁니다. 결석으로 기록된 회원과 기록이 아예 없는 회원이 모두 포함됩니다."
  },
  {
    "id": "sql-intermediate-both-activities",
    "chapter": "sets",
    "title": "두 활동에 모두 출석한 회원",
    "task": "활동 1과 활동 6에 모두 출석(present 또는 late)한 member_code를 오름차순으로 조회하세요. 집합 연산자를 쓰세요.",
    "starter": "SELECT member_code FROM attendance\nWHERE activity_id = 1 AND status IN ('present', 'late')\n-- 활동 6의 같은 조회와 집합 연산자로 연결해 보세요\nORDER BY member_code;",
    "solution": "SELECT member_code FROM attendance WHERE activity_id = 1 AND status IN ('present', 'late') INTERSECT SELECT member_code FROM attendance WHERE activity_id = 6 AND status IN ('present', 'late') ORDER BY member_code",
    "explanation": "INTERSECT는 양쪽 결과에 모두 있는 행만 남기고 중복을 없앱니다. ORDER BY는 맨 마지막 SELECT 뒤에 한 번만 씁니다."
  },
  {
    "id": "sql-intermediate-status-counts",
    "chapter": "sets",
    "title": "회원별 출석 상태 세기",
    "task": "회원 코드(m.code), present 건수, late 건수, absent 건수를 이 순서로 조회하세요. 집계 열의 이름은 present, late, absent로 지정합니다. attendance 행이 없는 회원도 세 건수 모두 0으로 포함하고 회원 코드 오름차순으로 정렬하세요.",
    "starter": "SELECT m.code,\n       COUNT(*) FILTER (WHERE t.status = 'present') AS present\nFROM member AS m\nLEFT JOIN attendance AS t ON t.member_code = m.code\n-- late, absent도 같은 방식으로 더해 보세요\nGROUP BY m.code\nORDER BY m.code;",
    "solution": "SELECT m.code, COUNT(*) FILTER (WHERE t.status = 'present') AS present, COUNT(*) FILTER (WHERE t.status = 'late') AS late, COUNT(*) FILTER (WHERE t.status = 'absent') AS absent FROM member AS m LEFT JOIN attendance AS t ON t.member_code = m.code GROUP BY m.code ORDER BY m.code",
    "explanation": "FILTER가 조건에 맞는 행만 센 값 세 개를 한 번에 만듭니다. LEFT JOIN 덕분에 기록이 없는 회원도 0으로 남습니다."
  },
  {
    "id": "sql-intermediate-weekly-change",
    "chapter": "winmore",
    "title": "SQL 스터디 회차별 증감",
    "task": "이름이 'SQL 스터디'인 모든 활동에 날짜 오름차순으로 회차(nth, 1부터)를 매기세요. nth, 출석(present 또는 late) 수 attended, 직전 회차 대비 증감 change를 이 순서로 조회하세요. 출석이 없는 회차는 attended를 0으로, 첫 회차의 change는 NULL로 표시합니다. nth 오름차순으로 정렬하세요.",
    "starter": "WITH weekly AS (\n  SELECT ROW_NUMBER() OVER (ORDER BY a.held_on) AS nth,\n         COUNT(t.id) AS attended\n  FROM activity AS a\n  LEFT JOIN attendance AS t\n         ON t.activity_id = a.id AND t.status IN ('present', 'late')\n  WHERE a.name = 'SQL 스터디'\n  GROUP BY a.id, a.held_on\n)\nSELECT nth, attended\n-- LAG로 증감을 더해 보세요\nFROM weekly\nORDER BY nth;",
    "solution": "WITH weekly AS (SELECT ROW_NUMBER() OVER (ORDER BY a.held_on) AS nth, COUNT(t.id) AS attended FROM activity AS a LEFT JOIN attendance AS t ON t.activity_id = a.id AND t.status IN ('present', 'late') WHERE a.name = 'SQL 스터디' GROUP BY a.id, a.held_on) SELECT nth, attended, attended - LAG(attended) OVER (ORDER BY nth) AS change FROM weekly ORDER BY nth",
    "explanation": "LAG(attended)는 정렬 기준에서 바로 앞 행의 값을 가져옵니다. 첫 행은 앞이 없으므로 NULL이고, NULL과의 뺄셈도 NULL입니다."
  },
  {
    "id": "sql-intermediate-latest-per-member",
    "chapter": "winmore",
    "title": "회원별 가장 최근 출석",
    "task": "회원마다 가장 최근에 출석(present 또는 late)한 활동을 한 건씩 골라 member_code, held_on, name을 이 순서로 조회하세요. 같은 날짜에 출석한 활동이 여러 개면 activity.id가 가장 큰 쪽을 고르세요. 출석이 없는 회원은 제외하고 member_code 오름차순으로 정렬합니다.",
    "starter": "WITH ranked AS (\n  SELECT t.member_code, a.held_on, a.name,\n         ROW_NUMBER() OVER (\n           PARTITION BY t.member_code\n           ORDER BY a.held_on DESC\n         ) AS rn\n  FROM attendance AS t\n  JOIN activity AS a ON a.id = t.activity_id\n  WHERE t.status IN ('present', 'late')\n)\nSELECT member_code, held_on, name\nFROM ranked\n-- rn으로 1등만 남겨 보세요\nORDER BY member_code;",
    "solution": "WITH ranked AS (SELECT t.member_code, a.held_on, a.name, ROW_NUMBER() OVER (PARTITION BY t.member_code ORDER BY a.held_on DESC, a.id DESC) AS rn FROM attendance AS t JOIN activity AS a ON a.id = t.activity_id WHERE t.status IN ('present', 'late')) SELECT member_code, held_on, name FROM ranked WHERE rn = 1 ORDER BY member_code",
    "explanation": "ROW_NUMBER는 동점이 없는 순번을 주므로 rn = 1이 정확히 한 행입니다. 동점일 때 어느 쪽을 고를지는 ORDER BY에 id를 더해 정합니다."
  },
  {
    "id": "sql-intermediate-mentor-subtree",
    "chapter": "recurse",
    "title": "멘토 아래 모든 사람",
    "task": "회원 D의 직접 멘티부터 간접 멘티까지 모든 후손의 code와 깊이 depth를 조회하세요. D 본인은 제외하고 직접 멘티의 깊이는 1입니다. depth 오름차순, code 오름차순으로 정렬합니다. member.mentor_code는 멘토의 code입니다.",
    "starter": "WITH RECURSIVE sub(code, depth) AS (\n  SELECT code, 1 FROM member WHERE mentor_code = 'D'\n  -- UNION ALL로 다음 단계를 이어 보세요\n)\nSELECT code, depth FROM sub\nORDER BY depth, code;",
    "solution": "WITH RECURSIVE sub(code, depth) AS (SELECT code, 1 FROM member WHERE mentor_code = 'D' UNION ALL SELECT m.code, s.depth + 1 FROM sub AS s JOIN member AS m ON m.mentor_code = s.code) SELECT code, depth FROM sub ORDER BY depth, code",
    "explanation": "앵커가 직접 멘티를 만들고 재귀 단계가 직전 단계의 사람을 멘토로 둔 사람을 이어 붙입니다. 새 행이 없으면 끝납니다."
  },
  {
    "id": "sql-intermediate-venue-manager",
    "chapter": "design",
    "title": "담당자별 활동 수",
    "task": "activity와 venue를 place로 연결해 담당자(venue.manager)별 활동 수 n을 구하세요(열: manager, n). n 내림차순, manager 오름차순으로 정렬합니다. place가 venue에 없는 활동은 제외합니다.",
    "starter": "SELECT v.manager, COUNT(*) AS n\nFROM activity AS a\n-- venue와 연결하고 담당자별로 묶어 보세요\nORDER BY n DESC, v.manager;",
    "solution": "SELECT v.manager, COUNT(*) AS n FROM activity AS a JOIN venue AS v ON v.place = a.place GROUP BY v.manager ORDER BY n DESC, v.manager",
    "explanation": "담당자 정보를 venue 표 한 곳에만 두면 JOIN으로 언제든 합칠 수 있고, 담당자가 바뀌어도 한 행만 고치면 됩니다."
  },
  {
    "id": "sql-intermediate-best-streak-a",
    "chapter": "winmore",
    "title": "회원 A의 연속 출석",
    "task": "'SQL 스터디'의 모든 회차에 날짜 오름차순으로 번호(seq, 1부터)를 매기세요. 회원 A가 출석(present 또는 late)한 회차 번호가 연속되는 구간 중 가장 긴 길이를 best_streak 한 값으로 구하세요.",
    "starter": "WITH session AS (\n  SELECT ROW_NUMBER() OVER (ORDER BY held_on) AS seq, id\n  FROM activity WHERE name = 'SQL 스터디'\n), marked AS (\n  SELECT s.seq - ROW_NUMBER() OVER (ORDER BY s.seq) AS grp\n  FROM attendance AS t\n  JOIN session AS s ON s.id = t.activity_id\n  WHERE t.member_code = 'A' AND t.status IN ('present', 'late')\n)\nSELECT ...\nFROM marked;",
    "solution": "WITH session AS (SELECT ROW_NUMBER() OVER (ORDER BY held_on) AS seq, id FROM activity WHERE name = 'SQL 스터디'), marked AS (SELECT s.seq - ROW_NUMBER() OVER (ORDER BY s.seq) AS grp FROM attendance AS t JOIN session AS s ON s.id = t.activity_id WHERE t.member_code = 'A' AND t.status IN ('present', 'late')), runs AS (SELECT grp, COUNT(*) AS streak FROM marked GROUP BY grp) SELECT MAX(streak) AS best_streak FROM runs",
    "explanation": "연속한 회차는 seq에서 행 번호를 뺀 값이 같습니다. 같은 값끼리 묶어 길이를 세고 가장 큰 값을 고릅니다."
  },
  {
    "id": "sql-intermediate-attend-rate",
    "chapter": "report",
    "title": "회원별 출석률과 순위",
    "task": "모든 회원의 code, 출석 수 attended, 출석률 rate, 순위 rank_no를 이 순서로 조회하세요. 출석은 present 또는 late이고, 출석률은 전체 활동 수(activity 행 수) 대비 출석 수를 백분율로 계산해 소수점 아래 한 자리까지 반올림합니다. 출석이 없는 회원도 attended 0으로 포함하고, 출석 수가 많은 회원부터 RANK로 공동 순위를 매기세요. rank_no, code 오름차순으로 정렬합니다.",
    "starter": "SELECT m.code,\n       COUNT(t.id) AS attended\nFROM member AS m\nLEFT JOIN attendance AS t\n       ON t.member_code = m.code AND t.status IN ('present', 'late')\nGROUP BY m.code\n-- rate와 rank_no를 더해 보세요\nORDER BY m.code;",
    "solution": "WITH s AS (SELECT m.code, COUNT(t.id) AS attended FROM member AS m LEFT JOIN attendance AS t ON t.member_code = m.code AND t.status IN ('present', 'late') GROUP BY m.code) SELECT code, attended, ROUND(100.0 * attended / (SELECT COUNT(*) FROM activity), 1) AS rate, RANK() OVER (ORDER BY attended DESC) AS rank_no FROM s ORDER BY rank_no, code",
    "explanation": "분모는 활동 수이므로 서브쿼리로 한 번 구합니다. RANK는 동점에 같은 순위를 주고 다음 순위를 건너뜁니다."
  }
]
