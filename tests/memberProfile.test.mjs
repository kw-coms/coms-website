import assert from 'node:assert/strict'

import { avatarCrop, badgeLabel, changedFeatured, EMAIL_ADDRESS_MAX, isHttpsUrl, isSafeLink, LINK_URL_MAX, linkDisplay, linkInputMax, linkTypeOption, linkUrlForSave, memberProfilePath, MAX_LINKS, profileColor, profileInitials, PROFILE_COLORS, PROFILE_LINK_TYPES } from '../src/utils/memberProfile.ts'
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

// Eleven link types, up to eight links; the first version's 기타 is a website.
assert.deepEqual(PROFILE_LINK_TYPES.map((type) => type.value), ['GITHUB', 'INSTAGRAM', 'EMAIL', 'TISTORY', 'VELOG', 'BLOG', 'LINKEDIN', 'YOUTUBE', 'BOJ', 'NOTION', 'WEBSITE'])
assert.equal(MAX_LINKS, 8)
assert.equal(linkTypeOption('OTHER').value, 'WEBSITE')
assert.equal(linkTypeOption('NOPE').value, 'WEBSITE')
assert.equal(linkTypeOption('VELOG').label, 'velog')

// An email is saved as one mailto: address and is the only link that is not https.
assert.equal(linkUrlForSave('EMAIL', ' me@kw.ac.kr '), 'mailto:me@kw.ac.kr')
assert.equal(linkUrlForSave('EMAIL', 'MAILTO:me@kw.ac.kr'), 'MAILTO:me@kw.ac.kr')
assert.equal(linkUrlForSave('GITHUB', ' https://github.com/me '), 'https://github.com/me')
assert.equal(isSafeLink('EMAIL', 'mailto:me@kw.ac.kr'), true)
for (const url of ['mailto:', 'mailto:me', 'mailto:a@b.com,c@d.com', 'mailto:me@kw.ac.kr?subject=x', 'mailto:me@kw.ac.kr\nBcc:x@y.z', 'https://kw.ac.kr', 'javascript:alert(1)']) {
  assert.equal(isSafeLink('EMAIL', url), false, url)
}
assert.equal(isSafeLink('GITHUB', 'mailto:me@kw.ac.kr'), false, 'mailto only for an email link')
assert.equal(isSafeLink('WEBSITE', 'https://example.com'), true)
assert.equal(linkDisplay('mailto:me@kw.ac.kr'), 'me@kw.ac.kr')

// The same per-type limits as the server: 200 for a web address, 254 for an email address with mailto: counted once.
const address = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(58)}.kr`
assert.equal(address.length, EMAIL_ADDRESS_MAX)
assert.equal(isSafeLink('EMAIL', linkUrlForSave('EMAIL', address)), true)
assert.equal(isSafeLink('EMAIL', linkUrlForSave('EMAIL', `mailto:${address}`)), true)
assert.equal(isSafeLink('EMAIL', `mailto:d${address}`), false)
assert.equal(linkInputMax('EMAIL', address), 254)
assert.equal(linkInputMax('EMAIL', `mailto:${address}`), 261, 'a typed mailto: is not counted')
assert.equal(linkInputMax('GITHUB', 'https://github.com/me'), LINK_URL_MAX)
assert.equal(isSafeLink('WEBSITE', `https://example.com/${'x'.repeat(180)}`), true)
assert.equal(isSafeLink('WEBSITE', `https://example.com/${'x'.repeat(181)}`), false)

// A profile save leaves the featured badges out unless the form changed them (order counts).
assert.equal(changedFeatured(['ctf:1', 'study:sql'], ['ctf:1', 'study:sql']), undefined)
assert.deepEqual(changedFeatured(['study:sql', 'ctf:1'], ['ctf:1', 'study:sql']), ['study:sql', 'ctf:1'])
assert.deepEqual(changedFeatured([], ['ctf:1']), [])
assert.deepEqual(changedFeatured(['ctf:1'], []), ['ctf:1'])

// The avatar square: the largest that fits at zoom 1, smaller as it zooms, never off the photo.
assert.deepEqual(avatarCrop(800, 500, 1, 400, 250), { x: 150, y: 0, size: 500 })
assert.deepEqual(avatarCrop(800, 500, 2, 400, 250), { x: 275, y: 125, size: 250 })
assert.deepEqual(avatarCrop(800, 500, 1, 0, 0), { x: 0, y: 0, size: 500 })
assert.deepEqual(avatarCrop(800, 500, 2, 10_000, 10_000), { x: 550, y: 250, size: 250 })
assert.deepEqual(avatarCrop(400, 600, 0.5, 200, 300), { x: 0, y: 100, size: 400 }, 'zoom below 1 is treated as 1')
