import assert from 'node:assert/strict'
import { test } from 'node:test'
import { certificationTracks } from '../src/pages/study/practice/certificationCatalog.ts'

// One test per track so a failure names the track that is still thin.
for (const track of Object.values(certificationTracks)) {
  test(`${track.id} material is deep enough to prepare for the exam`, () => {
    assert.ok(track.sections.length >= 8, `${track.id} sections >= 8`)
    for (const section of track.sections) {
      const where = `${track.id}/${section.id}`
      assert.ok(section.concept.length >= 120, `${where} concept`)
      assert.ok((section.deepDive?.length ?? 0) >= 3, `${where} deepDive has 3+ paragraphs`)
      for (const paragraph of section.deepDive ?? []) assert.ok(paragraph.length >= 120, `${where} deepDive paragraph`)
      assert.ok((section.examples?.length ?? 0) >= 2, `${where} examples`)
      for (const example of section.examples ?? []) assert.ok(example.problem.length >= 30 && example.solution.length >= 80, `${where} example`)
      assert.ok((section.keyPoints?.length ?? 0) >= 6, `${where} keyPoints`)
      assert.ok(section.commonMistake.length >= 60, `${where} commonMistake`)
    }
    assert.ok(track.questions.length >= 60, `${track.id} questions >= 60`)
    for (const question of track.questions) assert.ok(question.explanation.length >= 80, `${question.id} explanation says why the answer is right and the others are wrong`)
    assert.ok(track.practicals.length >= 12, `${track.id} practicals >= 12`)
    for (const practical of track.practicals) assert.ok(practical.explanation.length >= 60, `${practical.id} explanation`)
  })
}
