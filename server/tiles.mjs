// Google Map Tiles API. Share only the provider session across views, never a user key or tile cache.
const style = (featureType, elementType, color) => ({
  featureType,
  elementType,
  stylers: [color === 'off' ? { visibility: 'off' } : { color }],
})
const settings = {
  mapType: 'roadmap',
  language: 'en-US',
  region: 'JP',
  scale: 'scaleFactor2x',
  highDpi: true,
  styles: [
    style('poi.business', 'all', 'off'),
    style('poi', 'labels.icon', 'off'),
    style('landscape.man_made', 'geometry.fill', '#eef1f5'),
    style('landscape.natural', 'geometry.fill', '#e6f2e7'),
    style('poi.park', 'geometry.fill', '#c4e8ce'),
    style('water', 'geometry.fill', '#aedaf7'),
    style('road.arterial', 'geometry.fill', '#ffffff'),
    style('road.highway', 'geometry.fill', '#ffe5b3'),
    style('road.local', 'geometry.fill', '#ffffff'),
    style('road', 'labels.text.fill', '#71829a'),
    style('road.local', 'labels', 'off'),
    style('transit.line', 'geometry', '#c0ccda'),
    style('transit.station.bus', 'labels', 'off'),
    style('transit.station.rail', 'labels.text', 'off'),
    style('road', 'labels.icon', 'off'),
    style('poi.park', 'labels.text.fill', '#43845c'),
  ],
}
export function googleTiles(key) {
  let session,
    pending,
    retryAt = 0
  async function request(path, params = {}, body) {
    const url = new URL(path, 'https://tile.googleapis.com')
    url.search = new URLSearchParams({ ...params, key })
    const res = await fetch(url, {
      ...(body
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(9500),
    })
    if (!res.ok) {
      if (res.status === 403 || res.status === 429) retryAt = Date.now() + 60000
      const code = (await res.json().catch(() => null))?.error?.status
      throw Error('Google Maps ' + res.status + ' ' + (code || ''))
    }
    return res
  }
  async function start() {
    const result = await (await request('/v1/createSession', {}, settings)).json()
    if (!result.session) throw Error('No Google Maps session')
    session = result
    return result
  }
  return async function getMap(path, query) {
    const tile = /^\/api\/map\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})$/.exec(path)
    const viewport = path === '/api/map/viewport'
    if (!viewport && !tile) return null
    const z = Number(viewport ? query.get('zoom') : tile[1])
    if (!Number.isInteger(z) || z < 6 || z > 18) return null
    const params = {}
    if (viewport) {
      for (const field of ['north', 'south', 'east', 'west']) {
        const value = Number(query.get(field))
        if (
          !query.has(field) ||
          !Number.isFinite(value) ||
          Math.abs(value) > (['east', 'west'].includes(field) ? 180 : 85.052)
        )
          return null
        params[field] = value
      }
      if (params.north <= params.south) return null
      params.zoom = z
    } else if (+tile[2] >= 2 ** z || +tile[3] >= 2 ** z) return null
    if (!key || Date.now() < retryAt) throw Error('Google Maps unavailable')
    if (!session || Number(session.expiry) * 1000 < Date.now() + 60000) {
      pending ??= start().finally(() => {
        pending = undefined
      })
      await pending
    }
    if (viewport) {
      const res = await request('/tile/v1/viewport', { ...params, session: session.session })
      const { copyright } = await res.json()
      if (!copyright) throw Error('Missing Google Maps attribution')
      return { copyright }
    }
    const res = await request('/v1/2dtiles/' + z + '/' + tile[2] + '/' + tile[3], {
      session: session.session,
    })
    const mime = res.headers.get('content-type')?.split(';')[0]
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime))
      throw Error('Unavailable Google Maps tile')
    return { mime, bytes: Buffer.from(await res.arrayBuffer()) }
  }
}
