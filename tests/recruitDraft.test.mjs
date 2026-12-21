import assert from 'node:assert/strict'
import test from 'node:test'
import { parseRecruitDraft, serializeRecruitDraft } from '../src/utils/recruitDraft.ts'

const empty = { name: '', motive: '', experience: '', expectation: '' }

test('recruit draft round-trips, drops bad values, and never carries consent', () => {
  const draft = { form: { ...empty, motive: '열심히 하겠습니다' }, interests: ['웹'], otherInterest: '', otherGrade: '' }
  const raw = serializeRecruitDraft(draft)
  assert.deepEqual(parseRecruitDraft(raw, empty), draft)
  assert.equal(raw.includes('consent'), false)
  assert.equal(serializeRecruitDraft({ form: empty, interests: [], otherInterest: '', otherGrade: '' }), null)
  assert.deepEqual(parseRecruitDraft('{not json', empty).form, empty)
  assert.deepEqual(parseRecruitDraft(JSON.stringify({ form: { name: 3, motive: 'x'.repeat(2000) }, interests: ['웹', 5] }), empty).interests, ['웹'])
  assert.equal(parseRecruitDraft(JSON.stringify({ form: { name: 3, motive: 'x'.repeat(2000) } }), empty).form.motive.length, 700)
  assert.equal(parseRecruitDraft(JSON.stringify({ form: { name: 3 } }), empty).form.name, '')
})
