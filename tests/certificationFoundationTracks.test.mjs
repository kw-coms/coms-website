import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foundationTracks } from '../src/pages/study/practice/certificationFoundationTracks.ts'

test('five foundation qualification tracks have usable lessons, written practice and guided tasks', () => {
  assert.deepEqual(Object.keys(foundationTracks).sort(), [
    'it-industrial', 'it-technician', 'linux-2', 'network-2', 'security-industrial',
  ])
  const allIds = new Set()
  for (const [id, track] of Object.entries(foundationTracks)) {
    assert.equal(track.id, id)
    assert.ok(track.title && track.provider && track.examNote)
    assert.ok(new URL(track.officialUrl).protocol === 'https:')
    assert.ok(track.sections.length >= 4)
    assert.ok(track.questions.length >= 12)
    assert.ok(track.practicals.length >= 3)
    const chapters = new Set(track.sections.map((section) => section.title))
    for (const section of track.sections) {
      assert.ok(section.id && section.concept && section.workedExample && section.commonMistake)
    }
    for (const question of track.questions) {
      assert.equal(allIds.has(question.id), false, question.id)
      allIds.add(question.id)
      assert.ok(chapters.has(question.chapter), question.id)
      assert.equal(question.choices.length, 3)
      assert.equal(new Set(question.choices).size, 3)
      assert.ok(Number.isInteger(question.answer) && question.answer >= 0 && question.answer < 3)
      assert.ok(question.prompt && question.explanation)
    }
    for (const practical of track.practicals) {
      assert.equal(allIds.has(practical.id), false, practical.id)
      allIds.add(practical.id)
      assert.ok(practical.title && practical.data && practical.prompt && practical.answer && practical.explanation)
    }
  }
  assert.match(foundationTracks['it-technician'].title, /프로그래밍기능사/)
  assert.match(foundationTracks['it-technician'].examNote, /작업형/)
  assert.match(foundationTracks['linux-2'].examNote, /객관식 2차/)
})
