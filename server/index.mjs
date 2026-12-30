import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdirSync, existsSync, statSync, createReadStream } from 'node:fs'
import { extname, resolve } from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { shared, validPlan, validTrip } from './sharing.mjs'
import { PlaceError, external, refreshPlace, stripPlaces } from './discovery.mjs'
import { googleTiles } from './tiles.mjs'
import { refresh, original, key as listId } from './maps.mjs'
import { planDay, plannerModel, reviseDay, route } from './plan.mjs'
const {
  HOST = '127.0.0.1',
  PORT = '4173',
  TRIP_KEY = '',
  OPENAI_API_KEY,
  GOOGLE_MAPS_API_KEY,
  DATA_DIR = './data',
} = process.env
if (!['localhost', '127.0.0.1', '::1'].includes(HOST) && TRIP_KEY.length < 24)
  throw Error('启用网络访问前，请将 TRIP_KEY 设为至少 24 个随机字符。')
mkdirSync(DATA_DIR, { recursive: true })
const db = new DatabaseSync(resolve(DATA_DIR, 'trip.sqlite'))
db.exec(
  'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS trip(id INTEGER PRIMARY KEY,rev INTEGER,body TEXT)',
)
const seed = JSON.parse(readFileSync(new URL('places.json', import.meta.url), 'utf8'))
const init = { places: seed, days: {}, edits: {}, selected: [], visited: [], synced: null }
db.prepare('INSERT OR IGNORE INTO trip VALUES(1,0,?)').run(JSON.stringify(init))
const get = () => {
  const row = db.prepare('SELECT * FROM trip WHERE id=1').get()
  return { ...JSON.parse(row.body), rev: row.rev }
}
const snapshot = () => shared.backup(db.prepare('SELECT rev,body FROM trip WHERE id=1').get())
if (shared) {
  snapshot()
  setInterval(snapshot, 3600000).unref()
}
const api = {
  shared: !!shared,
  model: plannerModel,
  ai: !!OPENAI_API_KEY,
  google: !!GOOGLE_MAPS_API_KEY,
  original: shared ? '' : original,
}
const send = (res, status, data) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}
let syncing = false
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}
const dist = resolve('dist')
const getMap = googleTiles(GOOGLE_MAPS_API_KEY)
const app = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('X-Frame-Options', 'DENY')
  try {
    const path = new URL(req.url, 'http://localhost').pathname
    if (!path.startsWith('/api/')) {
      const file = resolve(dist, '.' + (path === '/' ? '/index.html' : path))
      if (!file.startsWith(dist + '/') || !existsSync(file) || !statSync(file).isFile())
        return send(res, 404, { error: '找不到内容' })
      res.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream')
      return createReadStream(file).pipe(res)
    }
    if (TRIP_KEY) {
      const token = Buffer.from(req.headers.authorization || ''),
        expected = Buffer.from('Bearer ' + TRIP_KEY)
      if (token.length !== expected.length || !timingSafeEqual(token, expected))
        return send(res, 401, { error: '请使用私人行程链接打开。' })
    } else if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host || ''))
      return send(res, 403, { error: '仅允许本机访问' })
    if (path.startsWith('/api/map/') && req.method === 'GET') {
      if (req.headers['sec-fetch-site'] === 'cross-site') return send(res, 403, { error: '无效请求' })
      try {
        const result = await getMap(path, new URL(req.url, 'http://localhost').searchParams)
        if (!result) return send(res, 400, { error: '地图范围无效' })
        if (result.copyright) return send(res, 200, result)
        res.writeHead(200, { 'Content-Type': result.mime, 'Cache-Control': 'private, no-store' })
        return res.end(result.bytes)
      } catch {
        return send(res, 502, { error: '谷歌地图暂不可用' })
      }
    }
    if (path === '/api/place' && req.method === 'GET') {
      const params = new URL(req.url, 'http://localhost').searchParams
      const day = get().days[params.get('date')]
      const stop = day?.stops?.find((p) => p.id === params.get('id'))
      if (!external(stop)) return send(res, 404, { error: '该地点不在行程中。' })
      if (shared && !shared.permit('place')) return send(res, 429, { error: '请稍后再试。' })
      return send(res, 200, await refreshPlace(stop, day.date))
    }
    if (path === '/api/trip' && req.method === 'GET') return send(res, 200, { ...get(), api })
    if (
      req.method !== 'POST' ||
      req.headers['content-type'] !== 'application/json' ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return send(res, 403, { error: '无效请求' })
    if (shared && !shared.permit(path.slice(5))) {
      res.setHeader('Retry-After', '60')
      return send(res, 429, { error: '操作较频繁，请一分钟后再试。' })
    }
    let raw = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 3000000) return send(res, 413, { error: '请求内容过大' })
    }
    const input = JSON.parse(raw),
      prev = get()
    if (path === '/api/plan' && input?.action === 'revise') {
      if (input.rev !== prev.rev)
        return send(res, 409, { error: '行程已更新，请确认最新内容后再修改。' })
      if (
        typeof input.date !== 'string' ||
        !Object.hasOwn(prev.days, input.date) ||
        typeof input.comment !== 'string' ||
        !input.comment.trim() ||
        input.comment.length > 600
      )
        return send(res, 400, { error: '请选择已有行程并填写修改要求。' })
      const day = prev.days[input.date]
      day.stops = await Promise.all(day.stops.map((p) => refreshPlace(p, day.date, false)))
      const result = await reviseDay(day, input.comment.trim(), prev)
      return send(res, result.error ? 422 : 200, result)
    }
    if (shared && path === '/api/plan' && (!validPlan(input) || raw.length > 100000))
      return send(res, 400, { error: '规划参数无效。' })
    if (shared && path === '/api/route' && (input.mode !== 'Transit' || raw.length > 300000))
      return send(res, 400, { error: '路线参数无效。' })
    if (path === '/api/plan') return send(res, 200, await planDay(input, prev))
    if (path === '/api/route') return send(res, 200, await route(input))
    if (input.rev !== prev.rev)
      return send(res, 409, {
        error: '另一台设备已修改行程，已载入最新版本，请重新操作。',
      })
    let next
    if (path === '/api/refresh') {
      if (!listId)
        return send(res, 503, { error: '请先在 .env 中设置 GOOGLE_MAPS_LIST_ID 并重启服务。' })
      if (syncing) return send(res, 429, { error: '正在刷新，请稍候。' })
      if (shared && !shared.charge('refresh'))
        return send(res, 429, { error: '今天的清单刷新次数已用完。' })
      syncing = true
      try {
        const places = await refresh(seed)
        next = {
          ...prev,
          places,
          synced: Date.now(),
          selected: prev.selected.filter(
            (id) => places.some((p) => p.id === id) || prev.custom?.some((p) => p.id === id),
          ),
        }
      } catch {
        return send(res, 502, {
          error: '谷歌地图没有返回完整清单，已保留上次的内容，请稍后再刷新。',
        })
      } finally {
        syncing = false
      }
    } else if (path === '/api/trip') {
      next = { ...prev }
      for (const key of ['edits', 'days', 'selected', 'visited', 'custom', 'prefs'])
        if (input[key] != null) next[key] = input[key]
      if (
        !Array.isArray(next.selected) ||
        !Array.isArray(next.visited) ||
        !Array.isArray(next.custom || []) ||
        typeof next.days !== 'object' ||
        typeof next.edits !== 'object'
      )
        throw Error('行程数据无效')
    } else return send(res, 404, { error: '找不到内容' })
    stripPlaces(next.days)
    delete next.rev
    const serialized = JSON.stringify(next)
    if (shared) {
      if (!validTrip(next) || Buffer.byteLength(serialized) > 1500000)
        return send(res, 400, { error: '行程数据无效或过大。' })
      if (!shared.charge('write')) return send(res, 429, { error: '今天的编辑次数已用完。' })
      snapshot()
    }
    const saved = db
      .prepare('UPDATE trip SET rev=rev+1,body=? WHERE id=1 AND rev=?')
      .run(serialized, prev.rev)
    if (!saved.changes) return send(res, 409, { error: '行程已变更，请刷新后重试。' })
    send(res, 200, { ...get(), api })
  } catch (e) {
    if (e instanceof PlaceError) return send(res, 422, { error: e.message })
    console.error(e.message)
    send(res, 400, { error: '操作失败，请检查设置后重试。' })
  }
})
app.listen(Number(PORT), HOST, () =>
  console.log('北海道行程助手已启动 http://' + HOST + ':' + app.address().port),
)
