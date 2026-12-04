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

assert.equal(md('[X](JavaScript:alert(1))'), '<p>[X](JavaScript:alert(1))</p>', 'scheme check ignores case only to allow')
assert.equal(md('[x](data:text/html,hi)'), '<p>[x](data:text/html,hi)</p>')
assert.equal(md('[x](https://a.com"onclick="alert(1))'), '<p><a href="https://a.com&quot;onclick=&quot;alert(1" target="_blank" rel="noreferrer noopener">x</a>)</p>', 'a quote in the href stays inside the attribute')
assert.equal(md('[HTTPS 주소](HTTPS://A.COM)'), '<p><a href="HTTPS://A.COM" target="_blank" rel="noreferrer noopener">HTTPS 주소</a></p>')
assert.equal(md('[메일](mailto:kwcoms69@gmail.com)'), '<p><a href="mailto:kwcoms69@gmail.com" target="_blank" rel="noreferrer noopener">메일</a></p>')
assert.equal(md('[https://a.com](https://b.com)'), '<p><a href="https://b.com" target="_blank" rel="noreferrer noopener">https://a.com</a></p>', 'no anchor inside an anchor')
assert.equal(md('2025. 12. 4. 발표'), '<p>2025. 12. 4. 발표</p>', 'a dated line is not a list')
assert.equal(md('- [ ] '), '<ul><li>[ ] </li></ul>', 'an empty box is not an unnamed checkbox')

// Every line is consumed (no endless loop on odd input).
assert.ok(md('```\nunclosed').includes('unclosed'))
assert.ok(md('* * *\n#### four').includes('four'))
// Quotes nest at most 5 deep; deeper '>' is text, and a body of 20000 '>' renders without blowing the stack.
assert.equal(md('>>>>>>> deep'), '<blockquote><blockquote><blockquote><blockquote><blockquote><p>&gt;&gt; deep</p></blockquote></blockquote></blockquote></blockquote></blockquote>')
assert.ok(md('>'.repeat(20000)).includes('&gt;'))
assert.ok(md('>\n'.repeat(10000)).startsWith('<blockquote>'))

// Toolbar formats.
assert.deepEqual(applyMarkdownFormat('make bold', 5, 9, 'bold'), { value: 'make **bold**', start: 7, end: 11 })
assert.deepEqual(applyMarkdownFormat('', 0, 0, 'code'), { value: '`코드`', start: 1, end: 3 })
assert.deepEqual(applyMarkdownFormat('repo', 0, 4, 'link'), { value: '[repo](https://)', start: 7, end: 15 })
assert.deepEqual(applyMarkdownFormat('a\nb\nc', 2, 5, 'list'), { value: 'a\n- b\n- c', start: 4, end: 9 })
assert.deepEqual(applyMarkdownFormat('\nabc', 0, 0, 'list'), { value: '- \nabc', start: 2, end: 2 }, 'caret at 0 prefixes the first line')
assert.deepEqual(applyMarkdownFormat('todo', 4, 4, 'task'), { value: '- [ ] todo', start: 10, end: 10 })

console.log('team project markdown tests passed')
