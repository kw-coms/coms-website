import assert from 'node:assert/strict'
import { test } from 'node:test'
import { primaryCertificationTracks } from '../src/pages/study/practice/certificationTracks.ts'
import { matchesPracticalAnswer } from '../src/pages/study/practice/certificationAnswers.ts'
import { certificationTracks } from '../src/pages/study/practice/certificationCatalog.ts'

test('primary qualification programs have original lessons, written questions and worked tasks', () => {
  assert.deepEqual(Object.keys(primaryCertificationTracks).sort(), ['computer-1', 'computer-2', 'engineer', 'security-engineer', 'sqld'])
  const ids = new Set()
  for (const track of Object.values(primaryCertificationTracks)) {
    assert.ok(track.officialUrl.startsWith('https://'))
    assert.ok(track.sections.length >= 4, track.id)
    assert.ok(track.questions.length >= 18, track.id)
    assert.ok(track.practicals.length >= 3, track.id)
    assert.equal(track.questions.every((question) => question.answer >= 0 && question.answer < question.choices.length), true, track.id)
    assert.equal(new Set(track.sections.map(({ id }) => id)).size, track.sections.length)
    for (const item of [...track.questions, ...track.practicals]) {
      assert.equal(ids.has(item.id), false, item.id)
      ids.add(item.id)
    }
    for (const section of track.sections) {
      assert.ok(section.concept.length >= 50, `${track.id}/${section.id} principle`)
      assert.ok(section.workedExample.length >= 40, `${track.id}/${section.id} worked example`)
      assert.ok(section.commonMistake.length >= 35, `${track.id}/${section.id} common error`)
    }
  }
  assert.ok(primaryCertificationTracks.sqld.questions.some(({ id }) => id === 'sqld-key'))
  assert.ok(primaryCertificationTracks.engineer.questions.some(({ id }) => id === 'engineer-test'))
})

test('written and hands-on answers match the worked source data', () => {
  const computer2 = primaryCertificationTracks['computer-2']
  assert.equal(computer2.practicals.find(({ id }) => id === 'com2-count-high').answer, '3')
  assert.equal(computer2.practicals.find(({ id }) => id === 'com2-sum-practice').answer, String([4, 7, 3, 6].reduce((sum, value) => sum + value)))
  const computer1 = primaryCertificationTracks['computer-1']
  assert.equal(computer1.practicals.find(({ id }) => id === 'com1-conditional').answer, String([4, 6].reduce((sum, value) => sum + value)))
  assert.equal(primaryCertificationTracks['security-engineer'].practicals.find(({ id }) => id === 'se-time').answer, String(4))
  const formula = computer2.practicals.find(({ id }) => id === 'com2-formula-practice')
  assert.equal(matchesPracticalAnswer(formula, ' =if( B2 >= 80, "통과", "재학습" ) '), true)
  assert.equal(matchesPracticalAnswer(formula, '=IF(B2>=70,"통과","재학습")'), false)
  assert.equal(matchesPracticalAnswer(formula, '=IF(B2>=80,"통 과","재학습")'), false)
  const round = computer2.practicals.find(({ id }) => id === 'com2-round-practice')
  for (const variant of ['=ROUND(SUM(B2:B6)/5,1)', ' =round( sum(B2:B6) / 5 , 1 ) ']) assert.equal(matchesPracticalAnswer(round, variant), true, variant)
  const sumif = computer1.practicals.find(({ id }) => id === 'com1-formula')
  assert.equal(matchesPracticalAnswer(sumif, '=SUMIF(B2:B5,"웹",C2:C5)'), true)
  const linuxPath = certificationTracks['linux-2'].practicals.find(({ id }) => id === 'linux2-p1')
  assert.equal(matchesPracticalAnswer(linuxPath, linuxPath.answer.toUpperCase()), false)
  assert.equal(matchesPracticalAnswer(linuxPath, linuxPath.answer.replace('guide', 'gui de')), false)
  const sqlQuery = primaryCertificationTracks.sqld.practicals.find(({ id }) => id === 'sqld-query')
  assert.equal(matchesPracticalAnswer(sqlQuery, ' select name from meeting where id=3; '), true)
  assert.equal(Object.keys(certificationTracks).length, 10)
  for (const track of Object.values(certificationTracks)) for (const practical of track.practicals) {
    assert.equal(matchesPracticalAnswer(practical, practical.answer), true, practical.id)
    for (const accepted of practical.accepted ?? []) assert.equal(matchesPracticalAnswer(practical, accepted), true, practical.id)
  }
})

