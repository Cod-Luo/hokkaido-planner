export const km = (a, b) => {
  const r = Math.PI / 180,
    x =
      Math.sin(((a.lat - b.lat) * r) / 2) ** 2 +
      Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((a.lng - b.lng) * r) / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(x)))
}

// Approximate station access points and minutes between selected hubs, not a timetable.
// Route references are listed in README.md. Only connect hubs on the same service.
const stations = {
  札幌站: [43.0684, 141.3508],
  大通站: [43.0605, 141.354],
  薄野站: [43.0554, 141.3533],
  中岛公园站: [43.0489, 141.354],
  北12条站: [43.0749, 141.3486],
  真驹内站: [42.9912, 141.3583],
  宫之泽站: [43.0899, 141.2772],
  圆山公园站: [43.0556, 141.3187],
  西18丁目站: [43.0576, 141.3307],
  西11丁目站: [43.0597, 141.3412],
  巴士中心前站: [43.0614, 141.3607],
  新札幌站: [43.0387, 141.4727],
  环状通东站: [43.0788, 141.3745],
  东区役所前站: [43.0794, 141.3648],
  丰水薄野站: [43.055, 141.3577],
  美园站: [43.0361, 141.3855],
  苗穗站: [43.0686, 141.3776],
  小樽站: [43.1976, 140.9938],
  南小樽站: [43.1852, 141.0075],
  钱函站: [43.1436, 141.1597],
  新千岁机场站: [42.7876, 141.6808],
}
const edges = new Map()
function connect(from, to, line, minutes, direction = '', kind = 'rail') {
  if (!edges.has(from)) edges.set(from, [])
  edges.get(from).push({ from, to, line, minutes, direction, kind })
}
function service(line, times, forward, backward, kind = 'rail') {
  const hubs = Object.entries(times)
  for (const [from, t] of hubs)
    for (const [to, u] of hubs)
      if (from !== to) connect(from, to, line, Math.abs(u - t), t < u ? forward : backward, kind)
}
service(
  '地铁南北线',
  { 北12条站: 0, 札幌站: 2, 大通站: 4, 薄野站: 6, 中岛公园站: 8, 真驹内站: 22 },
  '真驹内',
  '麻生',
)
service(
  '地铁东西线',
  {
    宫之泽站: 0,
    圆山公园站: 10,
    西18丁目站: 12,
    西11丁目站: 14,
    大通站: 16,
    巴士中心前站: 18,
    新札幌站: 36,
  },
  '新札幌',
  '宫之泽',
)
service(
  '地铁东丰线',
  { 环状通东站: 0, 东区役所前站: 2, 札幌站: 6, 大通站: 8, 丰水薄野站: 10, 美园站: 17 },
  '福住',
  '荣町',
)
service('JR 函馆本线普通列车', { 札幌站: 0, 钱函站: 26, 南小樽站: 44, 小樽站: 48 }, '小樽', '札幌')
service('JR 函馆本线普通列车', { 札幌站: 0, 苗穗站: 3 }, '', '')
service('JR 快速机场号', { 札幌站: 0, 新札幌站: 9, 新千岁机场站: 39 }, '新千岁机场', '札幌')
service('中央巴士 東69 或 東79', { 环状通东站: 0, モエレ沼公園東口: 28 }, '', '', 'bus')
service('中央巴士 真106', { 真驹内站: 0, すずらん公園東口: 35 }, '', '', 'bus')
service('JR 北海道巴士 开拓之村线', { 新札幌站: 0, 開拓の村: 20 }, '', '', 'bus')
service('中央巴士 天狗山线', { 小樽站: 0, 天狗山ロープウェイ: 17 }, '', '', 'bus')
service('札幌市电', { 薄野站: 0, ロープウェイ入口: 24 }, '山鼻9条', '山鼻9条', 'tram')
service('接驳巴士', { ロープウェイ入口: 0, 藻岩山山麓站: 5 }, '', '', 'bus')
service('藻岩山缆车', { 藻岩山山麓站: 0, 藻岩山中腹站: 5 }, '', '', 'cable')
service('迷你缆车', { 藻岩山中腹站: 0, 藻岩山山顶站: 2 }, '', '', 'cable')

const special = new Map([
  ['Moerenuma Park', ['モエレ沼公園東口', 12]],
  ['Historical Village of Hokkaido', ['開拓の村', 2]],
  ['Takino Suzuran Hillside Park', ['すずらん公園東口', 6]],
  ['Tenguyama Ropeway Base Station', ['天狗山ロープウェイ', 2]],
  ['Mt. Moiwa Summit Observation Deck', ['藻岩山山顶站', 2]],
  ['Sapporo Beer Museum', ['苗穗站', 10]],
  ['Sapporo Beer Garden', ['苗穗站', 10]],
])
const walk = (minutes, to = '') => ({ kind: 'walk', minutes, to })
const walkMinutes = (distance) => (distance < 0.06 ? 0 : Math.ceil(distance * 18))
function nearby(p) {
  const exact = special.get(p.name)
  if (exact) return [exact]
  return Object.entries(stations)
    .map(([name, [lat, lng]]) => [name, walkMinutes(km(p, { lat, lng }))])
    .filter(([, minutes]) => minutes <= 22)
}
export function localJourney(a, b, mode = 'Transit') {
  const distance = km(a, b)
  if (distance < 0.03) return { minutes: 0, steps: [] }
  if (mode === 'Walk' || (mode === 'Transit' && distance <= 1.1))
    return { minutes: Math.ceil(distance * 17), steps: [walk(Math.ceil(distance * 17))] }
  if (mode !== 'Transit') return null
  const ends = new Map(nearby(b))
  if (!ends.size) return null
  // Compare access walks and transfers as well as riding time. Prefer walking on short legs.
  const queue = nearby(a).map(([name, minutes]) => ({
    name,
    minutes,
    steps: minutes ? [walk(minutes, name)] : [],
  }))
  const visited = new Set()
  let best =
    distance <= 1.85
      ? { minutes: Math.ceil(distance * 17), steps: [walk(Math.ceil(distance * 17))] }
      : null
  while (queue.length) {
    queue.sort((x, y) => x.minutes - y.minutes)
    const cur = queue.shift()
    if (visited.has(cur.name)) continue
    visited.add(cur.name)
    const exit = ends.get(cur.name)
    if (exit !== undefined && cur.steps.some((s) => s.kind !== 'walk')) {
      const minutes = cur.minutes + exit
      if (!best || minutes < best.minutes)
        best = { minutes, steps: exit ? [...cur.steps, walk(exit)] : cur.steps }
    }
    for (const edge of edges.get(cur.name) || []) {
      if (visited.has(edge.to)) continue
      const buffer = edge.kind === 'bus' ? 12 : edge.line.startsWith('JR') ? 10 : 5
      queue.push({
        name: edge.to,
        minutes: cur.minutes + edge.minutes + buffer,
        steps: [...cur.steps, edge],
      })
    }
  }
  return best
}
