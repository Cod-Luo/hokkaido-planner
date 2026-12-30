import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

// One budget across the whole trip, including concurrent browsers and restarts.
const daily = {
  ai: 200,
  route: 2000,
  maps: 30000,
  places: 100,
  details: 300,
  photos: 300,
  refresh: 120,
  write: 6000,
}
const perMinute = { plan: 3, route: 15, refresh: 2, trip: 40, place: 30 }
const jstDay = (now) => Math.floor((now + 9 * 3600000) / 86400000)
export function sharedStorage(file) {
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE IF NOT EXISTS usage (kind TEXT PRIMARY KEY, day INTEGER, used INTEGER);
    CREATE TABLE IF NOT EXISTS revisions (rev INTEGER PRIMARY KEY, saved INTEGER, body TEXT);
    CREATE TABLE IF NOT EXISTS daily_backup (day INTEGER PRIMARY KEY, rev INTEGER, body TEXT);
  `)
  const debit = db.prepare(`INSERT INTO usage VALUES (?, ?, 1)
    ON CONFLICT(kind) DO UPDATE SET day=excluded.day,
    used=CASE WHEN day<excluded.day THEN 1 ELSE used+1 END
    WHERE day<excluded.day OR (day=excluded.day AND used<?)`)
  const recent = new Map()
  return {
    charge(kind, now = Date.now()) {
      return !!daily[kind] && debit.run(kind, jstDay(now), daily[kind]).changes === 1
    },
    permit(action, now = Date.now()) {
      const times = (recent.get(action) || []).filter((t) => t > now - 60000)
      if (!Object.hasOwn(perMinute, action) || times.length >= perMinute[action]) return false
      times.push(now)
      recent.set(action, times)
      return true
    },
    backup({ rev, body }, now = Date.now()) {
      // Never write over the first saved copy for a given day or revision.
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('INSERT OR IGNORE INTO revisions VALUES (?,?,?)').run(rev, now, body)
        db.prepare('INSERT OR IGNORE INTO daily_backup VALUES (?,?,?)').run(jstDay(now), rev, body)
        db.exec(`DELETE FROM revisions WHERE rev NOT IN (SELECT rev FROM revisions ORDER BY rev DESC LIMIT 100);
                 DELETE FROM daily_backup WHERE day NOT IN (SELECT day FROM daily_backup ORDER BY day DESC LIMIT 30);
                 COMMIT`)
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    },
    close: () => db.close(),
  }
}

if (process.env.PUBLIC_TRIP === '1')
  mkdirSync(process.env.DATA_DIR || './data', { recursive: true, mode: 0o700 })
export const shared =
  process.env.PUBLIC_TRIP === '1'
    ? sharedStorage(resolve(process.env.DATA_DIR || './data', 'trip-history.sqlite'))
    : null

const list = (v, n, check) => Array.isArray(v) && v.length <= n && v.every(check)
const text = (v, n = 256) => typeof v === 'string' && v.length <= n
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const id = (v) => text(v) && v.length > 0 && !Object.hasOwn(Object.prototype, v)
const point = (p) =>
  record(p) &&
  text(p.name) &&
  Number.isFinite(p.lat) &&
  Math.abs(p.lat) <= 90 &&
  Number.isFinite(p.lng) &&
  Math.abs(p.lng) <= 180
const place = (p) =>
  point(p) &&
  id(p.id) &&
  text(p.cat, 60) &&
  id(p.cat) &&
  text(p.region) &&
  text(p.note, 3000) &&
  (p.photo == null || Number.isInteger(p.photo)) &&
  (p.minutes == null || (Number.isInteger(p.minutes) && p.minutes >= 5 && p.minutes <= 480))
const storedPlace = (p) => {
  if (!/^gp:[A-Za-z0-9_-]{5,240}$/.test(p?.id)) return place(p)
  return text(p.lookup, 80) && p.lookup.length > 0 && place({ ...p, lat: 0, lng: 0 })
}
const clock = (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
const date = (d) =>
  typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d))
const stop = (p) =>
  storedPlace(p) &&
  clock(p.arrival) &&
  clock(p.depart) &&
  Number.isInteger(p.minutes) &&
  Number.isFinite(p.travel) &&
  text(p.via) &&
  (!p.guide || (record(p.guide) && ['highlight', 'activity', 'timing'].every((k) => text(p.guide[k]))))

export function validPlan(v) {
  return (
    record(v) &&
    date(v.date) &&
    clock(v.start) &&
    point(v.origin) &&
    (v.finish == null || point(v.finish)) &&
    text(v.request ?? '', 600) &&
    typeof (v.outside ?? false) === 'boolean' &&
    ['only', 'mix'].includes(v.strategy) &&
    ['Balanced', 'Relaxed', 'Packed'].includes(v.pace) &&
    list(v.ids, 20, id) &&
    list(v.retained ?? [], 20, place) &&
    list(v.exclude ?? [], 500, id)
  )
}

export function validTrip(trip) {
  return (
    list(trip.selected, 20, id) &&
    list(trip.visited, 2000, id) &&
    list(trip.custom ?? [], 150, place) &&
    record(trip.edits) &&
    Object.entries(trip.edits).every(([k, v]) => id(k) && text(v, 3000)) &&
    record(trip.days) &&
    Object.entries(trip.days).every(
      ([key, d]) =>
        validPlan(d) &&
        key === d.date &&
        clock(d.ended) &&
        clock(d.end) &&
        text(d.mode) &&
        Number.isFinite(d.over) &&
        Number.isFinite(d.lastLeg) &&
        text(d.finishVia ?? '') &&
        list(d.stops, 20, stop) &&
        list(d.history ?? [], 500, storedPlace) &&
        list(d.line ?? [], 10000, (p) => list(p, 2, Number.isFinite) && p.length === 2),
    )
  )
}
