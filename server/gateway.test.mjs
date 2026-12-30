import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createGateway } from '../deploy/gateway.mjs'

test('私人访问链接保护静态文件和接口，并隔离服务器密钥', async (t) => {
  const tripKey = 'local-test-key-'.repeat(3)
  const app = createServer((req, res) => {
    res.writeHead(req.headers.authorization === 'Bearer ' + tripKey ? 200 : 403)
    res.end('private content')
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => app.close())
  const { server, activate } = createGateway(tripKey, app.address().port)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const host = 'travel.example.com'
  const origin = 'https://' + host
  const { request } = await import('node:http')
  const send = (path, headers = {}, method = 'GET') =>
    new Promise((resolve, reject) => {
      const r = request(
        {
          hostname: '127.0.0.1',
          port: server.address().port,
          method,
          path,
          headers: { host, 'x-forwarded-proto': 'https', ...headers },
        },
        (res) => {
          let body = ''
          res.on('data', (x) => (body += x))
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
        },
      )
      r.on('error', reject)
      r.end()
    })
  assert.equal((await send('/')).status, 403)
  const invite = activate(host).split('#invite=')[1]
  const home = await send('/')
  assert.equal(home.status, 200)
  assert.ok(!home.body.includes(tripKey) && !home.body.includes(invite))
  assert.equal((await send('/', { 'x-forwarded-proto': 'http' })).status, 403)
  assert.equal((await send('/img/0.jpg')).status, 401)
  assert.equal((await send('/api/trip')).status, 401)
  assert.equal((await send('/unlock', { origin }, 'POST')).status, 401)
  const granted = await send('/unlock', { origin, authorization: 'Bearer ' + invite }, 'POST')
  assert.equal(granted.status, 204)
  const raw = granted.headers['set-cookie'][0]
  assert.match(raw, /Secure; HttpOnly; SameSite=Lax/)
  const cookie = raw.split(';')[0]
  assert.ok(!cookie.includes(invite) && !cookie.includes(tripKey))
  assert.match((await send('/join', { cookie })).body, /私人行程/)
  const result = await send('/api/trip', { cookie })
  assert.equal(result.status, 200)
  assert.equal(result.body, 'private content')
  assert.match(result.headers['cache-control'], /no-store/)
  assert.equal(
    (
      await send(
        '/api/trip',
        { cookie, origin: 'https://example.com', 'content-type': 'application/json' },
        'POST',
      )
    ).status,
    403,
  )
  assert.equal(
    (await send('/api/trip', { cookie, origin, 'content-type': 'application/json' }, 'POST')).status,
    200,
  )
})
