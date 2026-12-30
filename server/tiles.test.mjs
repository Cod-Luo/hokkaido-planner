import test from 'node:test'
import assert from 'node:assert/strict'
import { googleTiles } from './tiles.mjs'

test('底图只接受有效图块和地图范围', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('Unexpected request')
  })
  const read = googleTiles('test')
  for (const path of [
    '/api/map/14/-1/2',
    '/api/map/8/256/0',
    '/api/map/5/1/1',
    '/api/map/viewport',
    '/api/map/18/1/2/extra',
  ]) {
    assert.equal(await read(path, new URLSearchParams()), null)
  }
  assert.equal(mock.mock.callCount(), 0)
})

test('同时加载的图块共用会话，客户端只接收图片及当前地图署名', async (t) => {
  let starts = 0
  const read = googleTiles('test')
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.origin, 'https://tile.googleapis.com')
    if (url.pathname === '/v1/createSession') {
      starts++
      const config = JSON.parse(options.body)
      assert.equal(config.language, 'en-US')
      assert.equal(config.region, 'JP')
      assert.equal(config.mapType, 'roadmap')
      const hiddenLabels = config.styles
        .filter((s) => s.elementType === 'labels' && s.stylers.some((v) => v.visibility === 'off'))
        .map((s) => s.featureType)
      assert.ok(hiddenLabels.includes('poi'))
      assert.ok(hiddenLabels.includes('road.local'))
      assert.ok(hiddenLabels.includes('transit.station.bus'))
      assert.ok(!hiddenLabels.includes('transit.station.rail'))
      return Response.json({ session: 'session-id', expiry: Date.now() / 1000 + 3600 })
    }
    assert.equal(url.searchParams.get('session'), 'session-id')
    if (url.pathname === '/tile/v1/viewport')
      return Response.json({ copyright: '地图数据', session: 'session-id' })
    return new Response('bytes', { headers: { 'Content-Type': 'image/png' } })
  })
  const [tile, info] = await Promise.all([
    read('/api/map/14/14625/6016'),
    read(
      '/api/map/viewport',
      new URLSearchParams({ zoom: 14, north: 44, south: 43, west: 141, east: 142 }),
    ),
  ])
  assert.equal(starts, 1)
  assert.deepEqual(info, { copyright: '地图数据' })
  assert.deepEqual(tile, { mime: 'image/png', bytes: Buffer.from('bytes') })
})
