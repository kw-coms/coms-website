import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MarkdownText } from '../src/features/teamProjects/markdown.tsx'
import { applyMarkdownFormat } from '../src/features/teamProjects/teamProjects.ts'

const md = (text) => renderToStaticMarkup(h(MarkdownText, { text })).replace(/^<div class="md-body ">|<\/div>$/g, '')

// Plain text written before markdown keeps its line breaks.
assert.equal(md('첫 줄\n둘째 줄'), '<p>첫 줄<br/>둘째 줄</p>')
assert.equal(md('- 회로도 초안 설계\n- 임시 펌웨어 작성'), '<ul><li>회로도 초안 설계</li><li>임시 펌웨어 작성</li></ul>')
assert.equal(md('3. 셋\n4. 넷'), '<ol start="3"><li>셋</li><li>넷</li></ol>')
assert.equal(md('# 제목\n## 소제목'), '<h4>제목</h4><h5>소제목</h5>')
assert.equal(md('#include <stdio.h>'), '<p>#include &lt;stdio.h&gt;</p>', 'a # without a space is text')
assert.equal(md('**굵게** *기울임* ~~취소~~ `a < b`'), '<p><strong>굵게</strong> <em>기울임</em> <del>취소</del> <code>a &lt; b</code></p>')
assert.equal(md('```\n<b>x</b>\n```'), '<pre><code>&lt;b&gt;x&lt;/b&gt;</code></pre>')
assert.equal(md('> 인용\n> 둘째'), '<blockquote><p>인용<br/>둘째</p></blockquote>')
assert.equal(md('---'), '<hr/>')
assert.match(md('- [x] 끝\n- [ ] 남음'), /<li class="md-task"><label><input type="checkbox" disabled="" checked=""\/> 끝<\/label><\/li><li class="md-task"><label><input type="checkbox" disabled=""\/> 남음/)
assert.equal(md('2 * 3 * 4'), '<p>2 * 3 * 4</p>', 'spaced asterisks are not italics')

// Links: http(s) and mailto only; nothing a member types becomes markup.
assert.equal(md('[저장소](https://github.com/coms/x)'), '<p><a href="https://github.com/coms/x" target="_blank" rel="noreferrer noopener">저장소</a></p>')
assert.equal(md('[x](javascript:alert(1))'), '<p>[x](javascript:alert(1))</p>')
assert.equal(md('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>')
assert.equal(md('보세요: https://coms.kw.ac.kr.'), '<p>보세요: <a href="https://coms.kw.ac.kr" target="_blank" rel="noreferrer noopener">https://coms.kw.ac.kr</a>.</p>')

// Every line is consumed (no endless loop on odd input).
assert.ok(md('```\nunclosed').includes('unclosed'))
assert.ok(md('* * *\n#### four').includes('four'))

// Toolbar formats.
assert.deepEqual(applyMarkdownFormat('make bold', 5, 9, 'bold'), { value: 'make **bold**', start: 7, end: 11 })
assert.deepEqual(applyMarkdownFormat('', 0, 0, 'code'), { value: '`코드`', start: 1, end: 3 })
assert.deepEqual(applyMarkdownFormat('repo', 0, 4, 'link'), { value: '[repo](https://)', start: 7, end: 15 })
assert.deepEqual(applyMarkdownFormat('a\nb\nc', 2, 5, 'list'), { value: 'a\n- b\n- c', start: 4, end: 9 })
assert.deepEqual(applyMarkdownFormat('todo', 4, 4, 'task'), { value: '- [ ] todo', start: 10, end: 10 })

console.log('team project markdown tests passed')
