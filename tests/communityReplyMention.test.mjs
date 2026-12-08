import assert from 'node:assert/strict'
import { replyMentionFor } from '../src/utils/communityExperience.ts'

// 익명 게시판에서 운영진이 받는 댓글: authorName 은 실명, mentionName 은 공개 익명 이름.
const moderatorView = { authorName: '60기 홍길동', mentionName: '익명(a1b2c3)' }

assert.equal(replyMentionFor(moderatorView, true), '@익명(a1b2c3)', 'anonymous board tags the public label')
assert.ok(!replyMentionFor(moderatorView, true).includes('홍길동'), 'anonymous board never tags the real name')
assert.equal(replyMentionFor({ authorName: '60기 홍길동' }, true), '', 'anonymous board without a public label adds no tag')
assert.equal(replyMentionFor({ authorName: '60기 홍길동' }, false), '@60기 홍길동', 'named boards still tag the author')
assert.equal(replyMentionFor({ authorName: '60기 홍길동', mentionName: ' 60기 홍길동 ' }, false), '@60기 홍길동')
assert.equal(replyMentionFor(null, false), '')

console.log('community reply mention tests passed')
