import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { SQL_EXERCISES, SQL_EXERCISES_BY_COURSE } from '../src/pages/study/practice/sqlBank.ts'
import { SQL_INTERMEDIATE_RUNNER_CODE, SQL_RUNNER_CODE } from '../src/pages/study/practice/sqlRunnerCode.ts'
import { gradeSql } from '../src/pages/study/practice/sqlRunner.ts'

function evaluate(query, reference, variant = 0, code = SQL_RUNNER_CODE) {
  const result = spawnSync('python3', ['-I', '-c', code], {
    input: JSON.stringify({ query, reference, variant }),
    encoding: 'utf8', timeout: 5000,
  })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

test('every SQL chapter has two executable, distinct practice tasks', () => {
  assert.equal(SQL_EXERCISES.length, 12)
  assert.equal(new Set(SQL_EXERCISES.map((exercise) => exercise.id)).size, SQL_EXERCISES.length)
  for (const chapter of ['start', 'read', 'join', 'practice', 'analysis', 'integrity']) {
    assert.equal(SQL_EXERCISES.filter((exercise) => exercise.chapter === chapter).length, 2)
  }
})

test('all reference queries pass both data sets and incomplete starters do not', () => {
  for (const exercise of SQL_EXERCISES) {
    for (const variant of [0, 1]) {
      assert.equal(evaluate(exercise.solution, exercise.solution, variant).passed, true, `${exercise.id} reference, variant ${variant}`)
    }
    assert.equal(evaluate(exercise.starter, exercise.solution).passed, false, `${exercise.id} starter must need work`)
  }
})

test('all 11 intermediate query exercises grade on distinct non-empty results', async (t) => {
  const exercises = SQL_EXERCISES_BY_COURSE['sql-intermediate']
  assert.equal(exercises.length, 11)
  for (const { id, starter, solution } of exercises) {
    await t.test(id, (exerciseTest) => {
      const expected = [0, 1].map((variant) => {
        const grade = evaluate(solution, solution, variant, SQL_INTERMEDIATE_RUNNER_CODE)
        assert.equal(grade.passed, true, `reference on variant ${variant}: ${grade.error ?? ''}`)
        assert.ok(grade.expected.length > 0, `non-empty reference on variant ${variant}`)
        assert.equal(evaluate(starter, solution, variant, SQL_INTERMEDIATE_RUNNER_CODE).passed, false, `starter on variant ${variant}`)
        return grade.expected
      })
      assert.notDeepEqual(expected[0], expected[1], 'a hard-coded answer for variant 0 must differ from variant 1')
      exerciseTest.diagnostic(`expected rows v0/v1: ${expected[0].length}/${expected[1].length}`)
    })
  }
})

test('the evaluator rejects writes, multiple statements, and excessive result rows', () => {
  const reference = SQL_EXERCISES[0].solution
  for (const query of [
    "DELETE FROM activity WHERE id = 1",
    'SELECT id FROM activity; DELETE FROM activity',
    "WITH inserted AS (DELETE FROM activity RETURNING id) SELECT id FROM inserted",
  ]) {
    assert.equal(evaluate(query, reference).passed, false, query)
  }
  assert.equal(evaluate('SELECT id FROM activity, attendance, attendance AS t2, activity AS a2', reference).passed, false)
})

test('the result shows the data set that actually failed', async () => {
  const previous = globalThis.fetch
  const run = (grade) => ({ stdout: JSON.stringify(grade), stderr: '', exitCode: 0, signal: null, timedOut: false, truncated: false, timeMs: 1 })
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body)
    assert.equal(body.tests.length, 2)
    return new Response(JSON.stringify({
      ok: true, stage: 'run', results: [
        run({ passed: true, actual: [[1]], expected: [[1]] }),
        run({ passed: false, actual: [[0]], expected: [[2]] }),
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    const result = await gradeSql(SQL_EXERCISES[0], 'SELECT 1')
    assert.deepEqual(result, { kind: 'graded', passed: false, actual: [[0]], expected: [[2]], dataSet: 2 })
  } finally {
    globalThis.fetch = previous
  }
})

test('leading comments do not stop a SELECT or WITH query from running', () => {
  const reference = 'SELECT id FROM activity ORDER BY id'
  for (const query of [
    `-- 모든 활동\n${reference}`,
    `/* 번호순 */ ${reference}`,
    `  -- 첫 줄\n  /* 둘째 */\n-- 셋째\nWITH a AS (SELECT id FROM activity) SELECT id FROM a ORDER BY id`,
  ]) assert.equal(evaluate(query, reference).passed, true, query)
  for (const query of ['-- 주석만', '/* 닫히지 않은 주석 SELECT 1', `-- 주석\nDELETE FROM activity`]) {
    assert.equal(evaluate(query, reference).passed, false, query)
  }
  assert.equal(evaluate(`/*/ ${reference}`, reference).passed, false, '/*/ does not close itself')
  assert.match(evaluate('-- 주석만', reference).error, /SELECT 또는 WITH/)
})

test('the join practice says duplicates are expected, so DISTINCT is the wrong answer', () => {
  const join = SQL_EXERCISES.find(({ id }) => id === 'sql-join-people')
  assert.match(join.task, /중복을 없애지 마세요/)
  const distinct = join.solution.replace('SELECT t.participant_code', 'SELECT DISTINCT t.participant_code')
  assert.equal(evaluate(distinct, join.solution).passed, false)
})
