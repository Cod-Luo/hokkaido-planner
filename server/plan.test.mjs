import test from 'node:test'
import assert from 'node:assert/strict'
import { parseList } from './maps.mjs'
import { generate, route, planDay } from './plan.mjs'
import { readFileSync } from 'node:fs'
const places = JSON.parse(readFileSync(new URL('places.json', import.meta.url)))
const db = { places, visited: [], edits: {} }
const params = {
  ids: [],
  date: '2027-01-15',
  mode: 'Transit',
  start: '09:00',
  end: '19:00',
  origin: places[9],
  pace: 'Balanced',
  strategy: 'mix',
}
delete process.env.OPENAI_API_KEY
delete process.env.GOOGLE_MAPS_API_KEY
test('all seed pins have unique IDs and Chinese notes', () => {
  assert.equal(new Set(places.map((p) => p.id)).size, 44)
  assert.ok(places.every((p) => p.note.includes('｜') && p.lat > 42 && p.lng > 140))
})
test('invalid or partial feed cannot wipe a saved list', () => {
  const a = []
  a[8] = []
  a[12] = 0
  assert.throws(() => parseList(JSON.stringify([a])))
  a[8] = [[null, [null, null, null, null, null, [null, null, 43, 141], ['1', '2']], 'A', 'note']]
  a[12] = 2
  assert.throws(() => parseList(JSON.stringify([a])))
  a[12] = 1
  assert.equal(parseList(JSON.stringify([a]), places)[0].note, 'note')
})
test('only required stops, finish leg, and overtime warnings', async () => {
  const ids = [places[1].id, places[0].id]
  const a = await generate({ ...params, strategy: 'only', ids, finish: places[9], end: '09:30' }, db)
  assert.deepEqual(new Set(a.stops.map((x) => x.id)), new Set(ids))
  assert.ok(a.lastLeg > 0 && a.over > 0)
  assert.ok(a.stops.every((p) => p.via === 'Estimate'))
})
test('automatic plan omits completed and out-of-area pins', async () => {
  const a = await generate(params, { ...db, visited: [places[0].id] })
  assert.ok(a.stops.length && a.stops.every((s) => s.id !== places[0].id && s.region === 'Sapporo'))
  assert.equal(a.over, 0)
})
test('manual order and length changes persist', async () => {
  const a = await route({ ...params, stops: [{ ...places[3], minutes: 25 }, places[0]] })
  assert.equal(a.stops[0].minutes, 25)
  assert.equal(a.stops[1].id, places[0].id)
})
test('server supports date-specific travel time and OpenAI selection via mocked responses', async (t) => {
  process.env.OPENAI_API_KEY = 'test'
  process.env.GOOGLE_MAPS_API_KEY = 'test'
  t.after(() => {
    delete process.env.OPENAI_API_KEY
    delete process.env.GOOGLE_MAPS_API_KEY
  })
  t.mock.method(globalThis, 'fetch', async (url, req) => {
    const body = JSON.parse(req.body)
    if (url.includes('openai.com')) {
      assert.equal(body.model, process.env.OPENAI_MODEL || 'gpt-6-luna')
      assert.equal(body.store, false)
      return Response.json({
        output: [
          { content: [{ type: 'output_text', text: JSON.stringify({ order: [0], reason: 'Test' }) }] },
        ],
      })
    }
    assert.equal(body.departureTime, '2027-01-15T00:00:00.000Z')
    return Response.json({ routes: [{ duration: '720s' }] })
  })
  const plan = await generate(params, db)
  assert.equal(plan.source, 'OpenAI')
  assert.equal(plan.stops[0].arrival, '09:12')
})

test('新行程固定公共交通和 21:00 截止，过晚时不生成超时计划', async () => {
  const a = await planDay(
    {
      ...params,
      mode: 'Drive',
      end: '23:59',
      start: '20:15',
      origin: places[0],
      ids: [places[0].id],
      strategy: 'only',
    },
    db,
  )
  assert.equal(a.mode, 'Transit')
  assert.equal(a.ended, '21:00')
  assert.equal(a.end, '21:00')
  for (const start of ['20:16', '21:00', '23:59', '']) {
    assert.deepEqual(await planDay({ ...params, start, origin: places[0], ids: [places[0].id] }, db), {
      tooLate: true,
    })
  }
})

test('未配置 AI 时也会根据文字调整推荐并保留必去地点', async () => {
  const local = { ...db, places: [places[39], places[18], places[0]] }
  const a = await planDay({ ...params, start: '11:30', request: '想吃拉面，不去购物' }, local)
  assert.equal(a.stops[0].id, places[18].id)
  assert.ok(!a.stops.some((s) => s.cat === 'Shopping'))
  const b = await planDay({ ...params, start: '11:30', request: '不购物', ids: [places[39].id] }, local)
  assert.ok(b.stops.some((s) => s.id === places[39].id))
})

test('模型不可用时明确说明原因并使用本地规划', async (t) => {
  process.env.OPENAI_API_KEY = 'test'
  t.after(() => {
    delete process.env.OPENAI_API_KEY
  })
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'model_not_found' } }, { status: 403 }),
  )
  const day = await planDay(params, db)
  assert.equal(day.source, 'Local')
  assert.ok(day.warning.includes(process.env.OPENAI_MODEL || 'gpt-6-luna'))
  assert.match(day.warning, /模型权限/)
})

test('缺少某段公交路线时只估算该段，后续站点继续查询谷歌地图', async (t) => {
  process.env.GOOGLE_MAPS_API_KEY = 'test'
  t.after(() => {
    delete process.env.GOOGLE_MAPS_API_KEY
  })
  const responses = [{}, { routes: [] }, { routes: [{ duration: '721s' }] }]
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()))
  const day = await route({ ...params, stops: [places[0], places[3]], finish: places[9] })
  assert.equal(mock.mock.callCount(), 3)
  assert.ok(day.stops.every((s) => s.via === 'Estimate' && Number.isFinite(s.travel)))
  assert.equal(day.finishVia, 'Google Maps')
  assert.equal(day.lastLeg, 13)
})

test('权限错误时避免反复请求谷歌路线服务', async (t) => {
  process.env.GOOGLE_MAPS_API_KEY = 'test'
  t.after(() => {
    delete process.env.GOOGLE_MAPS_API_KEY
  })
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status: 403 }))
  const day = await route({ ...params, stops: [places[0], places[3]] })
  assert.equal(mock.mock.callCount(), 1)
  assert.ok(day.stops.every((s) => s.via === 'Estimate' && Number.isFinite(s.travel)))
})
