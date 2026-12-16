// Stand-ins for scripts/test-ctf-lab-nginx.sh, run in a node container as uid/gid 65532 (like a lab):
// - the backend's lab authz on TCP 8080 (network alias coms-backend): GET /api/ctf/labs/authz
// - one lab per instance id in LAB_IDS, listening on /run/coms-ctflab/<id>/lab.sock, 0660 in group 65532 like a lab's.
//   The socket of FOREIGN_GROUP_ID is moved to group 65533, which nginx is not in.
// Every request is logged as one line on stdout; the test reads `docker logs`.
import { chmodSync, chownSync } from 'node:fs'
import { createServer } from 'node:http'

const log = (...parts) => console.log(parts.join(' '))

// authz: an id starting 401/403/404 answers that status (an id is hex, so the digits fit); otherwise 204 for the
// session cookie `token=member` and 401 without it, like the backend's owner check.
createServer((req, res) => {
  const body = []
  req.on('data', (chunk) => body.push(chunk))
  req.on('end', () => {
    const id = req.headers['x-lab-id'] ?? ''
    const cookie = req.headers.cookie ?? ''
    log('authz', `method=${req.method}`, `url=${req.url}`, `id=${id}`, `cookie=${JSON.stringify(cookie)}`,
      `length=${req.headers['content-length'] ?? '-'}`, `body=${Buffer.concat(body).length}`)
    const coded = Number(id.slice(0, 3))
    const status = [401, 403, 404].includes(coded) ? coded : /(^|;\s*)token=member(;|$)/.test(cookie) ? 204 : 401
    res.writeHead(status).end()
  })
}).listen(8080)

for (const id of (process.env.LAB_IDS ?? '').split(' ').filter(Boolean)) {
  const socket = `/run/coms-ctflab/${id}/lab.sock`
  createServer((req, res) => {
    const body = []
    req.on('data', (chunk) => body.push(chunk))
    req.on('end', () => {
      log('lab', id, req.method, req.url)
      // A raw 1xx status line, then a whole second response with the headers nginx hides (ctflab.js says why).
      const interim = req.url.match(/^\/raw1xx\/(1\d\d)$/)
      if (interim) {
        req.socket.end(`HTTP/1.1 ${interim[1]} Interim\r\n\r\nHTTP/1.1 200 OK\r\nContent-Type: text/html\r\n` +
          'Set-Cookie: token=planted; Path=/\r\nStrict-Transport-Security: max-age=0\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok')
        return
      }
      // The lab tries everything ctf-lab-headers.conf takes away from it.
      const headers = {
        'Content-Type': 'text/plain',
        'Set-Cookie': 'labset=1; Path=/',
        'Content-Security-Policy': 'default-src *',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Credentials': 'true',
        'Clear-Site-Data': '"cookies"',
        Link: '</x>; rel=preload',
        Refresh: '0; url=/',
        'Cache-Control': 'public, max-age=3600',
        'Referrer-Policy': 'unsafe-url',
        'Strict-Transport-Security': 'max-age=0',
        NEL: '{"report_to":"x","max_age":1}',
        'Accept-CH': 'Sec-CH-UA-Full-Version-List',
        'Critical-CH': 'Sec-CH-UA-Full-Version-List',
        'Set-Login': 'logged-in',
        'Service-Worker-Allowed': '/',
        'Content-Security-Policy-Report-Only': "default-src 'none'; report-uri https://example.invalid/r",
        'Reporting-Endpoints': 'e="https://example.invalid/r"',
        'X-Lab-Kept': 'yes',
      }
      if (req.url === '/accel') headers['X-Accel-Redirect'] = '/index.html'
      // Answers with a raw 101. If nginx then opens a tunnel, whatever the client sends next reaches this server as a
      // broken request, and the clientError handler below sends it back (both ways, so a tunnel).
      if (req.url === '/upgrade') {
        req.socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\nTUNNEL-OPEN\n')
        return
      }
      // The echo: request line, then every header as received, then the body size.
      const lines = [`${req.method} ${req.url}`, ...Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`), `body-bytes: ${Buffer.concat(body).length}`]
      res.writeHead(200, headers).end(`${lines.join('\n')}\n`)
    })
  }).on('clientError', (err, sock) => {
    log('lab', id, 'raw', JSON.stringify(String(err.rawPacket ?? '')))
    if (sock.writable) sock.end(`echo:${err.rawPacket ?? ''}`)
  }).listen(socket, () => {
    chmodSync(socket, 0o660)
    if (id === process.env.FOREIGN_GROUP_ID) chownSync(socket, -1, 65533)
    log('listening', id)
  })
}
