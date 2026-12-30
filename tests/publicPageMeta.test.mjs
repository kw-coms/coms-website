import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { HOME_HTML_FILE, PUBLIC_PAGE_META, SITE_URL, renderHomePageHtml, renderPublicPageHtml } from '../src/routes/publicPageMeta.ts'
import { studyOutline } from '../src/pages/study/studyOutline.ts'
import { STUDIES } from '../src/pages/study/studies.ts'
import { documentTitleFor } from '../src/routes/pageTitles.ts'

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sitemap = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8')

// ─── Every public page in the sitemap has its own preview, and nothing else does ───
const sitemapPaths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)]
  .map((match) => match[1].replace(SITE_URL, ''))
  .filter((path) => path !== '/')
assert.deepEqual(
  [...PUBLIC_PAGE_META.map((page) => page.path)].sort(),
  [...sitemapPaths].sort(),
  'publicPageMeta.ts and public/sitemap.xml list the same public pages',
)
assert.ok(PUBLIC_PAGE_META.some((page) => page.path === '/notices' && page.title === documentTitleFor('/notices')))

for (const page of PUBLIC_PAGE_META) {
  // The prerendered title is exactly what the app sets once it runs, so the tab never flickers.
  assert.equal(page.title, documentTitleFor(page.path), `${page.path}: title matches documentTitleFor()`)
  assert.ok(page.description.length >= 20 && page.description.length <= 160, `${page.path}: description length`)

  const html = renderPublicPageHtml(indexHtml, page)
  const url = `${SITE_URL}${page.path}`
  assert.ok(html.includes(`<title>${page.title}</title>`), `${page.path}: <title>`)
  assert.ok(html.includes(`<meta property="og:url" content="${url}" />`), `${page.path}: og:url`)
  assert.ok(html.includes(`<link rel="canonical" href="${url}" />`), `${page.path}: canonical`)
  assert.ok(html.includes(`<meta property="og:title" content="${page.title}" />`), `${page.path}: og:title`)
  assert.equal((html.match(/<meta name="description"/g) || []).length, 1, `${page.path}: one description`)
  assert.ok(!html.includes('https://coms.kw.ac.kr/" />'), `${page.path}: no home URL left behind`)
  // Same app: the module entry and the shared og:image are untouched.
  assert.ok(html.includes('<script type="module" src="/src/main.tsx"></script>'), `${page.path}: app entry kept`)
  assert.ok(html.includes(page.path === '/notices' ? 'og-notices.jpg' : 'og-image.jpg'), `${page.path}: correct og:image`)
}

// ─── Every page carries text for crawlers that do not run the app ───
const rootOf = (html) => html.match(/<div id="root">([\s\S]*)<\/div>\s*<script type="module"/)?.[1] ?? ''
for (const page of PUBLIC_PAGE_META) {
  const root = rootOf(renderPublicPageHtml(indexHtml, page))
  assert.equal((root.match(/<h1>/g) || []).length, 1, `${page.path}: one h1`)
  assert.ok(root.includes('href="/recruit"') || page.path === '/recruit', `${page.path}: links on`)
}
const byPath = (path) => rootOf(renderPublicPageHtml(indexHtml, PUBLIC_PAGE_META.find((page) => page.path === path)))
for (const study of STUDIES) assert.ok(byPath('/study').includes(`href="/study/${study.id}"`), `/study links ${study.id}`)
assert.ok(byPath('/study/c').includes(studyOutline.c[1].title), 'a study page lists its chapters')

// ─── The home page has its own file; index.html, the fallback of every other route, stays empty ───
assert.ok(indexHtml.includes('<div id="root"></div>'))
const home = renderHomePageHtml(indexHtml)
assert.match(rootOf(home), /광운대학교/)
assert.ok(home.includes(`<link rel="canonical" href="${SITE_URL}/" />`))
const data = JSON.parse(home.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1])
assert.equal(data['@graph'].find((item) => item['@type'] === 'Organization').url, `${SITE_URL}/`)
const nginx = readFileSync(new URL('../nginx.frontend.conf', import.meta.url), 'utf8')
assert.ok(nginx.includes(`try_files /${HOME_HTML_FILE} /index.html;`), 'nginx serves the home file for /')

// ─── Values are escaped, and a broken index.html fails the build instead of shipping ───
const tricky = renderPublicPageHtml(indexHtml, {
  path: '/x',
  title: 'A & B <script>',
  description: 'say "hi" & <b>bye</b> — 이 설명은 충분히 깁니다',
})
assert.ok(tricky.includes('<title>A &amp; B &lt;script&gt;</title>'))
assert.ok(tricky.includes('content="say &quot;hi&quot; &amp; &lt;b&gt;bye&lt;/b&gt; — 이 설명은 충분히 깁니다"'))
assert.throws(() => renderPublicPageHtml('<html><head></head></html>', PUBLIC_PAGE_META[0]), /title/)

console.log('publicPageMeta tests passed')