test('every certification track is deep enough to study from', () => {
  const ids = new Set()
  for (const track of Object.values(certificationTracks)) {
    assert.ok(track.questions.length >= 25, `${track.id} questions`)
    assert.ok(track.practicals.length >= 6, `${track.id} practicals`)
    for (const question of track.questions) {
      assert.ok(Number.isInteger(question.answer) && question.answer >= 0 && question.answer < question.choices.length, question.id)
      assert.equal(new Set(question.choices).size, question.choices.length, question.id)
    }
    for (const item of [...track.questions, ...track.practicals]) {
      assert.equal(ids.has(item.id), false, `duplicate id ${item.id}`)
      ids.add(item.id)
    }
    for (const section of track.sections) {
      assert.ok((section.keyPoints?.length ?? 0) >= 4, `${track.id}/${section.id} keyPoints`)
      if (section.table) {
        assert.ok(section.table.caption && section.table.head.length >= 2 && section.table.rows.length >= 2, `${track.id}/${section.id} table`)
        for (const row of section.table.rows) assert.equal(row.length, section.table.head.length, `${track.id}/${section.id} table row`)
      }
    }
  }
})

test('short answers ignore case and spacing only where case carries no meaning', () => {
  const find = (id) => Object.values(certificationTracks).flatMap((track) => track.practicals).find((practical) => practical.id === id)
  const prepared = find('se-sqli-fix')
  assert.equal(matchesPracticalAnswer(prepared, 'preparedstatement'), true)
  assert.equal(matchesPracticalAnswer(prepared, '  PREPAREDSTATEMENT '), true)
  assert.equal(matchesPracticalAnswer(prepared, 'Statement'), false)
  const ipv6 = find('network2-p17')
  assert.equal(matchesPracticalAnswer(ipv6, '2001:DB8::1'), true)
  assert.equal(matchesPracticalAnswer(ipv6, '2001:db8:0:0:0:0:0:1'), false, 'a different notation is not the shortest form')
  assert.equal(matchesPracticalAnswer(find('network2-p22'), 'No   Shutdown'), true)
  // The prompt asks for the iptables target in capitals, and iptables itself rejects "-j drop".
  assert.equal(matchesPracticalAnswer(find('se-iptables-practice'), 'DROP'), true)
  assert.equal(matchesPracticalAnswer(find('se-iptables-practice'), 'drop'), false)
  assert.equal(matchesPracticalAnswer(find('sec-ind-p11'), 'drop'), true, 'accepted spelling')
  // tar: the f flag takes the next word as the archive name, so -xvfz is not -xvzf.
  const tar = find('linux2-p23')
  assert.equal(matchesPracticalAnswer(tar, 'tar -xvzf backup.tar.gz'), true)
  assert.equal(matchesPracticalAnswer(tar, 'tar  -xvzf   backup.tar.gz'), true)
  assert.equal(matchesPracticalAnswer(tar, 'tar -xvfz backup.tar.gz'), false)
  assert.equal(matchesPracticalAnswer(tar, 'TAR -XVZF backup.tar.gz'), false, 'command flags are case-sensitive')
  // Program output and decoded text keep their case.
  assert.equal(matchesPracticalAnswer(find('se-base64-practice'), 'secure2026'), false)
  assert.equal(matchesPracticalAnswer(find('engineer-java-poly-practice'), 'child p'), false)
})

// Stage 2 (2026-12): every topic of the three widest written exams has at least four questions to practise on,
// and the four-choice questions written for it are well formed and do not lean on one answer position.
test('engineer, SQLD and security engineer have four or more written questions on every topic', () => {
  for (const id of ['engineer', 'sqld', 'security-engineer']) {
    const track = primaryCertificationTracks[id]
    const counts = new Map(track.sections.map((section) => [section.title, 0]))
    for (const question of track.questions) {
      assert.ok(counts.has(question.chapter), `${question.id} names no topic of ${id}`)
      counts.set(question.chapter, counts.get(question.chapter) + 1)
    }
    const thin = [...counts].filter(([, count]) => count < 4).map(([title, count]) => `${title}: ${count}`)
    assert.deepEqual(thin, [], `${id} topics with fewer than four questions`)
    const four = track.questions.filter((question) => question.choices.length === 4)
    assert.ok(four.length > 0, `${id} has no four-choice questions`)
    const positions = [0, 1, 2, 3].map((position) => four.filter((question) => question.answer === position).length)
    assert.ok(Math.min(...positions) >= four.length / 6, `${id} answer positions ${positions.join('/')}`)
    // The answer must not give itself away as the one long, careful choice: by chance it is the longest about a quarter of the time.
    const longest = four.filter((question) => {
      const lengths = question.choices.map((choice) => [...choice].length)
      return lengths.filter((length) => length === lengths[question.answer]).length === 1 && lengths[question.answer] === Math.max(...lengths)
    })
    assert.ok(longest.length <= four.length * 0.4, `${id}: the answer is the longest choice in ${longest.length} of ${four.length}`)
  }
  // 컴퓨터활용능력 notes say its course stays three-choice for study; keep it that way.
  for (const id of ['computer-1', 'computer-2']) {
    const wide = primaryCertificationTracks[id].questions.filter((question) => question.choices.length !== 3).map((question) => question.id)
    assert.deepEqual(wide, [], `${id} questions that are not three-choice`)
  }
})
