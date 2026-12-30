import test from 'node:test'
import assert from 'node:assert/strict'
import { localJourney } from './journey.mjs'
import { route } from './plan.mjs'
import places from './places.json' with { type: 'json' }

test('短途步行、同一起点和无覆盖地区不会生成虚构车次', () => {
  assert.deepEqual(localJourney(places[9], places[9]), {
    minutes: 0,
    steps: [],
  })
  assert.deepEqual(
    localJourney(places[0], places[3]).steps.map((s) => s.kind),
    ['walk'],
  )
  assert.equal(localJourney(places[9], places[32]), null)
})

test('札幌到钱函按行进方向标明上下车站，到小樽的末段包括步行', () => {
  const [out] = localJourney(places[9], places[42]).steps
  const [back] = localJourney(places[42], places[9]).steps
  assert.match(out.line, /JR.*函馆本线/)
  assert.deepEqual([out.from, out.to, out.direction], ['札幌站', '钱函站', '小樽'])
  assert.deepEqual([back.from, back.to, back.direction], ['钱函站', '札幌站', '札幌'])
  const onward = localJourney(places[42], places[31]).steps
  assert.equal(onward[0].to, '小樽站')
  assert.equal(onward.at(-1).kind, 'walk')
})

test('札幌站到白色恋人公园在大通换乘，末段步行', () => {
  const [first, next, last] = localJourney(places[9], places[40]).steps
  assert.deepEqual([first.line, first.to], ['地铁南北线', '大通站'])
  assert.deepEqual([next.line, next.from, next.to], ['地铁东西线', '大通站', '宫之泽站'])
  assert.equal(last.kind, 'walk')
  assert.ok(last.minutes > 0)
})

test('谷歌分段方向保留上下车、换乘和终点，合并连续步行后再取整', async (t) => {
  const prev = process.env.GOOGLE_MAPS_API_KEY
  process.env.GOOGLE_MAPS_API_KEY = 'test'
  t.after(() => {
    if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY
    else process.env.GOOGLE_MAPS_API_KEY = prev
  })
  const walk = {
    travelMode: 'WALK',
    staticDuration: '22s',
    distanceMeters: 32,
  }
  const train = (a, b, name, headsign) => ({
    travelMode: 'TRANSIT',
    staticDuration: '180s',
    transitDetails: {
      transitLine: {
        name,
        vehicle: { type: 'SUBWAY' },
        agencies: [{ name: '札幌市交通局' }],
      },
      stopDetails: { departureStop: { name: a }, arrivalStop: { name: b } },
      headsign,
      stopCount: 1,
    },
  })
  const legs = [
    [
      walk,
      walk,
      train('札幌', '大通', '南北线', '真驹内'),
      walk,
      train('大通', '西11丁目', '东西线', '宫之泽'),
      walk,
    ],
    [walk],
  ]
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_, opts) => {
    requests.push(opts)
    return Response.json({
      routes: [{ duration: '600s', legs: [{ steps: legs.shift() }] }],
    })
  })
  const day = await route({
    date: '2027-01-15',
    start: '09:00',
    end: '21:00',
    mode: 'Transit',
    origin: places[9],
    stops: [places[0]],
    finish: places[3],
  })
  assert.match(requests[0].headers['X-Goog-FieldMask'], /steps.transitDetails/)
  assert.equal(day.directions.length, 2)
  const [a, b, c, d, e] = day.directions[0]
  assert.deepEqual(a, { kind: 'walk', minutes: 1, meters: 64, to: '札幌' })
  assert.deepEqual(
    [b.line, b.from, b.to, b.count, b.agency],
    ['南北线', '札幌', '大通', 1, '札幌市交通局'],
  )
  assert.equal(c.to, '大通')
  assert.deepEqual([d.line, d.direction, d.to], ['东西线', '宫之泽', '西11丁目'])
  assert.equal(e.kind, 'walk')
  assert.equal(day.directions[1][0].kind, 'walk')
  assert.equal(day.lastLeg, 10)
})
