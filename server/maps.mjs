// Anonymous, read-only compatibility adapter. Accept only a complete list.
export const original = process.env.GOOGLE_MAPS_LIST_URL || ''
export const key = process.env.GOOGLE_MAPS_LIST_ID || ''
const categories =
  'Cafés,Cafés,Cafés,Cafés,Cafés,Food,Food,Food,Food,Food,Activities,Sights,Sights,Sights,Nature,Sights,Cafés,Food,Activities,Cafés,Nature,Food,Food,Cafés,Food,Sights,Cafés,Activities,Activities,Activities,Activities,Nature,Activities,Sights,Sights,Sights,Shopping,Sights,Sights,Sights,Sights,Shopping,Nature,Activities'.split(
    ',',
  )
const regions = {
  25: 'Otaru',
  26: 'Otaru',
  27: 'Otaru',
  28: 'Shiretoko',
  29: 'Jozankei',
  43: 'Otaru',
  44: 'Lake Toya',
  11: 'Ishikari',
}
const photos = { 39: 0, 40: 1, 38: 2, 23: 3, 16: 4, 15: 5, 32: 6, 21: 8, 12: 9, 36: 10 }
const order = [39, 40, 38, 23, 32, 36, 15, 14, 16, 12, 21]
export function parseList(raw, seed = []) {
  const list = JSON.parse(raw.replace(/^\)\]\}'\s*/, ''))[0]
  const items = list?.[8]
  if (!Array.isArray(items) || !items.length || items.length !== list[12] || items.length > 1000)
    throw Error('Partial list')
  const result = items.map((p, i) => {
    const [, , lat, lng] = p[1][5],
      name = p[2],
      note = p[3] || ''
    if (
      !name ||
      typeof name !== 'string' ||
      typeof note !== 'string' ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    )
      throw Error('Invalid place')
    const id = (p[1][6] || [lat, lng]).join('_'),
      old = seed.find((s) => s.id === id)
    const no = seed.length ? 0 : i + 1
    const cat =
      old?.cat ||
      categories[no - 1] ||
      (/coffee|cake|咖啡|dessert/i.test(name + note)
        ? 'Cafés'
        : /ramen|restaurant|寿司|sushi|拉面|curry/i.test(name + note)
          ? 'Food'
          : /park|公园|lake/i.test(name)
            ? 'Nature'
            : 'Sights')
    const region =
      old?.region ||
      regions[no] ||
      (no
        ? 'Sapporo'
        : Math.abs(lat - 43.06) < 0.16 && Math.abs(lng - 141.35) < 0.18
          ? 'Sapporo'
          : 'Hokkaido')
    const rank = old?.rank ?? (order.includes(no) ? order.indexOf(no) : no ? no + 20 : 10)
    return { id, name, note, lat, lng, region, cat, rank, photo: old?.photo ?? photos[no] }
  })
  if (new Set(result.map((x) => x.id)).size !== result.length) throw Error('Duplicate IDs')
  return result.sort((a, b) => a.rank - b.rank)
}
export async function refresh(seed) {
  const url =
    'https://www.google.com/maps/preview/entitylist/getlist?hl=en&gl=us&pb=!1m4!1s' +
    encodeURIComponent(key) +
    '!2e1!3m1!1e1!2e2!3e2!4i1000'
  const response = await fetch(url, { signal: AbortSignal.timeout(16000), redirect: 'error' })
  if (!response.ok) throw Error('List is unavailable')
  return parseList(await response.text(), seed)
}
