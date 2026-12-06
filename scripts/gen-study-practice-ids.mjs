#!/usr/bin/env node
// Keep the backend completion allowlist aligned with the authored practice banks.
import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { courseQuestions } from '../src/pages/study/practice/bank.ts'
import { SQL_EXERCISES } from '../src/pages/study/practice/sqlBank.ts'

export const PRACTICE_IDS_PATH = resolve(dirname(fileURLToPath(import.meta.url)),
  '../backend/src/main/resources/study-practice-ids.txt')

export function renderPracticeIds() {
  const ids = [...Object.values(courseQuestions).flatMap((questions) => questions.map((question) => question.id)),
    ...SQL_EXERCISES.map((exercise) => exercise.id)]
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate study practice ID')
  return `${ids.sort().join('\n')}\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(PRACTICE_IDS_PATH, renderPracticeIds())
