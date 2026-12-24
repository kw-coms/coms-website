// A stylesheet that index.css already holds must not be imported by a screen too: the second copy arrives later than the page
// frame and wins over it, so a page looked different depending on which page was open before.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const shared = new Set([...readFileSync('src/index.css', 'utf8').matchAll(/@import "(\.[^"]+)"/g)].map(([, path]) => resolve('src', path)))
assert.ok(shared.size > 20)
const twice = globSync('src/**/*.{ts,tsx}').flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/^import '(\.[^']+\.css)'/gm)]
  .filter(([, path]) => shared.has(resolve(dirname(file), path))).map(([, path]) => `${file}: ${path}`))
assert.deepEqual(twice, [])
