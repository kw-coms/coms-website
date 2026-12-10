import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'

import { AuthContext } from '../src/contexts/useAuth.ts'
import MemberLink from '../src/components/MemberLink.tsx'
import { memberLabel } from '../src/utils/memberProfile.ts'

function render(props, user = { profileId: 'h3n8vw5r2c' }) {
  return renderToStaticMarkup(createElement(
    AuthContext.Provider, { value: { user } },
    createElement(MemoryRouter, null, createElement(MemberLink, props)),
  ))
}

// 기수 + 이름, 기수가 없으면 이름만
assert.equal(memberLabel('홍길동', '60'), '60기 홍길동')
assert.equal(memberLabel('홍길동', 60), '60기 홍길동')
assert.equal(memberLabel('홍길동', '60기'), '60기 홍길동')
assert.equal(memberLabel('홍길동', null), '홍길동')
assert.equal(memberLabel('홍길동', undefined), '홍길동')
assert.equal(memberLabel('홍길동', ''), '홍길동')
assert.equal(memberLabel('홍길동', '0'), '홍길동')
assert.equal(memberLabel('홍길동', 'null'), '홍길동')
assert.equal(memberLabel('홍길동', 'OB'), '홍길동')
// 이미 기수가 붙어 온 이름(커뮤니티 authorDisplayName)은 두 번 붙이지 않는다
assert.equal(memberLabel('60기 홍길동', '60'), '60기 홍길동')

// 링크: 진짜 앵커, 프로필 주소, 기수+이름 한 덩어리
const linked = render({ profileId: 'k7m2xq9p4d', name: '홍길동', generation: '60' })
assert.match(linked, /<a [^>]*href="\/members\/k7m2xq9p4d"/)
assert.match(linked, />60기 홍길동<\/a>/)
assert.match(linked, /title="60기 홍길동 프로필 보기"/)

// 기수 없음: 이름만, "null기"/"0기" 없음
const noGen = render({ profileId: 'k7m2xq9p4d', name: '홍길동', generation: null })
assert.match(noGen, />홍길동<\/a>/)
assert.doesNotMatch(noGen, /null기|0기/)

// profileId 없음(익명·탈퇴): 링크 없이 글자만
const anonymous = render({ profileId: null, name: '익명1' })
assert.doesNotMatch(anonymous, /<a /)
assert.match(anonymous, /익명1/)

// 로그아웃 상태: 링크 없이 기수+이름 글자만
const guest = render({ profileId: 'k7m2xq9p4d', name: '홍길동', generation: '60' }, null)
assert.doesNotMatch(guest, /<a /)
assert.match(guest, />60기 홍길동</)

// 본인도 같은 모양, 본인 프로필로 간다
const self = render({ profileId: 'h3n8vw5r2c', name: '나', generation: '55' })
assert.match(self, /href="\/members\/h3n8vw5r2c"[^>]*>55기 나<\/a>/)

// dense: 24px 눌림 영역
assert.match(render({ profileId: 'k7m2xq9p4d', name: '홍길동', dense: true }), /min-h-6/)

console.log('memberLink ok')
