import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  opening,
  stripPlaces,
  refreshPlace,
  findOnWay,
  requestedStop,
  PlaceError,
} from './discovery.mjs'
import { planDay, reviseDay, route } from './plan.mjs'
import { validTrip } from './sharing.mjs'
import saved from './places.json' with { type: 'json' }

const date = '2027-01-16'
const allDay = { periods: [{ open: { day: 0, hour: 0, minute: 0 } }] }
const hours = (from, to) => ({
  periods: [{ open: { day: 6, hour: from }, close: { day: 6, hour: to } }],
})
const place = (id, opts = {}) => ({
  id,
  displayName: { text: 'Example ' + id },
  businessStatus: 'OPERATIONAL',
  location: { latitude: 43.059, longitude: 141.354 },
  userRatingCount: 110,
  rating: 4.4,
  regularOpeningHours: allDay,
  ...opts,
})
const photo = {
  name: 'places/valid01/photos/example',
  authorAttributions: [{ displayName: 'Photo credit', uri: 'https://maps.google.com/' }],
}
const burger = place('valid01', {
  photos: [photo],
  priceRange: { endPrice: { units: '1800', currencyCode: 'JPY' } },
})
const search = {
  i: -1,
  search: 'ハンバーガー',
  category: 'Food',
  minutes: 55,
  meal: 'lunch',
  mealTime: '12:00',
  budgetJPY: 2000,
  minRating: 4,
}
const pick = (i) => ({ i, meal: 'none', minutes: 45 })
const db = { places: [saved[0], saved[41]], visited: [], edits: {}, days: {}, selected: [] }
const form = {
  date,
  origin: saved[9],
  start: '10:30',
  end: '21:00',
  mode: 'Transit',
  strategy: 'mix',
  pace: 'Balanced',
  request: '中午想吃汉堡',
  ids: db.places.map((x) => x.id),
}

function mocks(t, response, results = [burger]) {
  const calls = []
  process.env.OPENAI_API_KEY = 'stub'
  process.env.GOOGLE_MAPS_API_KEY = 'stub'
  t.after(() => {
    delete process.env.OPENAI_API_KEY
    delete process.env.GOOGLE_MAPS_API_KEY
  })
  t.mock.method(globalThis, 'fetch', async (url, req) => {
    const body = req.body && JSON.parse(req.body)
    calls.push({ url, body })
    if (url.includes('openai.com'))
      return Response.json({
        output: [{ content: [{ type: 'output_text', text: JSON.stringify(response) }] }],
      })
    if (url.includes('routes.googleapis.com'))
      return Response.json({ routes: [{ duration: '360s', polyline: { encodedPolyline: 'sample' } }] })
    if (url.includes('searchText')) return Response.json({ places: results })
    if (url.includes('/media?'))
      return Response.json({ photoUri: 'https://lh3.googleusercontent.com/example' })
    return Response.json(burger)
  })
  return calls
}

test('当天特殊营业安排优先，未来使用常规营业时间，支持跨夜和休息日', () => {
  const p = place('special', {
    currentOpeningHours: { periods: [] },
    regularOpeningHours: hours(11, 16),
  })
  assert.deepEqual(opening(p, date, date), { current: true, windows: [] })
  assert.deepEqual(opening(p, date, '2027-01-09'), { current: false, windows: [[660, 960]] })
  p.regularOpeningHours = { periods: [{ open: { day: 5, hour: 20 }, close: { day: 6, hour: 2 } }] }
  assert.deepEqual(opening(p, date, '2026-10-01').windows, [[0, 120]])
  assert.deepEqual(opening(burger, date).windows, [[0, 1440]])
})

test('新行程查询沿途地点，保存编号，重新加载详情与照片，不添加到收藏', async (t) => {
  const calls = mocks(t, { shorterDay: true, stops: [pick(0), search, pick(1)] })
  const day = await planDay(form, db)
  assert.deepEqual(
    day.stops.map((x) => x.id),
    [form.ids[0], 'gp:valid01', form.ids[1]],
  )
  const found = day.stops[1]
  assert.equal(found.arrival, '12:00')
  assert.equal(found.info.authors[0].name, 'Photo credit')
  assert.equal(found.info.detour, 6)
  const text = calls.filter((x) => x.url.includes('searchText'))
  assert.equal(text.length, 1)
  assert.equal(text[0].body.searchAlongRouteParameters.polyline.encodedPolyline, 'sample')
  assert.equal(text[0].body.textQuery, search.search)
  assert.equal(db.places.length, 2)
  const days = { [date]: day }
  stripPlaces(days)
  assert.ok(validTrip({ ...db, days }))
  const raw = JSON.stringify(days)
  for (const transient of [
    'googleusercontent',
    'Photo credit',
    'Example valid01',
    'places/valid01/photos',
  ])
    assert.ok(!raw.includes(transient))
  assert.equal(day.stops[1].lat, undefined)
  const view = await refreshPlace(day.stops[1], date)
  assert.equal(view.name, found.name)
  assert.equal(view.info.photo, found.info.photo)
})

test('修改现有行程时可加入清单外的餐厅，已选地点模式下的新计划不擅自搜索', async (t) => {
  const calls = mocks(t, {
    stops: [pick(0), search, pick(1)],
    problem: '',
    removed: [],
    shorterDay: true,
  })
  const day = await planDay({ ...form, strategy: 'only' }, db)
  assert.equal(day.stops.length, 2)
  assert.ok(!calls.some((x) => x.url.includes('searchText')))
  const revised = await reviseDay(day, '加一顿汉堡午餐', db)
  assert.equal(revised.stops[1].id, 'gp:valid01')
  assert.equal(revised.stops[1].depart, '12:55')
})

test('无法满足营业时间、预算、评分或绕路要求时保留原计划', async (t) => {
  const results = [
    place('closed', { regularOpeningHours: hours(11, 12) }),
    place('expensive', { priceRange: { endPrice: { units: '2600', currencyCode: 'JPY' } } }),
    place('badstars', { rating: 3.9 }),
    place('unknown', { regularOpeningHours: undefined }),
  ]
  const calls = mocks(t, { stops: [pick(0), search, pick(1)], removed: [], problem: '' }, results)
  const day = await route({ ...form, stops: db.places })
  const copy = structuredClone(day)
  assert.match((await reviseDay(day, '中午吃汉堡', db)).error, /已保留/)
  assert.deepEqual(day, copy)
  results.push(burger)
  const stop = { ...requestedStop(search, 1), minutes: 60 }
  await assert.rejects(
    findOnWay({
      stop,
      from: saved[0],
      to: saved[41],
      depart: 690,
      earliest: 720,
      latest: 810,
      date,
      avoid: new Set(),
      leg: async (a, b) => ({ minutes: a === saved[0] && b === saved[41] ? 5 : 12 }),
    }),
    PlaceError,
  )
  assert.equal(calls.filter((x) => x.url.includes('/media?')).length, 0)
})

test('已有合适地点时，不花费谷歌地点额度', async (t) => {
  const calls = mocks(t, { shorterDay: true, stops: [pick(0), pick(1)] })
  await planDay({ ...form, request: '想去电视塔' }, db)
  assert.equal(calls.filter((x) => x.url.includes('places.googleapis.com')).length, 0)
})
