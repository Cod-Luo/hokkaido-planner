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
          {
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({ stops: [visit(0, 35)], shorterDay: false }),
              },
            ],
          },
        ],
      })
    }
    assert.equal(body.departureTime, '2027-01-15T00:00:00.000Z')
    return Response.json({ routes: [{ duration: '720s' }] })
  })
  const plan = await generate({ ...params, strategy: 'only', ids: [places[0].id] }, db)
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

function visit(i, minutes = 45) {
  return {
    i,
    minutes,
    highlight: '可以俯瞰市区。',
    activity: '到窗边看夜景。',
    timing: '晚餐后正好看灯光。',
  }
}
function mockPlanner(t, answer, travel) {
  process.env.OPENAI_API_KEY = 'test'
  if (travel) process.env.GOOGLE_MAPS_API_KEY = 'test'
  t.after(() => {
    delete process.env.OPENAI_API_KEY
    delete process.env.GOOGLE_MAPS_API_KEY
  })
  const ai = [],
    routes = []
  t.mock.method(globalThis, 'fetch', async (url, req) => {
    const body = JSON.parse(req.body)
    if (url.includes('openai.com')) {
      const input = JSON.parse(body.input)
      ai.push(input)
      const result = answer(input, body)
      if (!result) return Response.json({}, { status: 503 })
      const text = JSON.stringify({ shorterDay: false, ...result })
      return Response.json({ output: [{ content: [{ type: 'output_text', text }] }] })
    }
    routes.push(body)
    return Response.json({ routes: [{ duration: travel(body, routes.length) * 60 + 's' }] })
  })
  return { ai, routes }
}

test('有八个必去地点时仍可以推荐晚餐和夜景，保留每站的停留时长和介绍', async (t) => {
  const pins = Array.from({ length: 10 }, (_, i) => ({ ...places[9], id: 'p' + i, name: 'place' + i }))
  const { ai } = mockPlanner(t, () => ({
    stops: [...pins.map((_, i) => visit(i, i === 9 ? 50 : 70)), visit(9), visit(-1)],
  }))
  const day = await planDay(
    { ...params, ids: pins.slice(0, 8).map((p) => p.id) },
    { ...db, places: pins },
  )
  assert.equal(day.stops.length, 10)
  assert.equal(day.ended, '20:20')
  assert.equal(day.stops[9].guide.activity, visit(9).activity)
  assert.equal(day.stops[9].minutes, 50)
  assert.equal(ai.length, 1)
})

test('按路线查询后的时间补充行程，复用相同路段，终点交通超时只去掉不合适的末站', async (t) => {
  const pins = [places[0], places[3], places[5]]
  const { ai, routes } = mockPlanner(
    t,
    (input) =>
      input.phase === 'initial' ? { stops: [visit(0, 40)] } : { stops: [visit(0, 50), visit(1, 30)] },
    (body, n) => (n === 1 ? 15 : n === 5 ? 80 : 10),
  )
  const day = await planDay(
    { ...params, start: '18:00', finish: places[9], ids: [pins[0].id], request: '想吃零食' },
    { ...db, places: pins },
  )
  assert.equal(ai.length, 2)
  assert.equal(ai[1].start, '18:55')
  assert.equal(ai[1].from, pins[0].name)
  assert.equal(ai[1].previous[0].arrival, '18:15')
  assert.equal(ai[1].preferences, '想吃零食')
  assert.deepEqual(
    ai[1].places.map((p) => p.name),
    pins.slice(1).map((p) => p.name),
  )
  assert.deepEqual(
    day.stops.map((p) => p.id),
    pins.slice(0, 2).map((p) => p.id),
  )
  assert.equal(day.ended, '20:05')
  assert.equal(day.directions.length, 3)
  assert.equal(routes.length, 6)
})

test('明确要求短途时不追加，重排保留手动时长', async (t) => {
  const { ai } = mockPlanner(t, () => ({ shorterDay: true, stops: [visit(0, 100)] }))
  const day = await planDay(
    {
      ...params,
      request: '上午结束',
      ids: [places[0].id],
      retained: [{ ...places[0], minutes: 25, manualMinutes: true }],
    },
    db,
  )
  assert.equal(ai.length, 1)
  assert.equal(ai[0].places[0].fixedMinutes, 25)
  assert.equal(day.stops[0].minutes, 25)
  assert.equal(day.stops.length, 1)
})

test('补充规划失败时保留第一轮行程，忽略重复和无效编号，补回遗漏的必去地点', async (t) => {
  const { ai } = mockPlanner(t, (input) =>
    input.phase === 'initial' ? { stops: [visit(0, 10000), visit(0), visit(-1)] } : null,
  )
  const day = await planDay({ ...params, ids: [places[3].id] }, db)
  assert.equal(ai.length, 2)
  assert.deepEqual(
    day.stops.map((p) => p.id),
    [places[0].id, places[3].id],
  )
  assert.equal(day.stops[0].minutes, 45)
  assert.equal(day.over, 0)
})

test('本地推荐也可以安排超过八站，并且保留只去已选地点的限制', async () => {
  const ids = [0, 3, 5, 9, 11, 22, 39, 41].map((i) => places[i].id)
  const day = await planDay({ ...params, start: '06:30', ids }, db)
  assert.ok(day.stops.length > 8)
  assert.ok(day.ended >= '20:00' && day.ended <= '21:00')
  const only = await planDay({ ...params, start: '06:30', ids, strategy: 'only' }, db)
  assert.equal(only.stops.length, 8)
})

test('电视塔开门前只介绍外观，避免提前推荐登塔', async () => {
  const tower = { ...places[0], guide: { highlight: '展望台', activity: '登塔', timing: '高空俯瞰' } }
  const early = await route({ ...params, origin: tower, start: '07:25', stops: [tower] })
  assert.match(early.stops[0].guide.activity, /公园/)
  const later = await route({ ...params, origin: tower, start: '09:25', stops: [tower] })
  assert.equal(later.stops[0].guide.activity, '登塔')
})

test('只去已选地点时不会为填满晚上而增加地点', async (t) => {
  const { ai } = mockPlanner(t, () => ({ stops: [visit(0, 40), visit(1, 60)] }))
  const day = await planDay({ ...params, ids: [places[3].id], strategy: 'only' }, db)
  assert.equal(day.stops.length, 1)
  assert.equal(day.stops[0].id, places[3].id)
  assert.equal(ai.length, 1)
})
