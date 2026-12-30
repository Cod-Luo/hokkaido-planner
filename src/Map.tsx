import { useRef, useEffect, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  Layers,
  LocateFixed,
  Maximize,
  Plus,
  Minus,
  MapPin,
  ChevronDown,
  Flag,
  Check,
} from 'lucide-react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { type Point, type Place, type Day, cats, photoFor } from './util'
import { japaneseName, mapName } from './mapLabels.mjs'
import { addGoogleMap } from './GoogleLayer'
type Props = {
  google: boolean
  places: Place[]
  active?: Place
  selected: string[]
  visited: string[]
  onOpen: (p: Place) => void
  onLocate: () => void
  gps?: Point
  day?: Day
  focus?: Point
  pick?: string
  onPick: (p: Point) => void
  region: string
  onRegion: (r: string) => void
  regions: string[]
  hover: string
  filterKey: string
}
const city: [number, number] = [43.062, 141.3516]
export default function MapView(props: Props) {
  const node = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    latest = useRef(props)
  latest.current = props
  const [style, setStyle] = useState(props.google ? 'google' : 'osm'),
    [layers, setLayers] = useState(false),
    [failed, setFailed] = useState(false),
    [problem, setProblem] = useState(false)
  useEffect(() => {
    const m = (map.current = L.map(node.current!, {
      zoomControl: false,
      attributionControl: true,
      zoomSnap: 0.25,
      zoomDelta: 0.75,
      minZoom: 6,
      maxZoom: 18,
      preferCanvas: true,
    }).setView(city, 14.25))
    m.attributionControl.setPrefix(false)
    m.on('click', (e) => {
      setLayers(false)
      if (latest.current.pick)
        latest.current.onPick({ name: 'Map pin', lat: e.latlng.lat, lng: e.latlng.lng })
    })
    const observer = new ResizeObserver(() => m.invalidateSize({ debounceMoveend: true }))
    observer.observe(node.current!)
    return () => {
      observer.disconnect()
      m.remove()
      map.current = null
    }
  }, [])
  useEffect(() => {
    const m = map.current!
    let errors = 0,
      loaded = false
    setProblem(false)
    if (style === 'google') {
      return addGoogleMap(m, () => {
        setFailed(true)
        setStyle('osm')
      })
    }
    const alt = style === 'gsi'
    const layer = L.tileLayer(
      alt
        ? 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png'
        : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        maxZoom: 18,
        className: alt ? 'gsi' : 'osm',
        attribution: alt
          ? '<a href="https://maps.gsi.go.jp/development/ichiran.html">日本国土地理院</a>'
          : '© <a href="https://www.openstreetmap.org/copyright">开放街图贡献者</a>',
      },
    ).addTo(m)
    layer
      .on('tileerror', () => {
        if (++errors > 5 && !loaded) setProblem(true)
      })
      .on('tileload', () => {
        loaded = true
        setProblem(false)
      })
    return () => {
      layer.remove()
    }
  }, [style])
  useEffect(() => {
    if (!failed) return
    const t = setTimeout(() => setFailed(false), 5000)
    return () => clearTimeout(t)
  }, [failed])
  function fit(all: Point[], padding = 55) {
    if (!all.length) return
    map.current!.fitBounds(L.latLngBounds(all.map((p) => [p.lat, p.lng] as [number, number])), {
      padding: [padding, padding],
      maxZoom: 15,
      animate: false,
    })
  }
  const { focus, active, region, gps, places, selected, visited, hover } = props
  const day =
    style !== 'google' && props.day?.stops.some((p) => p.id.startsWith('gp:')) ? undefined : props.day
  useEffect(() => {
    if (day) fit([day.origin, ...day.stops, ...(day.finish ? [day.finish] : [])])
    else if (region === 'Sapporo') map.current!.setView(city, 14.25)
    else fit(region === 'All Hokkaido' ? places : places.filter((p) => p.region === region))
  }, [region, day])
  useEffect(() => {
    if (!day && props.filterKey && places.length > 0) {
      const near = places.filter((p) => p.region === region)
      if (places.length < 6 || !near.length) fit(places)
      else fit(near)
    }
  }, [props.filterKey])
  useEffect(() => {
    if (focus && !(active?.info && style !== 'google'))
      map.current!.setView(
        [focus.lat, focus.lng],
        Math.max(active && !day ? 17 : 14, map.current!.getZoom()),
        {
          animate: false,
        },
      )
  }, [focus])
  useEffect(() => {
    const m = map.current!,
      group = L.layerGroup().addTo(m)
    function draw() {
      group.clearLayers()
      const isRoute = day && day.stops.length > 0
      if (isRoute) {
        const points = [day.origin, ...day.stops, ...(day.finish ? [day.finish] : [])]
        const line = day.line?.length ? day.line : points.map((x) => [x.lat, x.lng])
        L.polyline(line as L.LatLngTuple[], { weight: 8, color: 'white', opacity: 0.9 }).addTo(group)
        L.polyline(line as L.LatLngTuple[], {
          weight: 4.5,
          color: '#275ce7',
          dashArray: day.line?.length ? undefined : '7 9',
        }).addTo(group)
        for (const [i, p] of [day.origin, day.finish].entries())
          if (p)
            L.marker([p.lat, p.lng], {
              title: i ? 'Destination' : 'Start',
              icon: L.divIcon({
                html: i ? renderToStaticMarkup(<Flag size={15} />) : 'S',
                className: 'endpoint',
                iconSize: [28, 28],
              }),
            }).addTo(group)
      }
      const entries = isRoute ? day.stops : places
      const marked = (p: Place) => p.id === active?.id || p.id === hover
      const priority = (p: Place) => (marked(p) ? 4 : selected.includes(p.id) ? 3 : 0)
      const used: { pt: L.Point; group: Place[] }[] = []
      for (const p of [...entries].sort((a, b) => priority(b) - priority(a))) {
        const pt = m.latLngToLayerPoint([p.lat, p.lng])
        const near =
          !isRoute &&
          m.getZoom() < 17 &&
          used.find((x) => x.pt.distanceTo(pt) < (m.getZoom() < 12 ? 44 : 54))
        if (near) near.group.push(p)
        else used.push({ pt, group: [p] })
      }
      const size = m.getSize()
      const measure = document.createElement('canvas').getContext('2d')!
      const englishFont = '600 13px -apple-system, BlinkMacSystemFont, sans-serif'
      const localFont = '500 11px "Hiragino Sans", "Noto Sans JP", sans-serif'
      const positions = used.map((x) => m.layerPointToContainerPoint(x.pt))
      const blocked = positions.map(({ x, y }) => ({
        left: x - 24,
        right: x + 24,
        top: y - 47,
        bottom: y + 5,
      }))
      // The detail sheet hides most controls on phones, freeing room for longer labels.
      const frame = m.getContainer().getBoundingClientRect()
      const controls = m.getContainer().parentElement?.querySelectorAll('.region, .layers, .tools')
      controls?.forEach((control) => {
        const rect = control.getBoundingClientRect()
        if (rect.width && rect.height)
          blocked.push({
            left: rect.left - frame.left - 6,
            right: rect.right - frame.left + 6,
            top: rect.top - frame.top - 6,
            bottom: rect.bottom - frame.top + 6,
          })
      })
      const names = m.getZoom() >= 12 && !isRoute
      for (const [i, { group: cluster }] of used.entries()) {
        const p = cluster[0],
          num = cluster.length,
          checked = selected.includes(p.id),
          lit = marked(p)
        const [Icon, color] = cats[p.cat] || [MapPin, '#275ce7']
        const src = photoFor(p)
        const picture =
          !!src &&
          !isRoute &&
          num === 1 &&
          (lit || (m.getZoom() >= 12 && (p.cat === 'Sights' || p.cat === 'Nature' || m.getZoom() >= 15)))
        const title = mapName(p.name)
        const local = japaneseName(p)
        const description = [title, local, num > 1 ? num + ' nearby places' : '']
          .filter(Boolean)
          .join(' · ')
        const tint = isRoute || checked ? '#2859df' : visited.includes(p.id) ? '#75849b' : color
        const countOnly = num > 1 && !isRoute
        const html = renderToStaticMarkup(
          <span
            className={
              'placePin ' +
              (picture ? 'picture ' : countOnly ? 'count ' : 'category ') +
              (lit ? 'highlight ' : '') +
              (checked ? 'checked ' : '') +
              (isRoute ? 'routePin' : '')
            }
            style={{ '--tint': tint } as React.CSSProperties}
          >
            {picture ? (
              <img src={src} alt="" loading="lazy" />
            ) : countOnly ? (
              num
            ) : isRoute ? (
              entries.indexOf(p) + 1
            ) : checked ? (
              <Check size={18} strokeWidth={3} />
            ) : (
              <Icon size={17} strokeWidth={2.4} />
            )}
            {picture && checked && (
              <b className="pinTick">
                <Check size={13} strokeWidth={3} />
              </b>
            )}
          </span>,
        )
        const pin = L.marker([p.lat, p.lng], {
          title: description,
          icon: L.divIcon({
            className: 'mapicon',
            html,
            iconSize: [44, 44],
            iconAnchor: [22, isRoute ? 22 : 44],
          }),
          zIndexOffset: lit ? 3000 : checked ? 1500 : 0,
        }).addTo(group)
        pin.getElement()?.setAttribute('aria-label', description)
        const { x, y } = positions[i]
        let placed = false
        if (names && !countOnly && (picture || checked || lit || m.getZoom() >= 14)) {
          const bilingual = local && num === 1 && (lit || m.getZoom() >= 15)
          measure.font = englishFont
          const primaryWidth = measure.measureText(title).width
          measure.font = localFont
          const localWidth = bilingual ? measure.measureText(local).width : 0
          const d = picture ? 30 : 23
          // Keep the primary label if only one line fits near another pin or the map edge.
          placement: for (const withLocal of bilingual ? [true, false] : [false]) {
            const w = Math.ceil(Math.max(primaryWidth, withLocal ? localWidth : 0)) + 10
            const height = withLocal ? 34 : 20
            for (const side of x > size.x * 0.52 ? [-1, 1] : [1, -1]) {
              const left = side === 1 ? x + d : x - w - d,
                top = y - 22 - height / 2
              const right = left + w,
                bottom = top + height
              if (
                left < 7 ||
                right > size.x - 7 ||
                top < 10 ||
                bottom > size.y - 42 ||
                blocked.some((b) => left < b.right && right > b.left && top < b.bottom && bottom > b.top)
              )
                continue
              const label = document.createElement('span')
              label.className = 'pinName'
              label.textContent = title
              if (withLocal) {
                const secondary = document.createElement('span')
                secondary.lang = 'ja'
                secondary.textContent = local
                label.append(secondary)
              }
              label.style.top = top - y + 44 + 'px'
              label.style.textAlign = side === 1 ? 'left' : 'right'
              label.style.left = left - x + 22 + 'px'
              label.style.width = w + 'px'
              pin.getElement()?.append(label)
              blocked.push({ left, right, top, bottom })
              placed = true
              break placement
            }
          }
        }
        if (!placed || num > 1) {
          const label = document.createElement('span')
          label.textContent = description
          pin.bindTooltip(label, { direction: 'top', offset: [0, isRoute ? -20 : -46], opacity: 1 })
        }
        pin.on('click', () => {
          if (latest.current.pick) latest.current.onPick(p)
          else if (num > 1) m.setView([p.lat, p.lng], Math.min(18, m.getZoom() + 2))
          else latest.current.onOpen(p)
        })
      }
      if (gps)
        L.marker([gps.lat, gps.lng], {
          title: 'My location',
          icon: L.divIcon({ className: 'gps', iconSize: [18, 18] }),
        }).addTo(group)
    }
    draw()
    m.on('moveend', draw)
    return () => {
      m.off('moveend', draw)
      group.remove()
    }
  }, [places, day, selected, visited, gps, active, hover])
  return (
    <section className={'map ' + (props.pick ? 'picking' : '')}>
      <div lang="en" ref={node} className={'tiles ' + (style === 'google' ? 'googleTiles' : '')} />
      {style === 'google' && <img className="googleCredit" src="/google-maps.svg" alt="Google Maps" />}
      {!day && !props.pick && (
        <label className="region floating">
          <MapPin size={18} color="#2a5be1" />
          <select aria-label="地图区域" value={region} onChange={(e) => props.onRegion(e.target.value)}>
            {props.regions.map((r) => (
              <option lang="en" key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <ChevronDown size={16} />
        </label>
      )}
      <button
        aria-label="切换底图"
        aria-expanded={layers}
        className="floating layers"
        title="切换底图"
        onClick={() => setLayers(!layers)}
      >
        <Layers />
      </button>
      {layers && (
        <div className="mapStyles floating">
          {Object.entries({ google: '谷歌地图', osm: '开放街图', gsi: '日本地理院' }).map(
            ([key, name]) => (
              <button
                key={key}
                aria-pressed={style === key}
                onClick={() => {
                  setProblem(false)
                  setStyle(key)
                  setFailed(false)
                  setLayers(false)
                }}
              >
                {name}
                {style === key && <Check size={16} />}
              </button>
            ),
          )}
        </div>
      )}
      {(problem || failed) && !layers && (
        <button
          className="tileError"
          onClick={() => {
            setFailed(false)
            setLayers(true)
          }}
        >
          {problem ? '底图加载失败，点此切换' : '谷歌地图暂不可用，已切换至开放街图'}
        </button>
      )}
      <div className="tools">
        <button
          title="显示全部地点"
          onClick={() =>
            fit(day ? [day.origin, ...day.stops, ...(day.finish ? [day.finish] : [])] : places)
          }
        >
          <Maximize />
        </button>
        <button title="我的位置" onClick={props.onLocate}>
          <LocateFixed color="#285bea" />
        </button>
        <div>
          <button title="放大" onClick={() => map.current?.zoomIn()}>
            <Plus />
          </button>
          <button title="缩小" onClick={() => map.current?.zoomOut()}>
            <Minus />
          </button>
        </div>
      </div>
    </section>
  )
}
