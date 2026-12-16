// What every web lab shares: the unix socket, the flag file, a request-size cap and the page shell.
// The labs run under labd's flags (docs/ctf-live-labs.md): no network, read-only root, 96 MB, uid 65532. Each lab keeps
// its state in memory, caps every store it grows, and answers a request it does not understand with a plain error.
import { chmodSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'

const SOCKET = '/run/lab/lab.sock'

/** The instance flag, read once from the file labd binds in. It never comes from the environment or the image. */
export const FLAG = readFileSync('/run/flag', 'utf8').trim()

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
/** HTML-escapes text for element content and quoted attributes. */
export const esc = (text) => String(text).replace(/[&<>"']/g, (char) => ENTITIES[char])

const STYLE = `body{font:16px/1.6 system-ui,sans-serif;max-width:46rem;margin:1.5rem auto;padding:0 1rem;color:#1b1f24;background:#fff}
h1{font-size:1.4rem}h2{font-size:1.1rem;margin-top:1.8rem}
.note{background:#eef4ff;border-left:4px solid #3b6fd8;padding:.6rem .9rem;margin:1rem 0}
.win{background:#eaf7ee;border-left:4px solid #2c8a4b;padding:.6rem .9rem;margin:1rem 0}
input,button,select{font:inherit;padding:.45rem .6rem;min-height:44px}input[type=text],input[type=password]{width:min(100%,22rem)}
pre,code{background:#f3f4f6;padding:.1rem .3rem;border-radius:3px;overflow-wrap:anywhere}pre{padding:.6rem;white-space:pre-wrap}
small{color:#555}a{color:#1d4fb8}`

/** The page shell. `learn` is shown on every page; the defense text is added by a lab only after its flag is handed out. */
export function page(title, learn, body) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<title>${esc(title)}</title><style>${STYLE}</style></head><body><h1>${esc(title)}</h1>`
    + `<div class="note"><strong>이 랩에서 배우는 것</strong><br>${learn}</div>${body}</body></html>`
}

export function send(res, status, body, type = 'text/html; charset=utf-8') {
  const bytes = Buffer.from(body)
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': bytes.length })
  res.end(bytes)
}

/** The relative link to the lab's front page from the page at `url` (a nested route needs "../"). */
export const home = (url) => '../'.repeat(Math.max(0, url.pathname.split('/').length - 2)) || './'

/** `home` for a request, './' when its URL cannot be read. */
const backFrom = (req) => { try { return home(new URL(req.url, 'http://lab')) } catch { return './' } }

export const notFound = (res) => send(res, 404, page('찾을 수 없음', '없는 주소입니다.', '<p><a href="./">처음으로</a></p>'))

/** A urlencoded form body of at most `max` bytes, or null (and the answer is already sent) when it is larger or malformed. */
export function readForm(req, res, max = 2048) {
  return new Promise((resolve) => {
    const chunks = []
    let size = 0
    let over = false
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > max) {
        if (!over) { over = true; send(res, 413, page('너무 큼', '요청이 너무 큽니다.', `<p><a href="${backFrom(req)}">처음으로</a></p>`)); req.resume() }
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(over ? null : new URLSearchParams(Buffer.concat(chunks).toString('utf8'))))
    req.on('error', () => resolve(null))
    req.on('close', () => resolve(null)) // a close before 'end' (the client went away); resolve is a no-op after 'end'
  })
}

/** Serves `handler(req, res, url)` on the lab socket (group-accessible, 0660). A throw becomes a plain 500; the process stays up. */
export function serve(handler) {
  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 10_000, headersTimeout: 5_000, keepAliveTimeout: 2_000 }, async (req, res) => {
    try {
      await handler(req, res, new URL(req.url, 'http://lab'))
    } catch {
      if (res.headersSent) res.destroy()
      else send(res, 500, page('오류', '요청을 처리하지 못했습니다.', `<p><a href="${backFrom(req)}">처음으로</a></p>`))
    }
  })
  server.maxConnections = 64
  server.maxRequestsPerSocket = 100
  server.on('clientError', (error, socket) => socket.destroy())
  process.umask(0o007)
  // A failure to start is fatal and visible; after that nothing a request does may stop the lab.
  const failed = (error) => { console.error(`lab: cannot listen: ${error.message}`); process.exit(1) }
  server.once('error', failed)
  server.listen(SOCKET, () => {
    chmodSync(SOCKET, 0o660) // first: a failure here is still a startup failure
    server.off('error', failed)
    server.on('error', () => {})
    process.on('uncaughtException', () => {})
  })
}
