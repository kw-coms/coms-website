import assert from 'node:assert/strict'
import { test } from 'node:test'
import { certificationTracks } from '../src/pages/study/practice/certificationCatalog.ts'
import { examFacts, parseProgress, pickMockExam, topicStats, wrongQuestions, writtenTotals, MOCK_QUESTIONS } from '../src/pages/study/practice/certificationProgress.ts'

const tracks = Object.values(certificationTracks)

test('every question belongs to a topic of its track, so topic filters and per-topic scores cover all of them', () => {
  for (const track of tracks) {
    const titles = new Set(track.sections.map((section) => section.title))
    for (const question of track.questions) assert.ok(titles.has(question.chapter), `${track.id}: ${question.id}`)
    assert.equal(topicStats(track, { q: {}, p: [] }).reduce((sum, row) => sum + row.total, 0), track.questions.length, track.id)
  }
})

test('the 시험 정보 list keeps the examNote sentence for sentence', () => {
  for (const track of tracks) {
    const facts = examFacts(track.examNote)
    assert.ok(facts.length >= 2, track.id)
    assert.equal(facts.join(' '), track.examNote.trim().replace(/\s+/g, ' '), track.id)
  }
})

test('damaged or foreign stored progress reads as empty', () => {
  for (const raw of [null, '', 'nope', '[]', '{"q":5,"p":"x"}']) assert.deepEqual(parseProgress(raw), { q: {}, p: [] }, String(raw))
  assert.deepEqual(parseProgress('{"q":{"a":1,"b":0,"c":7},"p":["x",3]}'), { q: { a: 1, b: 0 }, p: ['x'] })
})

test('wrong answers form the 오답 노트 and leave it when answered correctly', () => {
  const { questions } = certificationTracks.sqld
  const [one, two, three] = questions
  let progress = parseProgress(JSON.stringify({ q: { [one.id]: 0, [two.id]: 1, [three.id]: 0 }, p: [] }))
  assert.deepEqual(wrongQuestions(questions, progress).map((question) => question.id), [one.id, three.id])
  progress = { ...progress, q: { ...progress.q, [one.id]: 1 } }
  assert.deepEqual(wrongQuestions(questions, progress).map((question) => question.id), [three.id])
  assert.deepEqual(writtenTotals(questions, progress), { correct: 2, wrong: 1, solved: 0 })
})

test('a mock exam is a unique random sample that every track can fill', () => {
  for (const track of tracks) assert.ok(track.questions.length >= MOCK_QUESTIONS, track.id)
  const sample = pickMockExam(certificationTracks.engineer.questions)
  assert.equal(sample.length, MOCK_QUESTIONS)
  assert.equal(new Set(sample.map((question) => question.id)).size, MOCK_QUESTIONS)
  assert.deepEqual(pickMockExam([1, 2, 3, 4], 4, () => 0), [2, 3, 4, 1])
})
