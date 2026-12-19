import { test } from 'node:test'
import assert from 'node:assert/strict'
import { courseQuestions } from '../src/pages/study/practice/bank.ts'
import { certificationQuestions } from '../src/pages/study/practice/certificationStarters.ts'
import { studyOutline } from '../src/pages/study/studyOutline.ts'

test('every app, Git, prompt and security chapter has answerable practice questions', () => {
  const ids = new Set()
  for (const studyId of ['app', 'git', 'prompt', 'security']) {
    const questions = courseQuestions[studyId]
    assert.equal(studyOutline[studyId].length, studyId === 'app' ? 6 : studyId === 'security' ? 13 : 12, `${studyId} outline`)
    assert.equal(questions.length, studyId === 'app' ? 12 : studyId === 'security' ? 33 : 30, studyId)
    for (const [index, chapter] of studyOutline[studyId].entries()) {
      const matching = questions.filter((question) => question.chapter === chapter.id)
      assert.equal(matching.length, index < 6 ? 2 : 3, `${studyId}/${chapter.id}`)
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

test('no lesson quiz gives its answer away by position or length', () => {
  const unique = (lengths, value) => lengths.filter((length) => length === value).length === 1
  for (const [studyId, questions] of Object.entries(courseQuestions)) {
    // The bank spreads answers by rank modulo the choice count, so a course stays even only while all its questions have three.
    assert.ok(questions.every((question) => question.choices.length === 3), `${studyId}: every lesson question has three choices`)
    const positions = [0, 1, 2].map((position) => questions.filter((question) => question.answer === position).length)
    assert.ok(Math.max(...positions) - Math.min(...positions) <= 1, `${studyId} answer positions ${positions.join('/')}`)
    // With three choices the answer is the single longest (or shortest) about a third of the time by chance. Too often
    // gives it away, and so does almost never ("the longest one is wrong"), so both counts stay in a band around that.
    const lengths = questions.map((question) => question.choices.map((choice) => [...choice].length))
    const longest = questions.filter((question, i) => lengths[i][question.answer] === Math.max(...lengths[i]) && unique(lengths[i], lengths[i][question.answer]))
    const shortest = questions.filter((question, i) => lengths[i][question.answer] === Math.min(...lengths[i]) && unique(lengths[i], lengths[i][question.answer]))
    const [low, high] = [Math.ceil(questions.length * 0.15), Math.floor(questions.length * 0.4)]
    for (const [what, count] of [['longest', longest.length], ['shortest', shortest.length]]) {
      assert.ok(count >= low && count <= high, `${studyId}: the answer is the ${what} choice in ${count} of ${questions.length} (allowed ${low}..${high})`)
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
