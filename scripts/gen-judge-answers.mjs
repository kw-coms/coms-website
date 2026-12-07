// Run with node --import tsx scripts/gen-judge-answers.mjs. Writes runner/answers.json from the problem sources;
// tests/judgeAnswers.test.mjs fails when the committed file is out of date.
import { writeFileSync } from 'node:fs'
import { answerSourceExercises, buildAnswerBank } from './exercise-answers.mjs'


writeFileSync(new URL('../runner/answers.json', import.meta.url), `${JSON.stringify(buildAnswerBank(await answerSourceExercises()), null, 1)}\n`)
