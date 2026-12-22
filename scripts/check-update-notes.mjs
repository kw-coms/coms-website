// A pull request that changes what members see must also add a line to the update notes
// (src/updateNotes.ts, shown at /updates), or say in its description why none is needed.
// The notes went ten days without an entry while features shipped; a rule nobody checks is
// not followed, so CI checks it.
//
//   node scripts/check-update-notes.mjs <base-ref>     compare <base-ref>...HEAD
//   node scripts/check-update-notes.mjs --self-test
//
// PR_BODY (environment) is the pull request description. A line that starts with
// "업데이트 소식: 해당 없음" followed by a reason turns the check off for that pull request.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const NOTES_FILE = 'src/updateNotes.ts'
const OPT_OUT = /^\s*업데이트 소식\s*:\s*해당 없음\s*[-—–:(]\s*\S.*$/m

// Files a member can see the effect of. Tests, stories and type-only declarations are not.
export function isMemberFacing(path) {
  if (path === NOTES_FILE) return false
  if (!/^(src|public)\//.test(path)) return false
  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(path)) return false
  if (/\.d\.ts$/.test(path)) return false
  return true
}

// The text of a description with its HTML comments left out. The pull request template shows the opt-out
// phrase inside a comment as an example, and a comment is not a statement. Walks the text instead of
// replacing a pattern, so overlapping or unclosed markers cannot leave part of a comment behind: an
// unclosed comment hides everything after it.
export function outsideComments(text) {
  let out = ''
  let at = 0
  while (at < text.length) {
    const open = text.indexOf('<!--', at)
    if (open === -1) return out + text.slice(at)
    out += text.slice(at, open) + '\n'
    const close = text.indexOf('-->', open + 4)
    if (close === -1) return out
    at = close + 3
  }
  return out
}

export function verdict(changedFiles, prBody) {
  const facing = changedFiles.filter(isMemberFacing)
  if (facing.length === 0) return { ok: true, why: 'no member-facing file changed' }
  if (changedFiles.includes(NOTES_FILE)) return { ok: true, why: `${NOTES_FILE} changed` }
  if (OPT_OUT.test(outsideComments(prBody || ''))) return { ok: true, why: 'the description says no note is needed, with a reason' }
  return { ok: false, facing }
}

function selfTest() {
  assert.equal(verdict(['backend/src/A.java', 'docs/x.md'], '').ok, true)
  assert.equal(verdict(['src/pages/Home.tsx'], '').ok, false)
  assert.equal(verdict(['src/pages/Home.tsx', NOTES_FILE], '').ok, true)
  assert.equal(verdict(['src/pages/Home.test.tsx', 'src/types.d.ts'], '').ok, true)
  assert.equal(verdict(['src/styles/a.css'], '## 왜\n업데이트 소식: 해당 없음 — 내부 정리라 화면이 같음\n').ok, true)
  // The opt-out needs a reason: the bare phrase does not pass.
  assert.equal(verdict(['src/styles/a.css'], '업데이트 소식: 해당 없음').ok, false)
  assert.equal(verdict(['src/styles/a.css'], '<!-- 업데이트 소식: 해당 없음 — 이유 -->').ok, false)
  assert.equal(verdict(['src/styles/a.css'], '<!-- 예시\n업데이트 소식: 해당 없음 — 이유\n-->').ok, false)
  assert.equal(outsideComments('a<!--b-->c'), 'a\nc')
  assert.equal(outsideComments('a<!--b'), 'a\n')
  assert.equal(verdict(['src/styles/a.css'], '<!-- <!-- -->\n업데이트 소식: 해당 없음 — 이유').ok, true)
  assert.equal(verdict(['src/styles/a.css'], '<!--\n업데이트 소식: 해당 없음 — 이유').ok, false)
  // The pieces around a removed comment are not joined back into a new opening marker.
  assert.equal(outsideComments('<!-<!---->-x'), '<!-\n-x')
  // The untouched pull request template must not count as an opt-out.
  assert.equal(verdict(['src/styles/a.css'], readFileSync(new URL('../.github/pull_request_template.md', import.meta.url), 'utf8')).ok, false)
  console.log('check-update-notes self-test passed')
}

if (process.argv[2] === '--self-test') {
  selfTest()
} else {
  const base = process.argv[2]
  if (!base) {
    console.error('usage: node scripts/check-update-notes.mjs <base-ref> | --self-test')
    process.exit(2)
  }
  const changed = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
  const result = verdict(changed, process.env.PR_BODY)
  if (result.ok) {
    console.log(`update notes: ok (${result.why})`)
  } else {
    console.error(`::error::이 PR은 회원이 보는 화면을 바꾸는데 ${NOTES_FILE}(업데이트 소식)에 추가한 줄이 없습니다.`)
    console.error(`바뀐 파일 ${result.facing.length}개 중 일부: ${result.facing.slice(0, 5).join(', ')}`)
    console.error(`- 회원이 알아챌 변화라면 ${NOTES_FILE} 맨 위 날짜에 한 줄을 더해 주세요.`)
    console.error('- 알아챌 변화가 없다면 PR 설명에 "업데이트 소식: 해당 없음 — 이유" 한 줄을 적어 주세요.')
    process.exit(1)
  }
}
