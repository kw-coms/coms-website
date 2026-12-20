// The board's search, kept apart from the page so tests can run it with a fake flag (tests/ctfWebLabSqliDoubleDecode.test.mjs).
// `search` is the lab's weak version: the quote filter looks at the term as received, then the term is percent-decoded once
// more and joined into the SQL text. `safeSearch` is the defense: the term is used as received, as a bound parameter.
import { DatabaseSync, constants } from 'node:sqlite'

export const MAX_TERM = 60
export const MAX_ROWS = 20

const POSTS = [
  ['세미나 일정 안내', '12월 세미나는 금요일 저녁 7시에 동아리방에서 합니다.'],
  ['스터디 모집', '알고리즘 스터디 3기를 모집합니다. 주 1회 모입니다.'],
  ['해커톤 후기', '밤새 만든 서비스를 발표했습니다. 사진은 앨범에 있습니다.'],
  ['동아리방 청소 당번', '이번 주 당번은 지우, 하은입니다.'],
  ['세미나 발표자 모집', '1월 세미나에서 발표할 분을 찾습니다.'],
  ['CTF 연습 안내', '웹 문제부터 풀어 보세요. 100% 연습용입니다.'],
  ['장비 대여 규칙', '노트북 거치대와 케이블은 하루 단위로 빌립니다.'],
]

// Containment, not part of the lesson: a query may only read. Recursion, pragmas, attach and the functions that build huge
// values are refused, so an injected statement cannot hang or fill this small container (as in web-login-query).
const REFUSED_FUNCTIONS = new Set(['randomblob', 'zeroblob', 'load_extension', 'readfile', 'writefile', 'printf', 'format'])

/** The search over a fresh in-memory board whose one unpublished post holds `secretNote`. */
export function openBoard(secretNote) {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA hard_heap_limit = 24000000')
  db.exec('CREATE TABLE posts (id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, published INTEGER NOT NULL)')
  const insert = db.prepare('INSERT INTO posts (title, body, published) VALUES (?, ?, ?)')
  for (const [title, body] of POSTS) insert.run(title, body, 1)
  insert.run('운영진 메모 (비공개)', `점검 확인 코드: ${secretNote}`, 0)
  const safe = db.prepare("SELECT title, body FROM posts WHERE published = 1 AND title LIKE '%' || ? || '%' ORDER BY id LIMIT 20")
  db.setAuthorizer((action, _first, name) => { // for a function call the third argument is its name
    if (action === constants.SQLITE_SELECT || action === constants.SQLITE_READ) return constants.SQLITE_OK
    if (action === constants.SQLITE_FUNCTION && !REFUSED_FUNCTIONS.has(String(name).toLowerCase())) return constants.SQLITE_OK
    return constants.SQLITE_DENY
  })
  const rows = (statement, ...values) => {
    const out = []
    for (const row of statement.iterate(...values)) { out.push({ title: String(row.title ?? ''), body: String(row.body ?? '') }); if (out.length >= MAX_ROWS) break }
    return out
  }

  return {
    /** `received` is the query value as the HTTP layer hands it over (percent-decoded once). Returns { term, rows } or { error }. */
    search(received) {
      if (received.length > MAX_TERM) return { error: `검색어는 ${MAX_TERM}자까지입니다.` }
      if (/['"]/.test(received)) return { error: '검색어에 따옴표는 쓸 수 없습니다.' }
      // The lab's weakness: for old links that were encoded twice, the term is decoded once more AFTER the filter above,
      // and the result is joined into the statement.
      let term
      try { term = decodeURIComponent(received) } catch { return { error: '검색어를 읽지 못했습니다(잘못된 % 표기).' } }
      try {
        return { term, rows: rows(db.prepare(`SELECT title, body FROM posts WHERE published = 1 AND title LIKE '%${term}%' ORDER BY id LIMIT 20`)) }
      } catch {
        return { term, error: '검색하지 못했습니다.' }
      }
    },
    /** The defended search: decoded exactly once (by the HTTP layer) and passed as a bound parameter. */
    safeSearch(received) {
      if (received.length > MAX_TERM) return { error: `검색어는 ${MAX_TERM}자까지입니다.` }
      return { term: received, rows: rows(safe, received) }
    },
  }
}
