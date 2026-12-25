import assert from 'node:assert/strict'
import { josa } from '../src/utils/josa.ts'

for (const [word, expected] of [['합 구하기', '를'], ['두 수의 합', '을'], ['12', '를'], ['13', '을'], ['0', '을'], ["'제목'", '을'], ['Hello', '을(를)'], ['', '을(를)']])
  assert.equal(josa(word, '을', '를'), expected, `${word}`)
for (const [word, expected] of [['참석', '으로'], ['서울', '로'], ['미정', '으로'], ['회비', '로'], ['1', '로'], ['SQL', '(으)로']])
  assert.equal(josa(word, '으로', '로'), expected, `${word}`)
