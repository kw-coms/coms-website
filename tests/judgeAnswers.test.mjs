import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import viteConfig from '../vite.config.js'
import { ANSWER_SOURCE_FILES, answerSourceExercises, answerSourcePath, buildAnswerBank, stripExerciseAnswers } from '../scripts/exercise-answers.mjs'

const root = new URL('../', import.meta.url)

// runner/answers.json is server-only now (docs/server-only-answers.md). The bank built from the sources is always
// checked for shape; comparing the server's copy with it needs COMS_ANSWERS_DIR, so CI cannot tell a stale server file.
test('the answer bank builds from the problem sources', async () => {
  const bank = buildAnswerBank(await answerSourceExercises())
  assert.equal(bank.version, 1)
  assert.ok(Object.keys(bank.answers).length >= 100)
})

test('the server answers.json matches the problem sources (needs COMS_ANSWERS_DIR; run scripts/gen-judge-answers.mjs)',
  { skip: process.env.COMS_ANSWERS_DIR ? false : 'COMS_ANSWERS_DIR is not set; the answers file is server-only' }, async () => {
    const committed = JSON.parse(readFileSync(join(process.env.COMS_ANSWERS_DIR, 'answers.json'), 'utf8'))
    assert.deepEqual(committed, buildAnswerBank(await answerSourceExercises()))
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
  assert.throws(() => stripExerciseAnswers(`export default [{ id: 'x', ...answer }]`, 'x.ts'), /list their fields directly/)
  assert.throws(() => stripExerciseAnswers(`export default [{ ...common, solution: { c: 'x' } }]`, 'x.ts'), /list their fields directly/)
  assert.throws(() => stripExerciseAnswers(`export default [{ id: 'x', ['solution']: { c: 'x' } }]`, 'x.ts'), /list their fields directly/)
  assert.throws(() => stripExerciseAnswers(`export const answer = { solution: { c: 'x' }, explain: 'y' }`, 'x.ts'), /directly on an exercise object/)
})

test('the Vite config runs the stripper on exactly the answer source files', async () => {
  const plugin = viteConfig.plugins.flat().find((entry) => entry?.name === 'coms-strip-exercise-answers')
  assert.ok(plugin, 'plugin registered')
  assert.equal(plugin.enforce, 'pre')
  for (const name of ANSWER_SOURCE_FILES) {
    const path = answerSourcePath(name)
    const code = readFileSync(new URL(path, root), 'utf8')
    const id = fileURLToPath(new URL(path, root)).replaceAll('\\', '/')
    assert.equal(plugin.transform(code, `${id}?v=1`)?.code, stripExerciseAnswers(code, path), name)
  }
  const other = fileURLToPath(new URL('src/pages/study/exercises/problems/index.ts', root))
  assert.equal(plugin.transform('export const solution = 1', other), null)
})
