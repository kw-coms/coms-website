import { SQL_INTERMEDIATE_FIXTURE, SQL_INTERMEDIATE_VARIANT } from './sqlIntermediateFixture'

const BASIC_SETUP = String.raw`connection.executescript('''
CREATE TABLE activity (id INTEGER PRIMARY KEY, name TEXT NOT NULL, held_on TEXT NOT NULL, kind TEXT NOT NULL);
CREATE TABLE attendance (id INTEGER PRIMARY KEY, activity_id INTEGER NOT NULL REFERENCES activity(id), participant_code TEXT NOT NULL, status TEXT);
INSERT INTO activity VALUES
  (1, '웹 세미나', '2026-12-02', '세미나'),
  (2, '앱 제작', '2026-12-05', '프로젝트'),
  (3, '보안 기초', '2026-12-09', '세미나'),
  (4, '알고리즘 모임', '2026-12-09', '스터디');
INSERT INTO attendance VALUES
  (1, 1, 'A', '참여'), (2, 1, 'B', '참여'),
  (3, 1, 'A', '참여'), (4, 3, 'C', '취소'),
  (5, 4, 'D', '미확인');
''')
if request.get('variant') == 1:
    connection.executescript('''
    INSERT INTO activity VALUES (5, '데이터 세미나', '2026-12-12', '세미나');
    INSERT INTO attendance VALUES (6, 5, 'E', '참여'), (7, 5, 'F', NULL);
    ''')`

const INTERMEDIATE_SETUP = String.raw`connection.executescript('''${SQL_INTERMEDIATE_FIXTURE}''')
connection.execute('PRAGMA foreign_keys = ON')
if request.get('variant') == 1:
    connection.executescript('''${SQL_INTERMEDIATE_VARIANT}''')`

// Only this fixed Python program is sent as source. Student SQL is passed as JSON stdin.
function runnerCode(setup: string, extraFunctions = '') {
  return String.raw`import json
import sqlite3
import sys

request = json.load(sys.stdin)
if not isinstance(request, dict) or not isinstance(request.get('query'), str) or not isinstance(request.get('reference'), str):
    raise ValueError('SQL 입력을 확인해 주세요.')

connection = sqlite3.connect(':memory:')
${setup}

connection.execute('PRAGMA query_only = ON')
allowed = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_FUNCTION}
recursive = getattr(sqlite3, 'SQLITE_RECURSIVE', None)
if recursive is not None:
    allowed.add(recursive)
functions = {'count', 'sum', 'avg', 'min', 'max', 'coalesce', 'ifnull', 'nullif', 'round', 'length', 'lower', 'upper', 'date', 'strftime'}${extraFunctions}

def authorize(action, first, second, database, source):
    if action not in allowed:
        return sqlite3.SQLITE_DENY
    if action == sqlite3.SQLITE_FUNCTION and (second or first or '').lower() not in functions:
        return sqlite3.SQLITE_DENY
    return sqlite3.SQLITE_OK

connection.set_authorizer(authorize)
remaining = 200
def count_steps():
    global remaining
    remaining -= 1
    return 1 if remaining < 0 else 0
connection.set_progress_handler(count_steps, 1000)
connection.setlimit(sqlite3.SQLITE_LIMIT_SQL_LENGTH, 2048)

def without_leading_comments(query):
    text = query.lstrip()
    while True:
        if text.startswith('--'):
            newline = text.find('\n')
            text = '' if newline < 0 else text[newline + 1:].lstrip()
        elif text.startswith('/*'):
            end = text.find('*/', 2)
            text = '' if end < 0 else text[end + 2:].lstrip()
        else:
            return text

def rows_for(query):
    if len(query.encode('utf-8')) > 2048:
        raise ValueError('쿼리는 2KB 이하로 작성해 주세요.')
    if not without_leading_comments(query).lower().startswith(('select', 'with')):
        raise ValueError('SELECT 또는 WITH 조회 쿼리만 실행할 수 있어요.')
    rows = connection.execute(query).fetchmany(41)
    if len(rows) > 40:
        raise ValueError('결과가 40행을 넘어가요. 조건을 좁혀 주세요.')
    return rows

try:
    expected = rows_for(request['reference'])
    actual = rows_for(request['query'])
    result = {'passed': actual == expected, 'actual': actual, 'expected': expected}
except (sqlite3.Error, ValueError) as error:
    result = {'passed': False, 'error': str(error)}

print(json.dumps(result, ensure_ascii=False))`
}

export const SQL_RUNNER_CODE = runnerCode(BASIC_SETUP)
export const SQL_INTERMEDIATE_RUNNER_CODE = runnerCode(
  INTERMEDIATE_SETUP,
  "\nfunctions.update({'row_number', 'lag', 'rank'})",
)
