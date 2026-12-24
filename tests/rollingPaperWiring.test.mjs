import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { navGroups } from '../src/data/homeContent.ts'
import { isFullPageLink } from '../src/utils/fullPageLink.ts'

// How the rolling paper (docs/rolling-paper.md) hangs on the site: nginx, compose, deploy, menu.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const nginx = read('nginx.frontend.conf')
const compose = read('docker-compose.yml')

const start = nginx.indexOf('location ^~ /snowdrop/ {')
assert.ok(start >= 0 && start < nginx.indexOf('location / {'))
const location = nginx.slice(start, nginx.indexOf('\n    }\n', start))
// The site's session never reaches the app: only its own cookie is passed on.
assert.match(location, /proxy_set_header Cookie \$snowdrop_cookie;/)
assert.match(location, /proxy_set_header Authorization "";/)
assert.match(nginx, /map \$cookie_snowdrop_session \$snowdrop_cookie \{\s*default "snowdrop_session=\$cookie_snowdrop_session";\s*"" "";\s*\}/)
// A variable upstream: nginx starts, and the site works, without the container.
assert.match(location, /set \$coms_snowdrop coms-snowdrop:8080;/)
assert.match(location, /proxy_pass http:\/\/\$coms_snowdrop;/)
assert.match(location, /error_page 502 504 = @snowdrop_down;/)

const service = (name) => compose.match(new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z#]|\\nvolumes:)`))[1]
const app = service('coms-snowdrop')
for (const part of [/read_only: true/, /cap_drop: \[ALL\]/, /no-new-privileges:true/, /mem_limit: 512m/, /SNOWDROP_SECURE_COOKIE: "true"/, /SNOWDROP_COOKIE_PATH: \/snowdrop$/m]) assert.match(app, part)
assert.doesNotMatch(app, /DB_PASSWORD|JWT_SECRET|^\s+ports:/m, 'none of the site\'s secrets, no published port')
// The login key: written by the app, readable by the backend, seen by nobody else.
assert.match(service('coms-backend'), /- snowdrop-sso:\/run\/snowdrop-sso:ro/)
assert.equal(compose.match(/- snowdrop-sso:/g).length, 2)
// Its letters are in no other database, so the daily backup has to pick them up.
assert.match(service('db-backup'), /- snowdrop-backup:\/snowdrop-backup:ro/)
assert.match(read('scripts/db-backup.sh'), /\/snowdrop-backup\/snowdrop\.db/)
assert.match(read('snowdrop/Dockerfile'), /ADD --checksum=sha256:[0-9a-f]{64} [^\n]*\\\n\s+https:\/\/github\.com\/kw-coms\/coms-website\/releases\/download\/snowdrop-coms-v\d+\//)
assert.doesNotMatch(read('.github/workflows/deploy.yml'), /up -d --remove-orphans[^\n]*coms-snowdrop/, 'started as a sidecar, after the site is healthy')

const item = navGroups.flatMap((group) => group.items).find((entry) => entry.path === '/snowdrop/')
assert.ok(item?.auth && isFullPageLink(item.path))

console.log('rolling paper wiring passed')
