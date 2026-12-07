import assert from 'node:assert/strict'
import { test } from 'node:test'
import { certificationCards } from '../src/pages/study/practice/certificationDirectory.ts'
import { certificationTracks } from '../src/pages/study/practice/certificationCatalog.ts'
import { certificationLoaders } from '../src/pages/study/practice/certificationLoaders.ts'

test('the study hub shows one card for every certification track', () => {
  assert.deepEqual(certificationCards.map((card) => card.id).sort(), Object.keys(certificationTracks).sort())
  for (const card of certificationCards) {
    // A track may add a former name in brackets, e.g. 프로그래밍기능사 (구 정보처리기능사).
    assert.ok(certificationTracks[card.id].title.startsWith(card.title), `${card.id}: ${card.title}`)
    assert.ok(card.mark.length >= 2 && card.mark.length <= 3, card.id)
    assert.ok(card.provider.trim() && card.focus.trim(), card.id)
  }
})

test('every track loads lazily as the same data the catalog holds', async () => {
  assert.deepEqual(Object.keys(certificationLoaders).sort(), Object.keys(certificationTracks).sort())
  for (const [id, load] of Object.entries(certificationLoaders)) assert.equal(await load(), certificationTracks[id], id)
})
