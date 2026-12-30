import { PlaceSource } from './PlaceSource'
import { useState } from 'react'
import {
  Footprints,
  BusFront,
  TrainFront,
  Navigation,
  CableCar,
  Car,
  ArrowRight,
  Maximize2,
} from 'lucide-react'
import { localJourney } from '../server/journey.mjs'
import { type Day, type Place, type Point, type Step, cn, short, photoFor, leadFor, zh } from './util'

function bearing(from: Point, to: Point) {
  const east = (to.lng - from.lng) * Math.cos((from.lat * Math.PI) / 180)
  const angle = Math.atan2(east, to.lat - from.lat)
  return ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][
    (Math.round((angle * 4) / Math.PI) + 8) % 8
  ]
}

function Arrival({
  from,
  to,
  minutes,
  mode,
  steps,
}: {
  from: Point
  to: Point
  minutes: number
  mode: string
  steps?: Step[]
}) {
  if (!Number.isFinite(from.lat) || !Number.isFinite(to.lat))
    return <section className="journey">交通约 {minutes} 分钟</section>
  const live = !!steps?.length
  const suggestion = live ? null : localJourney(from, to, mode)
  const duration = suggestion?.minutes ?? minutes
  const parts: Step[] = live ? steps! : (suggestion?.steps ?? [])
  const walkOnly = parts.length > 0 && parts.every((s) => s.kind === 'walk')
  const ride = parts.find((s) => s.kind !== 'walk')
  const Icon = walkOnly
    ? Footprints
    : ride?.kind === 'bus'
      ? BusFront
      : ride
        ? TrainFront
        : mode === 'Transit'
          ? Navigation
          : Car
  const travelmode = walkOnly || mode === 'Walk' ? 'walking' : mode === 'Transit' ? 'transit' : 'driving'
  const query = new URLSearchParams({
    api: '1',
    origin: from.lat + ',' + from.lng,
    destination: to.lat + ',' + to.lng,
    travelmode,
  })
  if (!duration && !parts.length) return null
  return (
    <section className="journey" aria-label={cn(from.name) + '到' + cn(to.name)}>
      <div className="journeyHead">
        <Icon size={17} aria-hidden />
        <strong>
          {walkOnly ? '步行' : ride ? (live ? '乘车路线' : '建议路线') : cn(mode)}
          {duration > 0 && ' · ' + (live ? '' : '约 ') + duration + ' 分钟'}
        </strong>
        <a href={'https://www.google.com/maps/dir/?' + query} target="_blank" rel="noreferrer">
          导航 <Navigation size={13} />
        </a>
      </div>
      {parts.length ? (
        <ol>
          {parts.map((s, i) => {
            const Symbol =
              s.kind === 'walk'
                ? Footprints
                : s.kind === 'bus'
                  ? BusFront
                  : s.kind === 'cable'
                    ? CableCar
                    : TrainFront
            const dest = s.to || cn(to.name)
            return (
              <li key={i}>
                {parts.length > 1 && <Symbol size={15} aria-hidden />}
                <span>
                  {s.kind === 'walk' ? (
                    <>
                      {walkOnly ? '从' + cn(from.name) + '往' + bearing(from, to) + '方向' : ''}
                      步行
                      {!walkOnly && s.minutes ? '约 ' + s.minutes + ' 分钟' : ''}
                      {s.meters ? '（' + s.meters + ' 米）' : ''}到<strong>{dest}</strong>。
                    </>
                  ) : (
                    <>
                      在<strong>{s.from}</strong>
                      {parts.slice(0, i).some((step) => step.kind !== 'walk') ? '换乘' : '乘坐'}
                      <strong className="serviceName">{s.line}</strong>
                      {s.direction ? '（往' + s.direction + '方向）' : ''}，
                      {s.count ? '乘 ' + s.count + ' 站，' : ''}在<strong>{dest}</strong>下车。
                    </>
                  )}
                </span>
              </li>
            )
          })}
        </ol>
      ) : (
        <p>
          {cn(from.name)} 至 {cn(to.name)}，点「导航」查看
          {mode === 'Transit' ? '可用班次和换乘' : '具体路线'}。
        </p>
      )}
      {live && (
        <small>
          {[...new Set(parts.map((s) => s.agency).filter(Boolean))].join(' · ')}{' '}
          <img src="/google-maps.svg" alt="Google Maps" />
        </small>
      )}
    </section>
  )
}

function StopPhoto({ place, open }: { place: Place; open: () => void }) {
  const [failed, setFailed] = useState(false)
  const src = photoFor(place)
  if (!src || failed) return null
  return (
    <button className="storyPhoto" aria-label={'放大' + short(place) + '照片'} onClick={open}>
      <img
        loading="lazy"
        decoding="async"
        src={src}
        alt={short(place)}
        onError={() => setFailed(true)}
      />
      <span>
        <Maximize2 size={15} />
      </span>
    </button>
  )
}

export function TravelPost({
  day,
  edits,
  visited,
  show,
  viewPhoto,
  steps,
}: {
  day: Day
  edits: Record<string, string>
  visited: string[]
  show: (p: Place) => void
  viewPhoto: (p: Place) => void
  steps?: Step[][]
}) {
  const { origin, finish, stops } = day
  const start = stops[0]
  return (
    <article className="travelPost">
      <div className="postSummary">
        <strong>
          {day.start} <ArrowRight size={14} /> {day.ended}
        </strong>
        <span>{stops.length} 站</span>
        <span>从{cn(origin.name)}出发</span>
      </div>
      {!!day.over && <p className="warn">超时 {day.over} 分钟，可调整停留时间。</p>}
      {!!day.history?.length && (
        <p className="priorStops">已去过 · {day.history.map(short).join('、')}</p>
      )}
      {start && (
        <Arrival from={origin} to={start} minutes={start.travel} mode={day.mode} steps={steps?.[0]} />
      )}
      {stops.map((p, i) => {
        const next = stops[i + 1]
        const note = edits[p.id] ?? p.note
        const lead = leadFor(p)
        const detail = note && note !== short(p) ? zh({ ...p, note }) : ''
        const guide =
          p.guide && [p.guide.highlight, p.guide.activity, p.guide.timing].filter(Boolean).join('')
        return (
          <section className="postStop" key={p.id}>
            <h2>
              <button onClick={() => show(p)}>
                <span>{i + 1}.</span>
                {short(p)}
              </button>
            </h2>
            {!!p.wait && <div className="postTime">提前到达，可自由活动 {p.wait} 分钟</div>}
            <div className="postTime">
              {p.meal === 'lunch' ? '午餐 · ' : p.meal === 'dinner' ? '晚餐 · ' : ''}
              {p.arrival} – {p.depart}　·　停留 {p.minutes} 分钟{' '}
              {visited.includes(p.id) && <b>已去过</b>}
            </div>
            <p>{guide || lead + detail || cn(p.region) + ' · ' + cn(p.cat)}</p>
            {guide && edits[p.id] && detail && <p>我的备注 · {detail}</p>}
            <StopPhoto place={p} open={() => viewPhoto(p)} />
            <PlaceSource place={p} />
            {next && (
              <Arrival from={p} to={next} minutes={next.travel} mode={day.mode} steps={steps?.[i + 1]} />
            )}
          </section>
        )
      })}
      {finish && (
        <>
          <Arrival
            from={stops.at(-1) ?? origin}
            to={finish}
            minutes={day.lastLeg}
            mode={day.mode}
            steps={steps?.[stops.length]}
          />
          <strong className="postEnd">
            {day.ended}　抵达{cn(finish.name)}
          </strong>
        </>
      )}
    </article>
  )
}
