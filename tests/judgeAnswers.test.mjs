import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'
import { ANSWER_SOURCE_FILES, answerSourceExercises, answerSourcePath, buildAnswerBank, stripExerciseAnswers } from '../scripts/exercise-answers.mjs'

const root = new URL('../', import.meta.url)

test('runner/answers.json matches the problem sources (run scripts/gen-judge-answers.mjs)', async () => {
  const committed = JSON.parse(readFileSync(new URL('runner/answers.json', root), 'utf8'))
  assert.deepEqual(committed, buildAnswerBank(await answerSourceExercises()))
  assert.ok(Object.keys(committed.answers).length >= 100)
})

test('the build copy of every problem file keeps no solution or explanation', async () => {
  for (const name of ANSWER_SOURCE_FILES) {
    const path = answerSourcePath(name)
    const original = readFileSync(new URL(path, root), 'utf8')
    const stripped = stripExerciseAnswers(original, path)
    const { diagnostics } = ts.transpileModule(stripped, { reportDiagnostics: true, fileName: path })
    assert.deepEqual(diagnostics, [], `${name} still parses`)
    const { default: exercises } = await import(new URL(path, root).href)
    for (const exercise of exercises) {
      for (const [lang, code] of Object.entries(exercise.solution)) {
        // The longest answer line found nowhere else in the source (not in a starter or another exercise), without escapes.
        const [line] = code.split('\n').map((entry) => entry.trim())
          .filter((entry) => entry.length >= 12 && !/[\\`$]/.test(entry) && original.split(entry).length === 2).sort((a, b) => b.length - a.length)
        if (line) assert.ok(!stripped.includes(line), `${exercise.id} ${lang} solution: ${line}`)
      }
      if (exercise.explain.length >= 20) assert.ok(!stripped.includes(exercise.explain.slice(0, 60)), `${exercise.id} explain`)
    }
  }
})

test('stripping keeps the solution languages and the examples, and refuses shapes it cannot rewrite', () => {
  const source = `export default [{ id: 'x', examples: [{ stdin: '1', expected: '1', explain: 'example stays' }], solution: { c: 'int main(){}', "python": 'print(1)' }, explain: 'answer goes' }]`
  const out = stripExerciseAnswers(source, 'x.ts')
  assert.match(out, /solution: \{ "c": '', "python": '' \}/)
  assert.match(out, /explain: 'example stays'/)
  assert.doesNotMatch(out, /answer goes|int main|print\(1\)/)
  assert.throws(() => stripExerciseAnswers(`const solution = {}; export default [{ id: 'x', solution }]`, 'x.ts'), /one object literal/)
  assert.throws(() => stripExerciseAnswers(`export default [{ id: 'x', solution: make() }]`, 'x.ts'), /one object literal/)
  assert.throws(() => stripExerciseAnswers(`export default [{ id: 'x', solution: { ...base } }]`, 'x.ts'), /plain properties/)
})
