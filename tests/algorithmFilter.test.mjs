import { test } from 'node:test'
import assert from 'node:assert/strict'
import { algorithmSteps, filterAlgorithms, parseAlgorithmFilters } from '../src/pages/study/exercises/algorithmFilter.ts'

const entry = (number, title) => ({ number, problem: { title, topics: [], langs: ['python'], level: 1 } })
const entries = [entry(1, 'a'), entry(2, 'b'), entry(3, 'c')]
const stats = { 1: { solved: 5, accepted: 5, wrong: 0 }, 3: { solved: 2, accepted: 2, wrong: 0 } }
const parse = (query, signedIn = true) => parseAlgorithmFilters(new URLSearchParams(query), signedIn, true)
const none = () => false

test('nobody filter and fewest sort read the club solver counts', () => {
  assert.deepEqual(filterAlgorithms(entries, parse('nobody=1'), new Set(), none, stats).map((e) => e.number), [2])
  assert.deepEqual(filterAlgorithms(entries, parse('sort=fewest'), new Set(), none, stats).map((e) => e.number), [2, 3, 1])
  assert.equal(parse('nobody=1', false).unsolvedByAll, false)
  assert.equal(parse('sort=fewest', false).sort, 'number')
})

test('previous and next follow the list order the member came from', () => {
  const steps = algorithmSteps(entries, 3, '?sort=fewest', new Set(), none, stats, true)
  assert.equal(steps.prev?.number, 2)
  assert.equal(steps.next?.number, 1)
  assert.equal(steps.linkSearch, '?sort=fewest')
})

test('a solved problem leaving a status filter keeps the neighbours and drops only that filter', () => {
  const steps = algorithmSteps(entries, 2, '?status=unsolved&sort=title', new Set([2]), none, stats, true)
  assert.deepEqual([steps.prev?.number, steps.next?.number], [1, 3])
  assert.equal(steps.linkSearch, '?sort=title')
})
