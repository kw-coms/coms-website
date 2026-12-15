import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import archive from '../src/pages/study/exercises/dailyCodingArchive.json' with { type: 'json' }
import { dailyCodingNumber } from '../src/pages/study/exercises/judgeLanguages.ts'

const bank = JSON.parse(readFileSync(new URL('../runner/numbered-problems.json', import.meta.url), 'utf8'))
const normalize = value => value.trim().split(/\s+/).join(' ')
const kindOf = value => /^[+-]?(\d+\.?\d*|\.\d+)$/.test(normalize(value)) ? 'number' : /^(yes|no)$/i.test(normalize(value)) ? 'yes-no' : 'text'

// Known constant answers. 16123 is constant by its statement; 16118 is weak data (follow-up: add multi-word cases).
const CONSTANT_ANSWER = {
  16118: 'weak data: every case is a single word, so the count is always 1 (follow-up: add multi-word cases)',
  16123: 'the first element always first occurs at position 1',
}

test('no judge case expects NaN', () => {
  const bad = Object.entries(bank).filter(([, { cases }]) => cases.some(({ expected }) => /\bNaN\b/.test(expected))).map(([number]) => number)
  assert.deepEqual(bad, [])
})

test('every example output kind (number / yes-no / text) also appears among the judge case outputs', () => {
  const bad = []
  for (const { sourceId, examples } of archive) {
    const number = dailyCodingNumber(sourceId)
    const kinds = new Set(bank[number].cases.map(({ expected }) => kindOf(expected)))
    for (const { expected } of examples) if (!kinds.has(kindOf(expected))) bad.push(`${number}: example is ${kindOf(expected)}, cases are ${[...kinds]}`)
  }
  assert.deepEqual(bad, [])
})

test('no problem with four or more judge cases expects one identical answer for all of them', () => {
  const bad = Object.entries(bank)
    .filter(([number, { cases }]) => cases.length >= 4 && new Set(cases.map(({ expected }) => normalize(expected))).size === 1 && !(number in CONSTANT_ANSWER))
    .map(([number]) => number)
  assert.deepEqual(bad, [])
})
