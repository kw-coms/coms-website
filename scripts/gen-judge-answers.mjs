// Run with node --import tsx scripts/gen-judge-answers.mjs <server-answers-dir>. Writes <dir>/answers.json from the
// problem sources. The file is server-only (docs/server-only-answers.md) and not in the repository;
// tests/judgeAnswers.test.mjs checks it against the sources when COMS_ANSWERS_DIR points at that directory.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { answerSourceExercises, buildAnswerBank } from './exercise-answers.mjs'

const directory = process.argv[2] ?? process.env.COMS_ANSWERS_DIR
if (!directory) {
  console.error('Usage: node --import tsx scripts/gen-judge-answers.mjs <server-answers-dir>  (or COMS_ANSWERS_DIR)')
  process.exit(2)
}
writeFileSync(join(directory, 'answers.json'), `${JSON.stringify(buildAnswerBank(await answerSourceExercises()), null, 1)}\n`, { mode: 0o600 })
