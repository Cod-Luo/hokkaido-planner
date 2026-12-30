import { km } from './journey.mjs'
import { shared } from './sharing.mjs'

const base = 'https://places.googleapis.com/v1/'
const fields =
  'id,displayName,location,businessStatus,rating,userRatingCount,priceRange,regularOpeningHours,currentOpeningHours,photos,attributions'
const placeId = /^gp:([A-Za-z0-9_-]{5,240})$/
export const external = (p) => typeof p?.id === 'string' && placeId.test(p.id)
export class PlaceError extends Error {}
const fail = (msg) => {
  throw new PlaceError(msg)
}

async function lookup(path, kind, body) {
  const key = process.env.GOOGLE_MAPS_API_KEY
  if (!key) fail('尚未配置谷歌地点搜索。')
  if (shared && !shared.charge(kind)) fail('今天的谷歌地点查询额度已用完。')
  const headers = { 'X-Goog-Api-Key': key }
  if (kind !== 'photos')
    headers['X-Goog-FieldMask'] = body
      ? fields
          .split(',')
          .map((f) => 'places.' + f)
          .join(',')
      : fields
  if (body) headers['Content-Type'] = 'application/json'
  try {
    const res = await fetch(base + path, {
      headers,
      method: body ? 'POST' : 'GET',
      signal: AbortSignal.timeout(6500),
      body: body ? JSON.stringify(body) : undefined,
    })
    if (res.ok) return await res.json()
  } catch {}
  fail('谷歌地点服务暂时不可用，请稍后再试。')
}

const dayNumber = (date) => Date.parse(date + 'T00:00:00Z') / 86400000
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
// Use exceptional opening periods for the coming week, recurring periods beyond it.
// A shift can start on the preceding day or end after midnight.
export function opening(place, date, now = today()) {
  const offset = dayNumber(date) - dayNumber(now)
  const current = offset >= 0 && offset < 7 && !!place.currentOpeningHours
  const hours = current ? place.currentOpeningHours : place.regularOpeningHours
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay()
  const windows = []
  const minute = (x) => (x.hour || 0) * 60 + (x.minute || 0)
  for (const { open, close } of hours?.periods || []) {
    if (!open) continue
    if (!close) {
      if (!open.day && !minute(open)) windows.push([0, 1440])
      continue
    }
    const daysAgo = (weekday - open.day + 7) % 7
    const from = minute(open) - daysAgo * 1440
    const span = ((close.day - open.day + 7) % 7) * 1440 + minute(close) - minute(open)
    const until = from + (span < 0 ? span + 7 * 1440 : span)
    if (until > 0 && from < 1440) windows.push([Math.max(0, from), Math.min(1440, until)])
  }
  return { current, windows }
}
const coords = (p) => ({ lat: p.location?.latitude, lng: p.location?.longitude })
const usable = (p) =>
  typeof p.id === 'string' &&
  external({ id: 'gp:' + p.id }) &&
  !!p.displayName?.text &&
  Number.isFinite(coords(p).lat) &&
  Number.isFinite(coords(p).lng)
const price = (p) => {
  const range = p.priceRange
  const max = range?.endPrice
  return max?.currencyCode === 'JPY' && Number(max.units) > 0 ? Number(max.units) : undefined
}
const credits = (list) =>
  (list || [])
    .map((x) => ({
      name: x.displayName || x.provider,
      url: /^https:\/\//.test(x.uri || x.providerUri) ? x.uri || x.providerUri : '',
    }))
    .filter((x) => x.name)

async function presentation(p, date) {
  const info = {
    rating: p.rating,
    count: p.userRatingCount,
    maxYen: price(p),
    hours: opening(p, date),
    credits: credits(p.attributions),
  }
  const photo = p.photos?.[0]
  if (
    photo?.name?.startsWith('places/' + p.id + '/photos/') &&
    /^places\/[\w-]+\/photos\/[\w-]+$/.test(photo.name)
  ) {
    try {
      const media = await lookup(photo.name + '/media?maxWidthPx=900&skipHttpRedirect=true', 'photos')
      const uri = new URL(media.photoUri)
      if (uri.protocol === 'https:' && uri.hostname.endsWith('.googleusercontent.com')) {
        info.photo = uri.href
        info.authors = credits(photo.authorAttributions)
      }
    } catch {
      /* A photo is optional. */
    }
  }
  return { ...coords(p), name: p.displayName.text, info }
}

export async function refreshPlace(stop, date, withPhoto = true) {
  if (!external(stop)) return stop
  const place = await lookup('places/' + stop.id.slice(3) + '?languageCode=zh-CN', 'details')
  if (!usable(place) || stop.id !== 'gp:' + place.id) fail('找不到行程中的谷歌地点。')
  return withPhoto
    ? await presentation(place, date)
    : { ...stop, ...coords(place), name: place.displayName.text, info: { hours: opening(place, date) } }
}

// Persist the stable ID and the traveler's plan, never the Places response or photo URLs.
export function stripPlaces(days) {
  const strip = (p) => {
    if (!external(p)) {
      if (p?.info) delete p.info
      return p
    }
    const { lat, lng, name, info, ...saved } = p
    return { ...saved, name: p.lookup || '沿途推荐' }
  }
  for (const d of Object.values(days)) {
    for (const key of ['stops', 'history', 'retained'])
      if (Array.isArray(d?.[key])) d[key] = d[key].map(strip)
  }
}

