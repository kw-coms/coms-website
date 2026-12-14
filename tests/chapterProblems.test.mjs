import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildChapterProblemCatalog } from '../scripts/gen-chapter-problems.mjs'
import catalog from '../src/pages/study/chapterProblemCatalog.json' with { type: 'json' }
import { chapterProblems, chapterProblemsFor, relatedChaptersFor } from '../src/pages/study/chapterProblems.ts'
import { getChapterProblemDetails } from '../src/pages/study/chapterProblemDetails.ts'
import { numberedProblemNumber } from '../src/pages/study/exercises/problemNumbers.ts'
import { findNumberedExercise, exercisesFor } from '../src/pages/study/exercises/problems/index.ts'
import { STUDIES } from '../src/pages/study/studies.ts'
import { studyOutline } from '../src/pages/study/studyOutline.ts'

test('chapter recommendations only reference existing courses, chapters and public problems', () => {
  const courses = new Set(STUDIES.map(({ id }) => id))
  const judgeBank = JSON.parse(readFileSync(new URL('../runner/numbered-problems.json', import.meta.url), 'utf8'))

  for (const [courseId, chapters] of Object.entries(chapterProblems)) {
    assert.ok(courses.has(courseId), `Unknown course: ${courseId}`)
    const outline = studyOutline[courseId]
    assert.ok(outline?.length, `Missing outline: ${courseId}`)
    const baseCourse = courseId.split('-')[0]

    for (const [chapterId, references] of Object.entries(chapters)) {
      const chapter = outline.find(({ id }) => id === chapterId)
      assert.ok(chapter, `Unknown chapter: ${courseId}#${chapterId}`)
      assert.ok(references.length >= 1 && references.length <= 4, `Expected 1–4 problems for ${courseId}#${chapterId}`)

      const destinations = new Set()
      for (const reference of references) {
        const { kind, id, note } = reference
        const label = `${courseId}#${chapterId} ${kind}:${id}`
        assert.ok(note.trim() && !note.includes('\n'), `Missing one-line note: ${label}`)
        const details = getChapterProblemDetails(reference, courseId)
        assert.ok(details?.href, `Missing link: ${label}`)
        assert.ok(!destinations.has(details.href), `Duplicate recommendation: ${label}`)
        destinations.add(details.href)

        if (kind === 'exercise') {
          assert.ok(exercisesFor(baseCourse).some((problem) => problem.id === id), `Exercise unavailable for this course: ${label}`)
        }
        const number = kind === 'algorithm' ? id : kind === 'exercise' ? numberedProblemNumber(id) : undefined
        if (number !== undefined) {
          assert.ok(findNumberedExercise(String(number)) && Object.hasOwn(judgeBank, number), `Missing numbered judge problem: ${label}`)
          assert.ok(relatedChaptersFor('algorithm', number).some((link) => link.courseId === courseId && link.chapterId === chapterId), `Missing algorithm backlink: ${label}`)
        }
        if (kind === 'ctf') {
          assert.ok(relatedChaptersFor('ctf', id).some((link) => link.courseId === courseId && link.chapterId === chapterId), `Missing CTF backlink: ${label}`)
        }
      }
    }
  }

  assert.deepEqual(chapterProblemsFor('arduino', 'start'), [])
  assert.deepEqual(relatedChaptersFor('algorithm', -1), [])
})

test('public card metadata matches the real source banks and contains only the allowed fields', () => {
  assert.deepEqual(catalog, buildChapterProblemCatalog(), 'Regenerate with node --import tsx scripts/gen-chapter-problems.mjs')
})
