import assert from 'node:assert/strict'

import { badgeLabel, isHttpsUrl, linkDisplay, memberProfilePath, profileColor, profileInitials, PROFILE_COLORS } from '../src/utils/memberProfile.ts'
import { documentTitleFor } from '../src/routes/pageTitles.ts'

// Initials: a Korean name shows its given name, others their first letters.
assert.equal(profileInitials('홍길동'), '길동')
assert.equal(profileInitials('남궁민수'), '민수')
assert.equal(profileInitials('이린'), '이린')
assert.equal(profileInitials('Ada Lovelace'), 'AL')
assert.equal(profileInitials('  '), '?')
assert.equal(profileInitials(null), '?')

// Only https links become <a href>; the server stores nothing else, this is the second check.
assert.equal(isHttpsUrl('https://github.com/example'), true)
for (const url of ['http://example.com', 'javascript:alert(1)', 'data:text/html,x', 'https://user:pw@example.com', 'https://github.com:0/user', 'example.com', '']) {
  assert.equal(isHttpsUrl(url), false, url)
}
assert.equal(linkDisplay('https://www.github.com/example/'), 'github.com/example')
assert.equal(linkDisplay('https://blog.example.com/'), 'blog.example.com')
assert.equal(linkDisplay('https://blog.example.com/a%E2%80%AEb%00c'), 'blog.example.com/abc', 'decoded control and direction characters are dropped')
assert.equal(linkDisplay('https://blog.example.com/a%E2%80%A8b'), 'blog.example.com/ab', 'and the line separator')
// %FF does not decode; the label falls back without letting a direction override through.
const spoof = linkDisplay('https://evil.com/%FF\u202Emoc.buhtig//')
assert.ok(spoof.startsWith('evil.com/'), spoof)
assert.doesNotMatch(spoof, /[\p{Cc}\p{Cf}\u2028\u2029]/u)
assert.equal(linkDisplay('not a url\u202E\u2028'), 'not a url')

// Eight palette tokens; an unknown token falls back to blue instead of reaching the style attribute.
assert.equal(Object.keys(PROFILE_COLORS).length, 8)
assert.equal(profileColor('teal'), PROFILE_COLORS.teal.value)
assert.equal(profileColor('red; background: url(x)'), PROFILE_COLORS.blue.value)

// A study badge names its course; the server only sends the course id.
assert.equal(badgeLabel({ id: 'study:web', kind: 'STUDY', label: '강의 완주' }), '웹 기초 완주')
assert.equal(badgeLabel({ id: 'study:gone', kind: 'STUDY', label: '강의 완주' }), '강의 완주')
assert.equal(badgeLabel({ id: 'ctf:1', kind: 'CTF', label: 'CTF 실버' }), 'CTF 실버')

assert.equal(memberProfilePath('G2020-12'), '/members/G2020-12')
assert.equal(memberProfilePath('a/b'), '/members/a%2Fb')
assert.equal(documentTitleFor('/members/2026123456'), "회원 프로필 | KW COM's")
