import assert from 'node:assert/strict'
import { LIST_STEP, listParams, listView } from '../src/utils/listAddress.ts'

// A list says what it shows in the address, and reads it back.
const categories = ['ALL', 'NEWS']
const sorts = ['default', 'title']
const view = { category: 'NEWS', query: '총회', sort: 'title', shown: LIST_STEP * 3 }
assert.deepEqual(listView(listParams(view), categories, sorts), view)
assert.equal(String(listParams({ category: 'ALL', query: '', sort: 'default', shown: LIST_STEP })), '')
assert.deepEqual(listView(new URLSearchParams('category=x&sort=y&shown=-5'), categories, sorts),
  { category: 'ALL', query: '', sort: 'default', shown: LIST_STEP })
