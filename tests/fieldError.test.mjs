import assert from 'node:assert/strict'
import { fieldErrorProps } from '../src/utils/fieldError.ts'

assert.deepEqual(fieldErrorProps(false, 'e'), { 'aria-invalid': undefined, 'aria-describedby': undefined })
assert.deepEqual(fieldErrorProps(true, 'e'), { 'aria-invalid': true, 'aria-describedby': 'e' })
// A hint stays described, and the error comes first so it is read first.
assert.equal(fieldErrorProps(true, 'e', 'h')['aria-describedby'], 'e h')
assert.equal(fieldErrorProps(false, 'e', 'h')['aria-describedby'], 'h')
console.log('fieldError ok')
