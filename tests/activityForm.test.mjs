import './setupDom.mjs'
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import {
  activityPayload, datePatch, draftFor, draftProblem, guessCategory, pickCategory, sendAttachments, undecidedPatch,
} from '../src/features/activityLog/activityForm.ts'
import { sortPhotos } from '../src/features/albums/photoFiles.ts'

const categories = [
  { key: 'GENERAL', name: '일반' }, { key: 'SEMINAR', name: '세미나' }, { key: 'MT', name: 'MT' }, { key: 'EVENT', name: '행사' },
]
const file = (name, type = 'image/jpeg') => new File(['x'], name, { type })

let calls
let respond
beforeEach(() => { calls = []; respond = () => undefined })
globalThis.fetch = async (url, init = {}) => {
  const body = init.body
  const sent = typeof body?.getAll === 'function' ? [...body.getAll('files'), ...body.getAll('file')].map((entry) => entry.name) : []
  calls.push([init.method ?? 'GET', String(url), ...sent])
  return respond(String(url), init, sent) ?? Response.json({})
}

test('the category is the one named in the title, else 행사', () => {
  assert.equal(guessCategory('2학기 mt', categories), 'MT')
  assert.equal(guessCategory('종강총회', categories), 'EVENT')
  assert.equal(guessCategory('일반 모임', categories), 'EVENT', '일반 is the fallback bucket, not a match')
  assert.equal(guessCategory('종강총회', [{ key: 'WEB', name: '웹' }]), 'WEB')
  assert.equal(guessCategory('종강총회', []), '')
})

test('a new post is public, dated by the server, and never overrides a chosen category', () => {
  const draft = { ...draftFor(null), title: ' 세미나 회고 ', eventDate: '2026-12-22', description: '<p>본문</p>' }
  assert.deepEqual(activityPayload(draft, categories), {
    kind: 'ACTIVITY', category: 'SEMINAR', title: '세미나 회고', description: '<p>본문</p>',
    eventDate: '2026-12-22', endDate: '2026-12-22', startTime: '', endTime: '', dateUndecided: false,
    showOnTimeline: true, timelineStatus: '', timelineTerm: '2026 2학기', dateLabel: '',
  })
  assert.equal(activityPayload({ ...draft, category: 'EVENT' }, categories).category, 'EVENT')
})

test('a planned activity that is written up drops its planned status, term and wording', () => {
  const planned = { id: 5, kind: 'ACTIVITY', title: '종강총회', eventDate: null, timelineStatus: 'PLANNED', timelineTerm: '2026 겨울방학', dateLabel: '12월 중', showOnTimeline: true }
  const recording = draftFor(planned, true)
  assert.equal(draftProblem(recording), '날짜를 고르거나 "아직 미정"을 눌러 주세요.')
  const payload = activityPayload({ ...recording, ...datePatch(recording, '2026-12-22') }, categories)
  assert.equal(payload.timelineStatus, '')
  assert.equal(payload.timelineTerm, '2026 2학기')
  assert.equal(payload.dateLabel, '')
  assert.equal(payload.eventDate, '2026-12-22')

  // The same through the edit form, where the entry opens as it is and the day settles it.
  const editing = draftFor(planned)
  assert.equal(editing.timelineStatus, 'PLANNED')
  assert.equal({ ...editing, ...datePatch(editing, '2026-12-22') }.timelineStatus, '')
})

test('editing keeps what the form was not asked to change', () => {
  const item = { id: 6, kind: 'ACTIVITY', title: 'MT', category: 'MT', eventDate: '2026-11-01', endDate: '2026-11-02', timelineStatus: 'DONE', timelineTerm: '2026 2학기', dateLabel: '11월 초', showOnTimeline: false }
  const payload = activityPayload(draftFor(item), categories, item)
  assert.equal(payload.endDate, '2026-11-02', 'a multi-day entry stays multi-day')
  assert.equal(payload.timelineStatus, 'DONE')
  assert.equal(payload.dateLabel, '11월 초')
  assert.equal(payload.showOnTimeline, false, 'an edit must not publish a members-only record')

  const plain = { ...item, description: '첫 줄\n둘째 줄' }
  assert.equal(activityPayload(draftFor(plain), categories, plain).description, undefined, 'untouched text is not rewritten as HTML')
  assert.equal(activityPayload({ ...draftFor(plain), description: '<p>첫 줄<br>둘째 줄</p>' }, categories, plain).description, undefined, 'nor after the editor was only tapped')
  const longer = { ...draftFor(plain), description: '첫 줄\n둘째 줄\n셋째 줄' }
  assert.equal(activityPayload(longer, categories, { ...plain, kind: 'SCHEDULE' }).description, longer.description, 'the calendar prints it as text')
  assert.match(activityPayload({ ...draftFor(plain), description: '<p>새 글</p>' }, categories, plain).description, /새 글/)
  assert.equal(activityPayload({ ...draftFor(plain), description: '' }, categories, plain).description, '', 'clearing the text is a change')
})

