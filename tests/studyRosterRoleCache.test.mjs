import './setupDom.mjs'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext } from '../src/contexts/useAuth.ts'

registerHooks({ load(url, context, next) { return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) } })
const { default: StudyGroupPage } = await import('../src/pages/study/groups/StudyGroupPage.tsx')
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const group = {
  id: 1, name: '테스트 스터디', description: '설명', topicTags: [], term: '2026-2', kind: 'STUDY',
  schedule: '', place: '', capacity: null, createdBy: null, createdAt: '', updatedAt: '',
  leaderStudentId: null, leader: false, leaderName: '리더', status: 'ACTIVE', manager: false,
  myMembership: { studentId: 'member', name: '나', role: 'MEMBER', status: 'APPROVED', joinedAt: '' },
  myInterest: null, interestSummary: { total: 0, levels: {}, slots: {}, names: null },
}
const round = { id: 5, groupId: 1, roundNo: 1, date: '2026-01-05', topic: '첫 회차', notes: null, attendanceSessionId: null, attendanceOpen: false, attendanceCode: null, version: 0 }
const row = (studentId, name, profileId) => ({ studentId, name, status: null, source: null, checkedAt: null, approvedMember: true, profileId })
// A plain member is not given other members' ids; a manager is, except for a row the server could not name.
const asMember = [row(null, '리더', 'p-leader'), row('member', '나', 'p-me')]
const asManager = [row('leader', '리더', 'p-leader'), row('member', '나', 'p-me'), row(null, '이름만 남은 회원', 'p-gone')]
let rosterRequests = 0
globalThis.fetch = async url => {
  const path = String(url)
  if (path === '/api/study-groups/1') return Response.json(group)
  if (path === '/api/study-groups/1/sessions') return Response.json([round])
  if (path === '/api/study-groups/1/sessions/5/attendance/roster') {
    rosterRequests += 1
    return Response.json({ members: rosterRequests === 1 ? asMember : asManager })
  }
  return Response.json([])
}

const waitFor = async (ready, turns = 100) => {
  for (let turn = 0; turn < turns && !ready(); turn += 1) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  }
}

const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
const host = document.createElement('div')
document.body.append(host)
const root = createRoot(host)
await act(async () => root.render(h(MemoryRouter, { initialEntries: ['/study/groups/1'] },
  h(QueryClientProvider, { client }, h(AuthContext.Provider,
    { value: { user: { studentId: 'member', role: 'USER' }, permissions: [], permissionsSettled: true } },
    h(Routes, null, h(Route, { path: '/study/groups/:groupId', element: h(StudyGroupPage) })))))))
const roundsTab = () => [...host.querySelectorAll('[role="tab"]')].find(tab => tab.textContent === '회차/출석')
await waitFor(() => Boolean(roundsTab()))
await act(async () => roundsTab().click())
await waitFor(() => host.textContent.includes('이번 출석'))
assert.equal(rosterRequests, 1)
assert.equal(host.querySelectorAll('.study-group-roster select').length, 0, 'a plain member cannot mark attendance')

// The member becomes a manager: the roster read without ids must not be reused for the manual menu.
await act(async () => client.setQueryData(['study', 1, 'member'], { ...group, manager: true }))
await waitFor(() => rosterRequests === 2 && host.textContent.includes('이름만 남은 회원'))
assert.equal(rosterRequests, 2, 'a role change reads the roster again under its own key')
const menus = [...host.querySelectorAll('.study-group-roster select')].map(select => select.getAttribute('aria-label'))
assert.deepEqual(menus, ['리더 출석 상태', '나 출석 상태'], 'only rows with an id get the manual menu')

await act(async () => root.unmount())
client.clear()
host.remove()
console.log('study roster role cache regression passed')
