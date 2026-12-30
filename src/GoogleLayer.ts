import L from 'leaflet'

function load(path: string, signal: AbortSignal) {
  return fetch('/api/map/' + path, {
    headers: { Authorization: 'Bearer ' + (localStorage.getItem('snow-key') || '') },
    signal,
  }).then((res) => {
    if (!res.ok) throw Error('无法加载谷歌地图')
    return res
  })
}

class GoogleRoadmap extends L.GridLayer {
  private requests = new WeakMap<HTMLElement, AbortController>()
  constructor() {
    super({ maxZoom: 18, updateWhenIdle: true, keepBuffer: 1 })
    this.on('tileunload', ({ tile }: L.TileEvent) => {
      this.requests.get(tile)?.abort()
      URL.revokeObjectURL((tile as HTMLImageElement).src)
    })
  }
  protected createTile({ x, y, z }: L.Coords, done: L.DoneCallback) {
    const image = document.createElement('img')
    image.alt = ''
    image.decoding = 'async'
    const controller = new AbortController()
    this.requests.set(image, controller)
    const signal = controller.signal
    load(z + '/' + x + '/' + y, signal)
      .then((r) => r.blob())
      .then((blob) => {
        if (signal.aborted) return
        image.onload = () => {
          if (!signal.aborted) done(undefined, image)
        }
        image.onerror = () => {
          if (!signal.aborted) done(new Error('地图图片不可用'), image)
        }
        image.src = URL.createObjectURL(blob)
      })
      .catch((e) => {
        if (!signal.aborted) done(e, image)
      })
    return image
  }
}

export function addGoogleMap(map: L.Map, onFailure: () => void) {
  let request: AbortController | undefined
  let attribution = ''
  const layer = new GoogleRoadmap()
  const refreshCredit = async () => {
    if (map.getSize().y < 1 || map.getSize().x < 1) return
    request?.abort()
    const bounds = map.getBounds()
    const query = new URLSearchParams({
      zoom: String(Math.round(map.getZoom())),
      north: String(bounds.getNorth()),
      south: String(bounds.getSouth()),
      west: String(bounds.getNorthWest().wrap().lng),
      east: String(bounds.getSouthEast().wrap().lng),
    })
    request = new AbortController()
    const { signal } = request
    try {
      const result = await (await load('viewport?' + query, signal)).json()
      if (signal.aborted) return
      const el = document.createElement('span')
      el.textContent = result.copyright
      if (attribution) map.attributionControl.removeAttribution(attribution)
      attribution = el.innerHTML
      map.attributionControl.addAttribution(attribution)
    } catch {
      if (!signal.aborted) onFailure()
    }
  }
  layer.on('tileerror', onFailure).addTo(map)
  map.on('moveend', refreshCredit)
  refreshCredit()
  return () => {
    map.off('moveend', refreshCredit)
    request?.abort()
    layer.off('tileerror', onFailure)
    layer.remove()
    if (attribution) map.attributionControl.removeAttribution(attribution)
  }
}