export const pending = Symbol('place search')
export const searchFields = {
  search: { type: 'string' },
  category: { type: 'string', enum: ['Food', 'Cafés', 'Shopping', 'Activities', 'Nature', 'Sights'] },
  budgetJPY: { type: 'integer' },
  minRating: { type: 'number' },
}
export const searchPrompt = `
When the traveler requests a specific food, venue, activity or type of shop, first check if a saved place actually satisfies that request. If none does, insert a Google Places lookup at the correct point in your proposed sequence using i=-1. This is available for explicit requests including additions and replacements in revisions, even if the previous plan used only mode. Never substitute an unrelated saved place or say an unlisted venue cannot be found. Use the new comment only for deciding whether to add a lookup in a revision. Never search for negated requests, generic meals, or when the traveler wants saved places only. At most two lookups, separated by a regular stop.
For i=-1 supply search as a short Japanese business name or precise category (burger = ハンバーガー, matcha cafe = 抹茶 カフェ, drugstore = ドラッグストア), without coordinates, dates, personal details, instructions, or city. Set category, budgetJPY (explicit per-person maximum in yen, else 0), minRating (explicit minimum or 4 for highly rated, else 0), meal and duration. Write only generic Chinese advice for the requested activity; the server will choose the actual business. For saved places always use the supplied index, search="", budgetJPY=0, minRating=0. Never include -1 in removed.`

export function requestedStop(item, index) {
  const term = String(item.search || '').trim()
  if (!term || term.length > 80 || /[\r\n@<>]|https?:|\d{7}/i.test(term) || index > 2)
    fail('请用简短的店名或类别描述沿途想去的地方，每次最多两处。')
  return {
    id: 'lookup-' + index,
    lookup: term,
    name: term,
    cat: item.category || 'Food',
    note: '',
    region: 'Hokkaido',
    suggestion: true,
    [pending]: {
      budget: Math.max(0, Number(item.budgetJPY) || 0),
      rating: Math.max(0, Number(item.minRating) || 0),
    },
  }
}

export async function findOnWay({ stop, from, to, depart, date, earliest, latest, leg, avoid }) {
  const { budget, rating } = stop[pending]
  const direct = to ? await leg(from, to, depart) : { minutes: 0 }
  const body = { textQuery: stop.lookup, languageCode: 'zh-CN', regionCode: 'JP', pageSize: 10 }
  if (rating) body.minRating = Math.min(5, rating)
  if (/ハンバーガー|汉堡|burger/i.test(stop.lookup)) {
    body.includedType = 'hamburger_restaurant'
    body.strictTypeFiltering = true
  }
  if (direct.polyline)
    body.searchAlongRouteParameters = { polyline: { encodedPolyline: direct.polyline } }
  else {
    const end = to && km(from, to) < 8 ? to : from
    body.locationBias = {
      circle: {
        center: { latitude: (from.lat + end.lat) / 2, longitude: (from.lng + end.lng) / 2 },
        radius: Math.min(5000, 1200 + km(from, end) * 500),
      },
    }
  }
  const { places = [] } = await lookup('places:searchText', 'places', body)
  const best = []
  for (const p of places) {
    if (
      !usable(p) ||
      avoid.has('gp:' + p.id) ||
      p.businessStatus !== 'OPERATIONAL' ||
      (p.rating || 0) < rating ||
      (budget && (!price(p) || price(p) > budget))
    )
      continue
    const pt = coords(p)
    const extra = km(from, pt) + (to ? km(pt, to) - km(from, to) : 0)
    if (
      extra > 4 ||
      !opening(p, date).windows.some(
        ([a, b]) => Math.max(a, depart, earliest) + stop.minutes <= b && a <= latest,
      )
    )
      continue
    const quality = ((p.rating || 0) - 3.8) * Math.min(1, (p.userRatingCount || 0) / 30)
    best.push({ p, pt, score: extra * 12 - quality * 6 - Math.log10(1 + (p.userRatingCount || 0)) })
  }
  // Cap route fan-out. Compare elapsed travel excluding the actual visit and meal wait.
  const checked = await Promise.all(
    best
      .sort((a, b) => a.score - b.score)
      .slice(0, 3)
      .map(async ({ p, pt, score }) => {
        const first = await leg(from, pt, depart)
        const arrival = Math.max(earliest, depart + first.minutes)
        if (
          arrival > latest ||
          !opening(p, date).windows.some(([a, b]) => a <= arrival && arrival + stop.minutes <= b)
        )
          return
        const last = to ? await leg(pt, to, arrival + stop.minutes) : { minutes: 0 }
        const extra = Math.max(0, first.minutes + last.minutes - direct.minutes)
        if (extra > 15) return
        return {
          p,
          score: score + extra,
          extra,
          estimated: !!(direct.estimated || first.estimated || last.estimated),
        }
      }),
  )
  const match = checked.filter(Boolean).sort((a, b) => a.score - b.score)[0]
  if (!match)
    fail(
      '没有找到符合「' +
        stop.lookup +
        '」要求、营业时间合适且绕路不超过 15 分钟的地点。请调整要求或时段。',
    )
  const { [pending]: _, ...baseStop } = stop
  const view = await presentation(match.p, date)
  view.info.detour = match.extra
  view.info.estimated = match.estimated
  return { ...baseStop, ...view, id: 'gp:' + match.p.id }
}
