// Run with node --import tsx scripts/gen-chapter-problems.mjs.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { chapterProblems } from '../src/pages/study/chapterProblems.ts'
import { findExercise, numberedExercises } from '../src/pages/study/exercises/problems/index.ts'
import { judgeTier } from '../src/pages/study/exercises/judgeTiers.ts'
import { SQL_EXERCISES_BY_COURSE } from '../src/pages/study/practice/sqlBank.ts'

const ctfDirectory = new URL('../backend/src/main/resources/ctf/', import.meta.url)
const output = new URL('../src/pages/study/chapterProblemCatalog.json', import.meta.url)
const ctfDifficulty = { BEGINNER: '입문', INTERMEDIATE: '중급', ADVANCED: '고급' }

export function buildChapterProblemCatalog() {
  const ctf = new Map()
  for (const file of readdirSync(ctfDirectory).filter((name) => name.endsWith('.json'))) {
    const rows = JSON.parse(readFileSync(new URL(file, ctfDirectory), 'utf8'))
    for (const { id, title, difficulty } of rows) {
      if (ctf.has(id)) throw new Error(`Duplicate CTF id: ${id}`)
      ctf.set(id, { title, difficulty: ctfDifficulty[difficulty] })
    }
  }

  const numbered = new Map(numberedExercises.map(({ number, problem }) => [String(number), problem]))
  const catalog = new Map()
  for (const [courseId, chapters] of Object.entries(chapterProblems)) {
    for (const reference of Object.values(chapters).flat()) {
      const { kind, id } = reference
      let metadata
      if (kind === 'algorithm') {
        const problem = numbered.get(id)
        if (problem) metadata = { title: problem.title, difficulty: judgeTier(problem).label }
      } else if (kind === 'exercise') {
        const problem = findExercise(id)
        if (problem) metadata = { title: problem.title, difficulty: `레벨 ${problem.level}` }
      } else if (kind === 'sql') {
        const problem = SQL_EXERCISES_BY_COURSE[courseId]?.find((entry) => entry.id === id)
        if (problem) metadata = { title: problem.title, difficulty: courseId === 'sql' ? '기초' : '중급' }
      } else if (kind === 'ctf') {
        metadata = ctf.get(id)
      }

      const key = `${kind}:${id}`
      if (!metadata?.title || !metadata.difficulty) throw new Error(`Missing public metadata for ${courseId} ${key}`)
      // Only this explicit public projection goes to the browser.
      catalog.set(key, { title: metadata.title, difficulty: metadata.difficulty })
    }
  }
  return Object.fromEntries([...catalog].sort(([left], [right]) => left.localeCompare(right, 'en')))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(output, JSON.stringify(buildChapterProblemCatalog(), null, 2) + '\n')
}
