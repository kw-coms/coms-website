import { test } from 'node:test'
import assert from 'node:assert/strict'
import { courseQuestions, certificationQuestions } from '../src/pages/study/practice/bank.ts'
import { studyOutline } from '../src/pages/study/studyOutline.ts'

test('every app, Git, prompt and security chapter has two answerable practice questions', () => {
  const ids = new Set()
  for (const studyId of ['app', 'git', 'prompt', 'security']) {
    const questions = courseQuestions[studyId]
    assert.equal(questions.length, studyOutline[studyId].length * 2, studyId)
    for (const chapter of studyOutline[studyId]) {
      const matching = questions.filter((question) => question.chapter === chapter.id)
      assert.equal(matching.length, 2, `${studyId}/${chapter.id}`)
      for (const question of matching) {
        assert.ok(question.id.startsWith(`${studyId}-${chapter.id}-`))
        assert.ok(!ids.has(question.id), `duplicate ${question.id}`)
        assert.ok(question.choices[question.answer], question.id)
        assert.equal(new Set(question.choices).size, question.choices.length, question.id)
        assert.ok(question.explanation.length > 15, question.id)
        ids.add(question.id)
      }
    }
  }
})

test('each certification session has distinct answerable questions and explanations', () => {
  for (const [track, { questions }] of Object.entries(certificationQuestions)) {
    assert.ok(questions.length >= 6, track)
    assert.equal(new Set(questions.map((question) => question.id)).size, questions.length)
    for (const question of questions) {
      assert.ok(question.choices[question.answer], question.id)
      assert.ok(question.explanation.length > 15, question.id)
    }
  }
})
