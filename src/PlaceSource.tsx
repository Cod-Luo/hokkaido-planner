import { type Place, type Stop, maps } from './util'

const clock = (m: number) =>
  String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')

export function PlaceSource({ place, photoOnly = false }: { place: Place; photoOnly?: boolean }) {
  const info = place.info
  if (!info) return null
  const { rating, count, hours, detour, maxYen, credits = [], authors = [] } = info
  const stop = place as Stop
  const [h, m] = (stop.arrival || '').split(':').map(Number)
  const at = h * 60 + m
  const interval = hours.windows.find(([start, end]) => start <= at && at + stop.minutes <= end)
  const byline = [...credits, ...authors]
  return (
    <div className="placeSource">
      {!photoOnly && (
        <>
          <div className="placeFacts">
            {!!rating && (
              <strong>
                ★ {rating.toFixed(1)}
                {count ? '（' + count.toLocaleString('zh-CN') + ' 条评价）' : ''}
              </strong>
            )}
            {detour != null && <span>{detour ? '额外路程约 ' + detour + ' 分钟' : '顺路停靠'}</span>}
            {!!maxYen && <span>人均约 ¥{maxYen.toLocaleString('zh-CN')} 以内</span>}
          </div>
          <div>
            {interval
              ? (hours.current ? '当日营业' : '常规营业时间') +
                ' ' +
                clock(interval[0]) +
                '–' +
                clock(interval[1])
              : '当前时段的营业信息待确认'}
          </div>
        </>
      )}
      <div className="placeByline">
        <a href={maps(place)} target="_blank" rel="noreferrer">
          <img src="/google-maps.svg" alt="Google Maps" />
        </a>
        {byline.map(({ name, url }, i) =>
          url?.startsWith('https://') ? (
            <a key={i} href={url} target="_blank" rel="noreferrer">
              {name}
            </a>
          ) : (
            <span key={i}>{name}</span>
          ),
        )}
      </div>
    </div>
  )
}
