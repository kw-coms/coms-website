import assert from 'node:assert/strict'
import { test } from 'node:test'
import { daysUntilActivity, latestCompletedActivity, nextActivity } from '../src/data/nextActivity.ts'

test('D-day changes at midnight in Seoul, including across a year boundary', () => {
  assert.equal(daysUntilActivity('2027-01-01', Date.parse('2026-12-31T14:59:59.999Z')), 1)
  assert.equal(daysUntilActivity('2027-01-01', Date.parse('2026-12-31T15:00:00.000Z')), 0)
})

test('selects the closest dated confirmed activity, with live activities first', () => {
  const now = Date.parse('2026-11-24T00:00:00+09:00')
  const event = (title, resolvedStatus, eventDate) => ({ title, resolvedStatus, eventDate })
  const ignored = [event('미정', 'CONFIRMED', null), event('예정', 'PLANNED', '2026-11-24'),
    event('지난 일정', 'CONFIRMED', '2026-11-23'), event('완료', 'DONE', '2026-11-24')]
  const confirmed = [event('다음 주', 'CONFIRMED', '2026-12-01'), event('오늘 일정', 'CONFIRMED', '2026-11-24')]
  assert.equal(nextActivity(ignored, now), undefined)
  assert.deepEqual(nextActivity([...ignored, ...confirmed], now), {
    title: '오늘 일정', days: 0, live: false,
  })
  assert.equal(nextActivity([...confirmed, event('진행 중인 일정', 'LIVE', '2026-11-22')], now).live, true)
})

test('selects the latest actually completed public timeline entry', () => {
  const now = Date.parse('2026-12-06T09:00:00+09:00')
  const item = (id, title, eventDate, resolvedStatus = 'DONE', endDate = null) =>
    ({ id, title, eventDate, endDate, resolvedStatus })
  assert.deepEqual(latestCompletedActivity([
    item(1, '11월 세미나', '2026-11-20'),
    item(2, '12월 세미나', '2026-12-02'),
    item(3, '신청 예정', '2026-12-05', 'PLANNED'),
    item(4, '미확정 종료', '2026-12-05', 'CONFIRMED'),
    item(5, '미래 종료', '2026-12-04', 'DONE', '2026-12-09'),
    item(6, '날짜 미정', null),
    item(7, '잘못된 날짜', '2026-02-30'),
    item(8, '범위 밖 날짜', '2026-99-99'),
    item(9, '시작 뒤에 앞서는 종료', '2026-12-07', 'DONE', '2026-12-01'),
  ], now), { title: '12월 세미나', date: '2026-12-02' })
  assert.equal(latestCompletedActivity([item(4, '미확정 종료', '2026-12-05', 'CONFIRMED')], now), undefined)
})
