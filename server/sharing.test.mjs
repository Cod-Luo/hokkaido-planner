import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { sharedStorage } from './sharing.mjs'
import { createGateway } from '../deploy/gateway.mjs'

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'shared-trip-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('公共预算按日本时间重置并跨重启生效，快照保留最近 100 版和 30 天', (t) => {
  const file = join(folder(t), 'history.sqlite')
  const base = Date.parse('2026-12-31T23:59:59+09:00')
  let limits = sharedStorage(file)
  const seed = new DatabaseSync(file)
  for (const [kind, cap] of Object.entries({
    ai: 200,
    route: 2000,
    maps: 30000,
    places: 100,
    details: 300,
    photos: 300,
    refresh: 120,
    write: 6000,
  })) {
    assert.ok(limits.charge(kind, base))
    seed.prepare('UPDATE usage SET used=? WHERE kind=?').run(cap - 1, kind)
    assert.ok(limits.charge(kind, base))
    assert.equal(limits.charge(kind, base), false)
  }
  seed.close()
  limits.close()
  limits = sharedStorage(file)
  assert.equal(limits.charge('ai', base), false)
  assert.equal(limits.charge('route', base), false)
  assert.equal(limits.charge('ai', base + 1000), true)
  for (let i = 0; i < 3; i++) assert.ok(limits.permit('plan', base))
  assert.equal(limits.permit('plan', base + 1000), false)
  assert.equal(limits.permit('plan', base + 60000), true)
  for (let rev = 0; rev <= 105; rev++) limits.backup({ rev, body: '{}' }, base + rev * 86400000)
  limits.close()
  const db = new DatabaseSync(file, { readOnly: true })
  assert.equal(db.prepare('select count(*) n from revisions').get().n, 100)
  assert.equal(db.prepare('select count(*) n from daily_backup').get().n, 30)
  db.close()
})

test('不使用 Cookie 的两个客户端共享同一份行程，更新前备份并拒绝冲突、跨站和无效数据', async (t) => {
  const key = 'test-only-shared-backend-key'
  const dir = folder(t)
  const proc = spawn(process.execPath, ['server/index.mjs'], {
    env: {
      PORT: '0',
      DATA_DIR: dir,
      PUBLIC_TRIP: '1',
      TRIP_KEY: key,
      GOOGLE_MAPS_LIST_URL: 'https://example.com/secret',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => proc.kill())
  const [startup] = await once(proc.stdout, 'data')
  const port = Number(startup.toString().trim().split(':').at(-1))
  const { server, activate } = createGateway(key, port, undefined, undefined, true)
  const host = 'travel.example.com',
    origin = 'https://' + host
  assert.equal(activate(host), origin + '/')
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const call = (path, data, source = origin) =>
    new Promise((resolve, reject) => {
      const r = request(
        {
          hostname: '127.0.0.1',
          port: server.address().port,
          path,
          agent: false,
          method: data ? 'POST' : 'GET',
          headers: {
            host,
            origin: source,
            'x-forwarded-proto': 'https',
            'content-type': 'application/json',
          },
        },
        (res) => {
          let body = ''
          res.on('data', (x) => (body += x))
          res.on('end', () =>
            resolve({ status: res.statusCode, cookie: res.headers['set-cookie'], body }),
          )
        },
      )
      r.on('error', reject)
      r.end(data ? JSON.stringify(data) : undefined)
    })
  const read = async () => {
    const r = await call('/api/trip')
    assert.equal(r.status, 200)
    assert.ok(!r.body.includes(key) && !r.body.includes('example.com/secret'))
    assert.equal(r.cookie, undefined)
    return JSON.parse(r.body)
  }
  assert.equal((await call('/join')).status, 303)
  assert.equal((await call('/unlock', {})).status, 404)
  const first = await read()
  assert.ok(first.api.shared)
  const selected = [first.places[0].id]
  assert.equal((await call('/api/trip', { rev: 0, selected }, 'https://other.example')).status, 403)
  assert.equal((await call('/api/trip', { rev: 0, selected })).status, 200)
  const second = await read()
  assert.deepEqual(second.selected, selected)
  assert.equal((await call('/api/trip', { rev: 0, selected: [] })).status, 409)
  assert.equal((await call('/api/trip', { rev: 1, days: { broken: {} } })).status, 400)
  const date = '2027-01-15'
  const result = await call('/api/plan', {
    date,
    start: '12:00',
    origin: first.places[0],
    ids: selected,
    pace: 'Balanced',
    strategy: 'only',
  })
  assert.equal(result.status, 200)
  const day = JSON.parse(result.body)
  assert.equal((await call('/api/trip', { rev: 1, days: { [date]: day } })).status, 200)
  assert.equal((await read()).days[date].stops[0].id, selected[0])
  const edit = { action: 'revise', date, rev: 2, comment: '删除第二站' }
  assert.equal((await call('/api/plan', { ...edit, rev: 1 })).status, 409)
  assert.equal((await call('/api/plan', edit)).status, 422)
  assert.deepEqual((await read()).days[date], day)
  const history = new DatabaseSync(join(dir, 'trip-history.sqlite'), { readOnly: true })
  assert.deepEqual(
    JSON.parse(history.prepare('select body from revisions where rev=1').get().body).selected,
    selected,
  )
  history.close()
})
