import { createServer, request } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'

const token = () => randomBytes(32).toString('hex')
const matches = (value, expected) => {
  const actual = Buffer.from(value || '')
  return actual.length === expected.length && timingSafeEqual(actual, Buffer.from(expected))
}

const login = `<!doctype html><html lang="zh-CN">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>私人行程</title>
<style>body{font:16px/1.7 system-ui;color:#203455;background:#f4f7fb;margin:0;display:grid;place-items:center;min-height:90vh}
main{background:white;padding:28px;border-radius:18px;margin:20px;box-shadow:0 4px 24px #15254d0c;max-width:340px}
h1{font-size:22px;margin:0}p{color:#526585;margin:8px 0 0}</style>
<main><h1>私人行程</h1><p>请扫描 Mac 上的私人二维码，或使用完整的行程链接打开。</p></main>
<script>
const secret = new URLSearchParams(location.hash.slice(1)).get('invite')
if (secret) {
  history.replaceState(null, '', '/')
  const message = document.querySelector('p')
  message.textContent = '正在打开行程…'
  fetch('/unlock', { method:'POST', headers:{'Authorization':'Bearer '+secret} })
    .then(res => {
      if (!res.ok) throw Error()
      location.replace('/')
    }).catch(() => { message.textContent = '链接已失效或连接中断，请重新扫描 Mac 上的二维码。' })
}
</script></html>`

// Separate the private invitation from the browser session.
// The long-lived API credential is added only on the loopback connection.
export function createGateway(
  tripKey,
  port = 4173,
  invite = token(),
  session = token(),
  publicTrip = false,
) {
  if (!tripKey || tripKey.length < 24) throw Error('Missing trip credential')
  if (![invite, session].every((v) => /^[0-9a-f]{64}$/.test(v)) || invite === session)
    throw Error('Invalid access settings')
  let hostname
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    const end = (code) => {
      res.writeHead(code)
      res.end()
    }
    if (!hostname || req.headers.host !== hostname) return end(403)
    if (req.headers['x-forwarded-proto'] !== 'https') return end(403)
    if (!['GET', 'POST', 'HEAD'].includes(req.method)) return end(405)
    if (!/^\/(?!\/)/.test(req.url)) return end(400)
    const path = req.url.split('?')[0]
    if (req.method === 'POST' && req.headers.origin !== 'https://' + hostname) return end(403)
    if (publicTrip && path === '/join') {
      res.setHeader('Location', '/')
      return end(303)
    }
    if (publicTrip && path === '/unlock') return end(404)
    if (path === '/unlock' && req.method === 'POST') {
      if (!matches(req.headers.authorization, 'Bearer ' + invite)) return end(401)
      res.setHeader(
        'Set-Cookie',
        '__Host-snowpath=' + session + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000',
      )
      return end(204)
    }
    const cookie = req.headers.cookie?.split(/;\s*/).find((s) => s.startsWith('__Host-snowpath='))
    if (!publicTrip && (path === '/join' || !matches(cookie, '__Host-snowpath=' + session))) {
      if (!['/', '/join'].includes(path) || req.method === 'POST') return end(401)
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
      )
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(login)
    }
    if (req.headers['sec-fetch-site'] === 'cross-site' && path !== '/') return end(403)
    if (
      req.method === 'POST' &&
      (req.headers['content-type'] !== 'application/json' || !path.startsWith('/api/'))
    )
      return end(403)
    if (
      publicTrip &&
      req.method === 'POST' &&
      !['/api/trip', '/api/route', '/api/plan', '/api/refresh'].includes(path)
    )
      return end(404)
    const headers = { authorization: 'Bearer ' + tripKey }
    if (req.method === 'POST') headers['content-type'] = 'application/json'
    const upstream = request(
      { hostname: '127.0.0.1', port, path: req.url, method: req.method, headers },
      (response) => {
        res.writeHead(response.statusCode, {
          'Content-Type': response.headers['content-type'] || 'application/octet-stream',
        })
        response.on('error', () => res.destroy())
        response.pipe(res)
      },
    )
    upstream.on('error', () => {
      if (!res.headersSent) end(502)
      else res.destroy()
    })
    res.on('close', () => upstream.destroy())
    req.on('error', () => upstream.destroy())
    req.pipe(upstream)
  })
  return {
    server,
    activate(host) {
      if (hostname || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)) throw Error('Invalid gateway host')
      hostname = host
      return 'https://' + host + (publicTrip ? '/' : '/join#invite=' + invite)
    },
  }
}