test('a category that was deleted meanwhile falls back to the guess, unless the activity is already saved with it', () => {
  const draft = { ...draftFor(null), title: '가을 세미나', category: 'GONE' }
  assert.equal(pickCategory(draft, categories), 'SEMINAR')
  assert.equal(pickCategory(draft, categories, { id: 1, category: 'GONE' }), 'GONE')
  assert.equal(pickCategory({ ...draft, category: 'MT' }, categories), 'MT')
})

test('undecided clears the day and its times; a wrong range is refused', () => {
  const dated = { ...draftFor(null), title: '모임', eventDate: '2026-12-22', startTime: '18:00' }
  const undecided = { ...dated, ...undecidedPatch(true) }
  assert.equal(draftProblem(undecided), '')
  const payload = activityPayload(undecided, categories)
  assert.equal(payload.eventDate, undefined)
  assert.equal(payload.startTime, '')
  assert.match(draftProblem({ ...dated, endDate: '2026-12-21' }), /종료일/)
  assert.match(draftProblem({ ...dated, endTime: '17:00' }), /끝나는 시각/)
  assert.match(draftProblem({ ...dated, title: ' ' }), /제목/)
})

test('photos go to one private album, last first, so the first picked is the cover', async () => {
  respond = (url, init) => {
    if (url.startsWith('/api/albums?')) return Response.json([])
    if (url === '/api/albums' && init.method === 'POST') return Response.json({ id: 9 })
    if (url === '/api/albums/9/photos') return Response.json({ uploaded: [{}], rejected: [] })
    return undefined
  }
  const progress = []
  const result = await sendAttachments(77, [file('a.jpg'), file('b.jpg')], [file('notes.txt', 'text/plain')], (sent) => progress.push(sent))
  assert.deepEqual(calls, [
    ['GET', '/api/albums?activityId=77'], ['POST', '/api/albums'],
    ['POST', '/api/albums/9/photos', 'b.jpg'], ['POST', '/api/albums/9/photos', 'a.jpg'],
    ['POST', '/api/club-activities/77/files', 'notes.txt'],
  ])
  assert.deepEqual(progress, [1, 2])
  assert.deepEqual(result, { problems: [], photosLeft: [], filesLeft: [] })
})

test('what failed comes back in the picked order, and sending it again reuses the album', async () => {
  let down = true
  respond = (url, _init, sent) => {
    if (url.startsWith('/api/albums?')) return Response.json([{ id: 9 }])
    if (url === '/api/albums/9/photos') {
      if (sent[0] === 'broken.jpg') return Response.json({ uploaded: [], rejected: [{ filename: 'broken.jpg', message: '사진을 읽지 못했습니다.' }] })
      if (sent[0] === 'b.jpg' && down) return Response.json({ message: '연결이 끊겼습니다.' }, { status: 503 })
      return Response.json({ uploaded: [{}], rejected: [] })
    }
    return undefined
  }
  const first = await sendAttachments(77, [file('a.jpg'), file('b.jpg'), file('broken.jpg'), file('d.jpg')], [])
  assert.deepEqual(first.photosLeft.map((photo) => photo.name), ['a.jpg', 'b.jpg', 'broken.jpg'])
  assert.equal(first.problems.length, 2)
  assert.match(first.problems.join(' '), /broken\.jpg: 사진을 읽지 못했습니다/)
  assert.match(first.problems.join(' '), /사진 2장을 올리지 못했어요/)

  down = false
  calls = []
  const again = await sendAttachments(77, first.photosLeft.slice(0, 2), [])
  assert.deepEqual(again.photosLeft, [])
  assert.equal(calls.some(([method, url]) => method === 'POST' && url === '/api/albums'), false)
})

test('only photos an album takes are kept, and the rest are named', () => {
  const big = file('big.jpg')
  Object.defineProperty(big, 'size', { value: 15 * 1024 * 1024 + 1 })
  const { sendable, skipped } = sortPhotos([file('a.png', 'image/png'), file('b.heic', 'image/heic'), big])
  assert.deepEqual(sendable.map((photo) => photo.name), ['a.png'])
  assert.deepEqual(skipped, ['b.heic: JPEG와 PNG만 올릴 수 있어요.', 'big.jpg: 15MB를 넘어서 건너뛰었어요.'])
})
