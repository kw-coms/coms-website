// njs for the CTF live-lab location (nginx.frontend.conf `location ^~ /ctf-lab/`, docs/ctf-live-labs.md section 3).
// Loaded by Dockerfile.frontend (load_module in nginx.conf, this file as /etc/nginx/ctflab.js).
//
// nginx does not treat a 1xx status line from an upstream as an interim response: it sends that 1xx to the client as if
// it were final, then copies the rest of the lab's bytes unchanged. The client (a browser, curl) takes the 1xx as interim
// and reads those bytes as the real response, so a lab could send a status line and headers of its own past
// proxy_hide_header and add_header: a Set-Cookie on the site origin, Strict-Transport-Security: max-age=0, no sandbox CSP.
// A lab that sends Early Hints (103) in good faith trips the same path. So any 1xx from a lab becomes a 502; the bytes
// after it are then only the body of that 502, which carries the sandbox CSP like every other answer of the location.
function noInterim(r) {
  if (r.status < 200) r.status = 502
}

// The proxy tunnels after a lab's 101 whenever the request had an Upgrade header, whatever its value (nginx keeps the
// header itself, r->headers_in.upgrade). `if ($http_upgrade)` in nginx's config is false for an empty value and for
// `0`, so the lab location asks this instead: "1" if any header is named Upgrade, in any case, else "".
function hasUpgrade(r) {
  return r.rawHeadersIn.some((h) => h[0].toLowerCase() === 'upgrade') ? '1' : ''
}

export default { noInterim, hasUpgrade }
