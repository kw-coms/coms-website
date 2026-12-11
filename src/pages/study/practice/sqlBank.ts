import { SQL_INTERMEDIATE_EXERCISES } from './sqlIntermediateBank'

type SqlChapter = {
  sql: 'start' | 'read' | 'join' | 'practice' | 'analysis' | 'integrity'
  'sql-intermediate': 'subq' | 'joins2' | 'sets' | 'winmore' | 'recurse' | 'design' | 'plan' | 'report'
}

export type SqlCourseId = keyof SqlChapter

export interface SqlExercise<Course extends SqlCourseId = SqlCourseId> {
  id: string
  chapter: SqlChapter[Course]
  title: string
  task: string
  starter: string
  solution: string
  explanation: string
}

// The fixture in sqlRunnerCode.ts uses fictional club activities and attendance codes.
export const SQL_EXERCISES: SqlExercise<'sql'>[] = [
  {
    id: 'sql-start-activities', chapter: 'start', title: '활동 목록 읽기',
    task: 'activity 표에서 id와 name을 id 오름차순으로 조회하세요.',
    starter: 'SELECT name\nFROM activity\n-- id도 조회하고 정렬해 보세요',
    solution: 'SELECT id, name FROM activity ORDER BY id',
    explanation: '행의 이름은 바뀔 수 있지만 id는 행을 구별하는 기준입니다.',
  },
  {
    id: 'sql-start-count', chapter: 'start', title: '활동 수 세기',
    task: 'activity 표의 전체 활동 수를 한 행으로 구하세요.',
    starter: 'SELECT ...\nFROM activity;',
    solution: 'SELECT COUNT(*) FROM activity',
    explanation: 'COUNT(*)는 조건에 맞는 행의 수를 셉니다.',
  },
  {
    id: 'sql-read-seminars', chapter: 'read', title: '세미나 일정 찾기',
    task: 'kind가 세미나인 활동의 name과 held_on을 날짜와 id 오름차순으로 조회하세요.',
    starter: "SELECT name, held_on\nFROM activity\nWHERE kind = '세미나'\nORDER BY held_on DESC;",
    solution: "SELECT name, held_on FROM activity WHERE kind = '세미나' ORDER BY held_on, id",
    explanation: '날짜가 같을 때 id를 두 번째 기준으로 사용하면 결과 순서가 일정합니다.',
  },
  {
    id: 'sql-read-kinds', chapter: 'read', title: '종류별 활동 집계',
    task: 'kind와 각 종류의 활동 수를 조회하고 kind 오름차순으로 정렬하세요.',
    starter: 'SELECT kind, COUNT(*)\nFROM activity\n-- 종류별로 묶고 정렬해 보세요',
    solution: 'SELECT kind, COUNT(*) FROM activity GROUP BY kind ORDER BY kind',
    explanation: 'GROUP BY가 같은 종류의 활동 행을 묶습니다.',
  },
  {
    id: 'sql-join-attendance', chapter: 'join', title: '활동별 출석 기록',
    task: '모든 활동의 name과 출석 기록 수를 id 오름차순으로 구하세요. 출석이 없는 활동도 0으로 포함하세요.',
    starter: 'SELECT a.name, COUNT(t.id)\nFROM activity AS a\n-- attendance를 연결하고 활동별로 묶어 보세요',
    solution: 'SELECT a.name, COUNT(t.id) FROM activity AS a LEFT JOIN attendance AS t ON t.activity_id = a.id GROUP BY a.id, a.name ORDER BY a.id',
    explanation: 'LEFT JOIN은 출석이 없는 활동도 남깁니다. COUNT(t.id)는 연결된 기록만 셉니다.',
  },
  {
    id: 'sql-join-people', chapter: 'join', title: '웹 세미나 참가 코드',
    task: '웹 세미나에 연결된 participant_code를 코드 오름차순으로 조회하세요. 같은 코드가 여러 번 출석했으면 출석 기록마다 한 행씩 모두 나와야 하므로 중복을 없애지 마세요.',
    starter: 'SELECT t.participant_code\nFROM attendance AS t\n-- activity와 연결하고 웹 세미나를 찾아 보세요',
    solution: "SELECT t.participant_code FROM attendance AS t JOIN activity AS a ON a.id = t.activity_id WHERE a.name = '웹 세미나' ORDER BY t.participant_code",
    explanation: '활동 이름은 activity에, 참가 코드는 attendance에 있으므로 id로 두 표를 연결합니다.',
  },
  {
    id: 'sql-practice-latest', chapter: 'practice', title: '가장 최근 세미나',
    task: '가장 최근 세미나의 name 한 개를 조회하세요. 날짜가 같으면 id가 큰 활동을 고르세요.',
    starter: "SELECT name\nFROM activity\nWHERE kind = '세미나'\n-- 최근 날짜와 id로 정렬한 다음 한 행만 남겨 보세요",
    solution: "SELECT name FROM activity WHERE kind = '세미나' ORDER BY held_on DESC, id DESC LIMIT 1",
    explanation: '정렬 기준을 정한 다음 LIMIT 1로 결과를 좁힙니다.',
  },
  {
    id: 'sql-practice-empty', chapter: 'practice', title: '출석이 없는 활동',
    task: '출석 기록이 없는 활동의 name을 id 오름차순으로 조회하세요.',
    starter: 'SELECT a.name\nFROM activity AS a\n-- 출석 기록이 없는 활동을 찾아 보세요',
    solution: 'SELECT a.name FROM activity AS a LEFT JOIN attendance AS t ON t.activity_id = a.id GROUP BY a.id, a.name HAVING COUNT(t.id) = 0 ORDER BY a.id',
    explanation: 'HAVING은 연결한 뒤 모은 결과에 조건을 겁니다.',
  },
  {
    id: 'sql-analysis-unique', chapter: 'analysis', title: '중복을 제외한 참가자',
    task: '모든 활동의 name과 서로 다른 participant_code 수를 id 오름차순으로 조회하세요. 출석이 없는 활동은 0으로 표시하세요.',
    starter: 'SELECT a.name, COUNT(t.participant_code)\nFROM activity AS a\n-- 중복을 제외하고 모든 활동을 포함해 보세요',
    solution: 'SELECT a.name, COUNT(DISTINCT t.participant_code) FROM activity AS a LEFT JOIN attendance AS t ON t.activity_id = a.id GROUP BY a.id, a.name ORDER BY a.id',
    explanation: '같은 사람이 중복 기록된 경우 COUNT(DISTINCT ...)로 한 번만 셉니다.',
  },
  {
    id: 'sql-analysis-cte', chapter: 'analysis', title: 'CTE로 출석 요약',
    task: 'WITH 절에서 활동별 출석 기록 수를 구한 뒤, 기록이 2건 이상인 name과 기록 수를 id 오름차순으로 조회하세요.',
    starter: 'WITH counts AS (\n  SELECT activity_id, COUNT(*) AS total\n  FROM attendance\n  GROUP BY activity_id\n)\n-- 출석이 2건 이상인 활동 이름과 건수를 조회해 보세요',
    solution: 'WITH counts AS (SELECT a.id, a.name, COUNT(t.id) AS total FROM activity AS a LEFT JOIN attendance AS t ON t.activity_id = a.id GROUP BY a.id, a.name) SELECT name, total FROM counts WHERE total >= 2 ORDER BY id',
    explanation: 'CTE는 중간 집계에 이름을 붙여 최종 조건을 읽기 쉽게 합니다.',
  },
  {
    id: 'sql-integrity-duplicates', chapter: 'integrity', title: '중복 출석 기록 찾기',
    task: '같은 활동에 같은 참가 코드가 두 번 이상 기록된 activity_id와 participant_code를 활동 번호, 참가 코드 오름차순으로 찾으세요.',
    starter: 'SELECT activity_id, participant_code\nFROM attendance\n-- 두 번 이상 기록된 조합을 찾아 보세요',
    solution: 'SELECT activity_id, participant_code FROM attendance GROUP BY activity_id, participant_code HAVING COUNT(*) >= 2 ORDER BY activity_id, participant_code',
    explanation: '중복을 찾은 다음 UNIQUE(activity_id, participant_code) 제약을 검토할 수 있습니다.',
  },
  {
    id: 'sql-integrity-status', chapter: 'integrity', title: '허용하지 않은 상태 찾기',
    task: "attendance에서 status가 '참여'나 '취소'가 아니거나 비어 있는 행의 id를 오름차순으로 조회하세요.",
    starter: 'SELECT id\nFROM attendance\n-- 허용하지 않은 상태와 NULL을 찾아 보세요',
    solution: "SELECT id FROM attendance WHERE status NOT IN ('참여', '취소') OR status IS NULL ORDER BY id",
    explanation: '기존 기록을 점검한 다음 CHECK 제약으로 허용할 값을 명시할 수 있습니다.',
  },
]

export const SQL_EXERCISES_BY_COURSE = {
  sql: SQL_EXERCISES,
  'sql-intermediate': SQL_INTERMEDIATE_EXERCISES,
}

export function isSqlCourse(id: string): id is SqlCourseId {
  return id === 'sql' || id === 'sql-intermediate'
}
