import React, { useState, useEffect, useRef, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import {
  type Point,
  type PlaceView,
  type Day,
  type Trip,
  type Form,
  type Stop,
  type Place,
  cats,
  cn,
  today,
  clock,
  zh,
  short,
  Thumb,
  photoFor,
  RednoteSearch,
  formatDate,
  toggle,
  api,
  maps,
} from './util'
import { currentPosition, cutoff, departure } from './planning.mjs'
import MapView from './Map'
import { PlaceSource } from './PlaceSource'
import { TravelPost } from './TravelPost'
import { japaneseName, mapName } from './mapLabels.mjs'
import {
  Map as MapIcon,
  CalendarDays,
  Clock3,
  Settings,
  Search,
  Check,
  RefreshCw,
  Plus,
  X,
  Sparkles,
  CloudCheck,
  MapPin,
  SlidersHorizontal,
  Navigation,
  GripVertical,
  ChevronUp,
  ChevronDown,
  LocateFixed,
  ExternalLink,
  LoaderCircle,
  Trash2,
  CheckCircle2,
  CalendarPlus,
  Pencil,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Maximize2,
} from 'lucide-react'
import '@fontsource-variable/manrope'
import './style.css'
const icon = (busy: boolean) => (busy ? <LoaderCircle className="spin" /> : <Sparkles size={20} />)
const getData = () => api('trip') as Promise<Trip>
const point = (p: Point) => ({ name: p.name, lat: p.lat, lng: p.lng })
const matchesPlace = (p: Place, query: string) =>
  [p.name, mapName(p.name), japaneseName(p), short(p), cn(p.region), p.note]
    .join(' ')
    .toLowerCase()
    .includes(query.toLowerCase().trim())
function App() {
  const [trip, setTrip] = useState<Trip>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(''),
    [notice, setNotice] = useState('')
  const [page, setPage] = useState('Explore'),
    [modal, setModal] = useState(''),
    [region, setRegion] = useState('Sapporo'),
    [search, setSearch] = useState(''),
    [cat, setCat] = useState('All'),
    [filter, setFilter] = useState('All places')
  const [peek, setPeek] = useState(false)
  const [gps, setGps] = useState<Point>(),
    [focus, setFocus] = useState<Point>(),
    [hover, setHover] = useState(''),
    [active, setActive] = useState<Place>(),
    [edit, setEdit] = useState(''),
    [date, setDate] = useState(today()),
    [time, setTime] = useState(clock()),
    [pick, setPick] = useState(''),
    [expanded, setExpanded] = useState(false)
  const [form, setForm] = useState<Omit<Form, 'origin' | 'mode' | 'end'> & { origin: Point | null }>({
    date,
    start: clock(),
    origin: null,
    strategy: 'mix',
    pace: 'Balanced',
    request: '',
    outside: false,
  })
  const [editingDay, setEditingDay] = useState(false)
  const [nextRequest, setNextRequest] = useState({ date: '', text: '' })
  const comment = nextRequest.date === date ? nextRequest.text : ''
  const schedule = useRef<HTMLElement>(null)
  const [postPhoto, setPostPhoto] = useState<Place>()
  const [liveRoute, setLiveRoute] = useState<{ key: string; steps: Day['directions'] }>()
  const [dragTo, setDragTo] = useState(-1)
  const [replan, setReplan] = useState(false),
    [draft, setDraft] = useState<Place>(),
    [placeQuery, setPlaceQuery] = useState('')
  const handleDrag = useRef<number | null>(null),
    touchStart = useRef(0),
    drag = useRef(-1),
    lock = useRef(false),
    timer = useRef<number>(0),
    gpsWatch = useRef<number>(-1)
  const toast = (m: string) => {
    setNotice(m)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setNotice(''), 4600)
  }
  useEffect(() => {
    getData()
      .then(setTrip)
      .catch((e) => setError(e.message))
    const t = setInterval(() => {
      setTime(clock())
      if (!document.hidden && !lock.current)
        getData()
          .then((d) => !lock.current && setTrip((old) => (!old || d.rev > old.rev ? d : old)))
          .catch(() => {})
    }, 15000)
    return () => {
      clearInterval(t)
      if (gpsWatch.current >= 0) navigator.geolocation.clearWatch(gpsWatch.current)
    }
  }, [])
  const all = useMemo(
    () =>
      trip
        ? [...(trip.custom || []), ...trip.places].map((p) => ({
            ...p,
            note: trip.edits[p.id] ?? p.note,
          }))
        : [],
    [trip],
  )
  const visible = useMemo(
    () =>
      all.filter(
        (p) =>
          (cat === 'All' || cat === p.cat) &&
          (filter === 'All places' ||
            (filter === 'Selected'
              ? trip?.selected.includes(p.id)
              : filter === 'Visited'
                ? trip?.visited.includes(p.id)
                : !trip?.visited.includes(p.id))) &&
          matchesPlace(p, search),
      ),
    [all, cat, search, filter, trip],
  )
  // Only load details for places on the day being viewed, never on background polls.
  const rawDay = trip?.days[date]
  const [views, setViews] = useState<Record<string, PlaceView>>({})
  const loadingPlaces = useRef(new Set<string>())
  const day = useMemo(() => {
    if (!rawDay) return undefined
    if (!rawDay.stops.some((p) => p.id.startsWith('gp:'))) return rawDay
    return { ...rawDay, stops: rawDay.stops.map((p) => ({ ...p, ...views[date + p.id] })) }
  }, [rawDay, date, views])
  const missing = day?.stops.some((p) => !Number.isFinite(p.lat))
  useEffect(() => {
    if (!rawDay || page !== 'Itinerary') return
    for (const p of rawDay.stops) {
      const key = date + p.id
      if (!p.id.startsWith('gp:') || views[key] || loadingPlaces.current.has(key)) continue
      loadingPlaces.current.add(key)
      api('place?' + new URLSearchParams({ date, id: p.id }))
        .then((view: PlaceView) => {
          setViews((prev) => ({ ...prev, [key]: view }))
        })
        .catch(() => toast('部分地点信息暂时无法加载，可点击地点打开谷歌地图。'))
        .finally(() => loadingPlaces.current.delete(key))
    }
  }, [rawDay, page, date, views])
  async function run(label: string, fn: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(label)
    try {
      await fn()
    } catch (e: any) {
      if (e.status === 409)
        await getData()
          .then(setTrip)
          .catch(() => {})
      toast(e.message || '操作失败，请重试。')
    } finally {
      lock.current = false
      setBusy('')
    }
  }
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || busy) return
      if (pick) {
        setModal(pick === 'add' ? 'filters' : 'planner')
        setPick('')
      } else if (modal) setModal(['origin', 'finish'].includes(modal) ? 'planner' : '')
      else setActive(undefined)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [busy, pick, modal])
  if (!trip)
    return (
      <div className="loading">
        {error || '正在加载北海道行程…'}
        {error && <button onClick={() => location.reload()}>重试</button>}
      </div>
    )
  const data = trip,
    ids = data.selected,
    chosen = ids.map((id) => all.find((p) => p.id === id)).filter(Boolean) as Place[]
  const save = async (change: Partial<Trip>) => {
    const saved = await api('trip', { ...change, rev: data.rev })
    setTrip(saved)
    return saved as Trip
  }
  // Provider steps are for this view only. Saved days use local route suggestions on reopen.
  const storeDay = async ({ directions, ...d }: Day, extra: Partial<Trip> = {}) => {
    const saved = await save({ days: { ...data.days, [d.date]: d }, ...extra })
    const fresh: Record<string, PlaceView> = {}
    for (const p of d.stops)
      if (p.info && p.id.startsWith('gp:') && p.info.credits)
        fresh[d.date + p.id] = { ...point(p), info: p.info }
    if (Object.keys(fresh).length) setViews((prev) => ({ ...prev, ...fresh }))
    setLiveRoute({ key: JSON.stringify(saved.days[d.date]), steps: directions })
  }
  const select = (p: Place) =>
    run('save', async () => {
      if (ids.length >= 20 && !ids.includes(p.id)) return toast('每天最多选择 20 个地点。')
      await save({ selected: toggle(ids, p.id) })
    })
  const navigate = (name: string) => {
    if (name === 'Itinerary') schedule.current?.scrollTo(0, 0)
    setPage(name)
    setEditingDay(false)
    setActive(undefined)
    setModal('')
    setExpanded(name === 'Itinerary')
    setPeek(false)
    setFocus(undefined)
    setHover('')
  }
  const show = (p: Place) => {
    setActive(p)
    if (Number.isFinite(p.lat)) setFocus(point(p))
    setEdit(p.note)
    setExpanded(false)
    setPeek(false)
    setHover('')
  }
  async function readLocation(): Promise<Point> {
    const pos = (await currentPosition(navigator.geolocation)) as Point
    setGps(pos)
    if (gpsWatch.current < 0 && navigator.geolocation.watchPosition)
      gpsWatch.current = navigator.geolocation.watchPosition(
        (x) => setGps({ name: 'My location', lat: x.coords.latitude, lng: x.coords.longitude }),
        () => {},
        { maximumAge: 30000 },
      )
    return pos
  }
  const locate = () =>
    run('locating', async () => {
      toast('正在定位…')
      setFocus(await readLocation())
      setExpanded(false)
      setNotice('')
    })
  const isPlan = page === 'Itinerary'
  function startPlanner(again = false) {
    const base = again ? day : undefined
    const d = today()
    const timing = departure(d, clock(), isPlan ? date : d, base)
    setForm({
      ...timing,
      origin: null,
      finish: base?.finish ?? null,
      strategy:
        base?.strategy === 'only' && base.stops.some((p) => !data.visited.includes(p.id))
          ? 'only'
          : 'mix',
      pace: base?.pace ?? 'Balanced',
      request: base?.request ?? '',
      outside: base?.outside ?? false,
    })
    setPlaceQuery('')
    setReplan(again)
    setModal('planner')
    setActive(undefined)
  }
  const remaining = day?.stops.filter((x) => !data.visited.includes(x.id)) || []
  const targets = replan ? remaining : chosen
  const strategy = targets.length ? form.strategy : 'mix'
  const plan = () =>
    run('plan', async () => {
      if (!form.start || form.start >= cutoff) return toast('请在 21:00 前出发。')

      if (
        data.days[form.date] &&
        !(replan && form.date === date) &&
        !window.confirm('要替换' + formatDate(form.date) + '的行程吗？')
      )
        return
      const completed = replan
        ? [...(day?.history || []), ...(day?.stops.filter((x) => data.visited.includes(x.id)) || [])]
        : []
      const { date: d, start, finish, pace, outside, request } = form
      let origin = form.origin
      if (!origin) {
        setBusy('locating')
        try {
          origin = await readLocation()
        } catch (e) {
          setPlaceQuery('')
          setModal('origin')
          throw e
        }
        setBusy('plan')
      }
      const result = await api('plan', {
        date: d,
        start,
        origin,
        finish,
        pace,
        outside,
        strategy,
        request,
        ids: targets.map((p) => p.id),
        retained: replan ? targets : [],
        exclude: completed.map((x) => x.id),
      })
      if (result.error) return toast(result.error)
      if (result.tooLate) return toast('无法在 21:00 前完成，请提前出发或减少地点。')
      if (result.empty) return toast('附近没有合适的地点，请提前出发或更换起点。')
      await storeDay({ ...result, history: completed }, replan ? {} : { selected: [] })
      setNextRequest({ date: '', text: '' })
      if (result.warning && result.source === 'Local' && result.warning.includes('智能规划'))
        toast('已使用本地规划。')
      setFilter('All places')
      setDate(d)
      navigate('Itinerary')
    })
  const regenerate = () => {
    if (!day || !comment.trim()) return startPlanner(!!day)
    if (!data.api.ai) return toast('请先配置 AI 服务，原行程已保留。')
    run('revise', async () => {
      const result = await api('plan', {
        action: 'revise',
        rev: data.rev,
        date,
        comment: comment.trim(),
      })
      await storeDay(result)
      setNextRequest({ date: '', text: '' })
      schedule.current?.scrollTo(0, 0)
      toast('已按要求重新规划')
    })
  }
  const adjust = (stops: Stop[], history = day?.history) =>
    run('route', async () => {
      if (!day) return
      const updated = await api('route', { ...day, line: [], history, stops })
      await storeDay(updated)
      setActive(undefined)
    })
  const move = (from: number, to: number) => {
    if (!day || from === to || from < 0 || to < 0 || to >= day.stops.length) return
    const stops = [...day.stops]
    stops.splice(to, 0, ...stops.splice(from, 1))
    drag.current = -1
    adjust(stops)
  }
  const updateList = () =>
    run('refresh', async () => {
      const next = await api('refresh', { rev: data.rev })
      setTrip(next)
      setActive(undefined)
      setModal('')
      const added = next.places.filter((p: Place) => !data.places.some((x) => x.id === p.id)).length
      toast('清单已刷新，共 ' + next.places.length + ' 个地点，新增 ' + added + ' 个')
    })
  const setField = (key: string, val: any) => setForm((f) => ({ ...f, [key]: val }))
  const changeDate = (d: string) => {
    if (d) {
      setDate(d)
      setEditingDay(false)
      setActive(undefined)
      setFocus(undefined)
    }
  }
  const regions = [
    'Sapporo',
    'All Hokkaido',
    ...new Set(all.map((p) => p.region).filter((r) => r !== 'Sapporo')),
  ]
  const choice = modal === 'origin' || modal === 'finish'
  const pickLocation = (p: Point) => {
    if (pick === 'add') {
      setDraft({
        ...point(p),
        name: '',
        id: crypto.randomUUID(),
        cat: 'Sights',
        note: '',
        region: 'Hokkaido',
      })
      setModal('add')
    } else {
      setField(pick, point(p))
      setModal('planner')
    }
    setPick('')
  }
  const close = () => setModal(choice ? 'planner' : '')
  const modalTitle: Record<string, string> = {
    settings: '行程设置',
    planner: replan ? '重新规划' : '规划行程',
    origin: '选择起点',
    finish: '选择终点',
    filters: '筛选地点',
    add: '添加地点',
    edit: '编辑备注',
    photo: active ? short(active) : '地点照片',
    storyPhoto: postPhoto ? short(postPhoto) : '地点照片',
    dates: '全部行程',
  }

  const addVisit = (p: Place) =>
    run('save', async () => {
      await save({ visited: toggle(data.visited, p.id) })
    })
  return (
    <div className="app">
      <header>
        <span className="tripTitle">北海道之旅</span>

        <nav>
          {['Explore', 'Itinerary'].map((s, i) => (
            <button className={s === page ? 'current' : ''} key={s} onClick={() => navigate(s)}>
              {i ? <CalendarDays /> : <MapIcon />}
              {cn(s)}
            </button>
          ))}
        </nav>
        <div className="right">
          <span className="saved" title="已保存">
            {busy ? <LoaderCircle className="spin" /> : <CloudCheck />}
            {busy ? '处理中' : '已保存'}
          </span>
          <button title="设置" onClick={() => setModal('settings')}>
            <Settings />
          </button>
        </div>
      </header>
      <main className={pick ? 'selecting' : ''}>
        <aside
          onTouchStart={(e) => {
            touchStart.current = e.touches[0].clientY
          }}
          onTouchEnd={(e) => {
            if ((e.target as HTMLElement).closest('.grip, .reorder, textarea')) return
            const shift = e.changedTouches[0].clientY - touchStart.current
            const scroll = (e.target as HTMLElement).closest('.list')
            if (shift < -55 && !expanded) {
              if (peek) setPeek(false)
              else setExpanded(true)
            }
            if (shift > 55 && expanded && (!scroll || scroll.scrollTop === 0)) setExpanded(false)
          }}
          className={expanded ? 'expanded' : peek ? 'peek' : ''}
        >
          <button
            className="grip"
            aria-label="展开或收起面板"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              handleDrag.current = e.clientY
            }}
            onPointerUp={(e) => {
              const delta = e.clientY - (handleDrag.current ?? e.clientY)
              handleDrag.current = null
              if (Math.abs(delta) < 24) {
                if (peek) setPeek(false)
                else setExpanded(!expanded)
              } else if (delta < 0) {
                setPeek(false)
                setExpanded(!peek || delta < -180)
              } else {
                setPeek(!expanded || delta > 180)
                setExpanded(false)
              }
            }}
            onKeyDown={(e) => {
              if (['Enter', ' '].includes(e.key)) {
                setPeek(false)
                setExpanded(!expanded)
              }
            }}
          >
            <i />
          </button>
          {!isPlan ? (
            <>
              <div className="intro">
                <div className="row">
                  <h1>
                    收藏地点 <small>{visible.length}</small>
                  </h1>
                  <button className="refresh" title="从谷歌地图刷新清单" onClick={updateList}>
                    <RefreshCw className={busy === 'refresh' ? 'spin' : ''} />
                    刷新
                  </button>
                </div>
                <div className="search">
                  <Search size={19} />
                  <input
                    placeholder="搜索地点或备注"
                    aria-label="搜索地点"
                    value={search}
                    onFocus={() => {
                      setPeek(false)
                      setExpanded(true)
                    }}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search && (
                    <button onClick={() => setSearch('')}>
                      <X size={17} />
                    </button>
                  )}
                  <button
                    title="筛选或添加地点"
                    onClick={() => setModal('filters')}
                    className={filter !== 'All places' ? 'on' : ''}
                  >
                    <SlidersHorizontal size={18} />
                  </button>
                </div>
                <div className="chips">
                  {[
                    'All',
                    'Sights',
                    'Food',
                    'Nature',
                    ...(!['All', 'Sights', 'Food', 'Nature'].includes(cat) ? [cat] : []),
                  ].map((t) => {
                    const Icon = cats[t]?.[0]
                    return (
                      <button
                        key={t}
                        className={t === cat ? 'on' : ''}
                        onClick={() => {
                          setCat(t)
                          setActive(undefined)
                        }}
                      >
                        {Icon && <Icon color={t === cat ? 'white' : cats[t][1]} />}
                        {cn(t)}
                      </button>
                    )
                  })}
                </div>
                <button className="more" title="更多分类" onClick={() => setModal('filters')}>
                  <Ellipsis />
                </button>
              </div>
              <section className="list" key={cat + filter + search}>
                {visible.map((p) => (
                  <article
                    className={'place ' + (active?.id === p.id ? 'active' : '')}
                    key={p.id}
                    onMouseEnter={() => setHover(p.id)}
                    onMouseLeave={() => setHover('')}
                  >
                    <button className="entry" onClick={() => show(p)}>
                      <Thumb p={p} />
                      <span className="entrytext">
                        <strong>{short(p)}</strong>
                        <span className="zh">{zh(p)}</span>
                        <span className="meta">
                          <i style={{ background: cats[p.cat]?.[1] }} />
                          {cn(p.cat)} <em>·</em> {cn(p.region)}
                          {data.visited.includes(p.id) && <CheckCircle2 size={14} color="#00986d" />}
                        </span>
                      </span>
                    </button>
                    <button
                      aria-label={(ids.includes(p.id) ? '取消选择' : '选择') + short(p)}
                      className={'add ' + (ids.includes(p.id) ? 'on' : '')}
                      onClick={() => select(p)}
                    >
                      {ids.includes(p.id) ? <Check /> : <Plus />}
                    </button>
                  </article>
                ))}
                {!visible.length && (
                  <div className="empty">
                    找不到符合条件的地点
                    <button
                      onClick={() => {
                        setFilter('All places')
                        setCat('All')
                        setSearch('')
                      }}
                    >
                      清除筛选
                    </button>
                  </div>
                )}
              </section>
              <div className="foot">
                {!!ids.length && (
                  <div className="row selection">
                    <button
                      onClick={() => {
                        setFilter(filter === 'Selected' ? 'All places' : 'Selected')
                        setSearch('')
                        setCat('All')
                      }}
                    >
                      {filter === 'Selected' ? '显示全部地点' : '已选 ' + ids.length + ' 个地点'}
                    </button>
                    <button
                      onClick={() =>
                        run('save', async () => {
                          await save({ selected: [] })
                          setFilter('All places')
                        })
                      }
                    >
                      清空
                    </button>
                  </div>
                )}
                <button className="primary" disabled={!!busy} onClick={() => startPlanner()}>
                  <Sparkles size={20} />
                  规划行程
                </button>
              </div>
            </>
          ) : (
            <>
              <section className="intro dayhead">
                <div className="row">
                  <h1>我的行程</h1>
                  {day && (
                    <button className="editDay" onClick={() => setEditingDay(!editingDay)}>
                      {editingDay ? <Check size={15} /> : <Pencil size={15} />}
                      {editingDay ? '完成' : '编辑'}
                    </button>
                  )}
                  <button className="refresh" onClick={() => setModal('dates')}>
                    <CalendarDays />
                    全部日期
                  </button>
                </div>
                <div className="daybar">
                  <button
                    onClick={() =>
                      changeDate(new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10))
                    }
                  >
                    <ChevronLeft />
                  </button>
                  <label>
                    {formatDate(date)}
                    <input type="date" value={date} onChange={(e) => changeDate(e.target.value)} />
                  </label>
                  <button
                    onClick={() =>
                      changeDate(new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10))
                    }
                  >
                    <ChevronRight />
                  </button>
                </div>
              </section>
              <section
                ref={schedule}
                className="list schedule"
                key={date + String(editingDay) + day?.start}
              >
                {day ? (
                  <>
                    {!editingDay ? (
                      <TravelPost
                        day={day}
                        visited={data.visited}
                        edits={data.edits}
                        show={show}
                        viewPhoto={(p) => {
                          setPostPhoto(p)
                          setModal('storyPhoto')
                        }}
                        steps={liveRoute?.key === JSON.stringify(rawDay) ? liveRoute?.steps : undefined}
                      />
                    ) : (
                      <>
                        <div className="summary">
                          <strong>
                            {day.start} – {day.ended} · {day.stops.length} 站
                          </strong>
                          {!!day.over && <p className="warn">超时 {day.over} 分钟，可调整停留时间。</p>}
                        </div>
                        {day.history?.map((p) => (
                          <p key={p.id}>✓ {short(p)}</p>
                        ))}
                        <strong className="start">
                          {day.start}　{cn(day.origin.name)}
                        </strong>
                        {day.stops.map((p, i) => (
                          <div
                            key={p.id}
                            data-stop={i}
                            className={dragTo === i ? 'targetStop' : ''}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={() => move(drag.current, i)}
                          >
                            <div className="travel">
                              {p.travel} 分钟 · {cn(p.via)}
                              <a href={maps(p, day.mode)} target="_blank" rel="noreferrer">
                                <Navigation size={13} />
                                导航
                              </a>
                            </div>
                            <div
                              className={'stop ' + (data.visited.includes(p.id) ? 'done' : '')}
                              draggable
                              onDragStart={() => (drag.current = i)}
                              onDragEnd={() => (drag.current = -1)}
                            >
                              <button className="stopName" onClick={() => show(p)}>
                                <b>{i + 1}</b>
                                <div>
                                  <strong>{short(p)}</strong>
                                  <span>
                                    {p.arrival} – {p.depart} {p.suggestion ? '· 推荐' : ''}
                                  </span>
                                </div>
                                <span
                                  className="reorder"
                                  title="拖动调整顺序"
                                  onClick={(e) => e.stopPropagation()}
                                  onTouchEnd={(e) => e.stopPropagation()}
                                  onPointerDown={(e) => {
                                    if (e.pointerType === 'mouse') return
                                    e.stopPropagation()
                                    e.currentTarget.setPointerCapture(e.pointerId)
                                    drag.current = i
                                    setDragTo(i)
                                  }}
                                  onPointerMove={(e) => {
                                    if (e.pointerType === 'mouse' || drag.current !== i) return
                                    const list = e.currentTarget.closest('.schedule')
                                    if (list) {
                                      const rect = list.getBoundingClientRect()
                                      if (e.clientY < rect.top + 40) list.scrollTop -= 12
                                      else if (e.clientY > rect.bottom - 40) list.scrollTop += 12
                                    }
                                    const over = document
                                      .elementFromPoint(e.clientX, e.clientY)
                                      ?.closest('[data-stop]')
                                      ?.getAttribute('data-stop')
                                    if (over != null) setDragTo(Number(over))
                                  }}
                                  onPointerUp={(e) => {
                                    if (e.pointerType === 'mouse') return
                                    move(i, dragTo)
                                    drag.current = -1
                                    setDragTo(-1)
                                  }}
                                  onPointerCancel={() => {
                                    drag.current = -1
                                    setDragTo(-1)
                                  }}
                                >
                                  <GripVertical size={18} />
                                </span>
                              </button>
                              <div className="row stopActions">
                                <button
                                  aria-label="上移"
                                  title="上移"
                                  disabled={!i}
                                  onClick={() => move(i, i - 1)}
                                >
                                  <ChevronUp />
                                </button>
                                <button
                                  aria-label="下移"
                                  title="下移"
                                  disabled={i === day.stops.length - 1}
                                  onClick={() => move(i, i + 1)}
                                >
                                  <ChevronDown />
                                </button>
                                <label>
                                  <select
                                    aria-label="停留时间"
                                    value={p.minutes}
                                    onChange={(e) =>
                                      adjust(
                                        day.stops.map((x) =>
                                          x.id === p.id
                                            ? { ...x, minutes: +e.target.value, manualMinutes: true }
                                            : x,
                                        ),
                                      )
                                    }
                                  >
                                    {[
                                      ...new Set([
                                        10,
                                        15,
                                        20,
                                        30,
                                        45,
                                        60,
                                        75,
                                        90,
                                        120,
                                        150,
                                        180,
                                        p.minutes,
                                      ]),
                                    ]
                                      .sort((a, b) => a - b)
                                      .map((t) => (
                                        <option key={t} value={t}>
                                          {t} 分钟
                                        </option>
                                      ))}
                                  </select>
                                </label>
                                <button onClick={() => addVisit(p)}>
                                  {data.visited.includes(p.id) ? '撤销' : '已去'}
                                </button>
                                <button onClick={() => adjust(day.stops.filter((x) => x.id !== p.id))}>
                                  跳过
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                        {day.finish && (
                          <>
                            <div className="travel">
                              {day.lastLeg} 分钟 · {cn(day.finishVia)}
                              <a href={maps(day.finish, day.mode)} target="_blank" rel="noreferrer">
                                导航
                              </a>
                            </div>
                            <b>
                              {day.ended}　{cn(day.finish.name)}
                            </b>
                          </>
                        )}
                      </>
                    )}
                    <button className="secondary" onClick={() => navigate('Explore')}>
                      <Plus size={17} />
                      从地图添加地点
                    </button>
                    {editingDay && (
                      <button
                        className="removeDay"
                        onClick={() => {
                          if (confirm('要删除' + formatDate(date) + '的行程吗？收藏地点会保留。'))
                            run('save', async () => {
                              const days = { ...data.days }
                              delete days[date]
                              await save({ days })
                            })
                        }}
                      >
                        <Trash2 size={15} />
                        删除当天行程
                      </button>
                    )}
                  </>
                ) : (
                  <div className="empty">
                    <CalendarPlus size={37} />
                    <h2>当天暂无行程</h2>选择几个想去的地点，或让系统推荐起点附近的去处。
                  </div>
                )}
              </section>
              <div className="foot">
                {day && (
                  <textarea
                    className="nextRequest"
                    aria-label="本次重新规划的要求"
                    placeholder="例如，午餐想吃汉堡，找一家顺路的店"
                    rows={2}
                    maxLength={600}
                    value={comment}
                    disabled={!!busy}
                    onChange={(e) => setNextRequest({ date, text: e.target.value })}
                  />
                )}
                <button className="primary" disabled={!!busy} onClick={regenerate}>
                  {icon(!!busy)}
                  {busy === 'revise' ? '正在重新规划…' : day ? '重新规划' : '规划行程'}
                </button>
              </div>
            </>
          )}
        </aside>
        <MapView
          filterKey={search || cat !== 'All' || filter !== 'All places' ? search + cat + filter : ''}
          google={data.api.google}
          places={visible}
          active={active}
          selected={ids}
          visited={data.visited}
          hover={hover}
          gps={gps}
          focus={focus}
          day={isPlan && !missing ? day : undefined}
          region={region}
          regions={regions}
          onRegion={(r) => {
            setRegion(r)
            setActive(undefined)
            setFocus(undefined)
            if (r === region) return
            if (r !== 'All Hokkaido') {
              const pts = visible.filter((p) => p.region === r)
              if (!pts.length) toast(cn(r) + '没有符合条件的地点')
            }
          }}
          onOpen={show}
          onLocate={locate}
          pick={pick}
          onPick={pickLocation}
        />
        {pick && (
          <button
            className="pick"
            onClick={() => {
              setModal(pick === 'add' ? 'filters' : 'planner')
              setPick('')
            }}
          >
            轻点地图设置
            {pick === 'add' ? '新地点' : pick === 'origin' ? '起点' : '终点'} <X size={17} />
          </button>
        )}
        {active && !pick && (
          <div className="details" key={active.id}>
            <div className="row">
              <span className="muted">
                {cn(active.cat)} · {cn(active.region)}
              </span>
              <button aria-label="关闭地点详情" onClick={() => setActive(undefined)}>
                <X />
              </button>
            </div>
            {photoFor(active) && (
              <button className="placeCover" onClick={() => setModal('photo')} aria-label="查看完整照片">
                <img src={photoFor(active)} alt={short(active)} />
                <span>
                  <Maximize2 size={16} />
                </span>
              </button>
            )}
            <PlaceSource place={active} />
            <h2 lang={japaneseName(active) ? 'en' : undefined}>{mapName(active.name)}</h2>
            {japaneseName(active) && (
              <div className="localName" lang="ja">
                {japaneseName(active)}
              </div>
            )}
            <p lang="zh-Hans">{active.note}</p>
            <RednoteSearch p={active} />
            <div className="row">
              <a href={maps(active)} target="_blank" rel="noreferrer">
                谷歌地图 <ExternalLink size={14} />
              </a>
              <button onClick={() => setModal('edit')}>
                <Pencil size={15} />
                编辑备注
              </button>
              <button onClick={() => addVisit(active)}>
                {data.visited.includes(active.id) ? '✓ 已去过' : '标为已去'}
              </button>
            </div>
            {!isPlan && day && !day.stops.some((x) => x.id === active.id) && (
              <button
                className="secondary"
                onClick={() =>
                  run('route', async () => {
                    const u = await api('route', {
                      ...day,
                      line: [],
                      stops: [...day.stops, { ...active, minutes: 45 }],
                    })
                    await storeDay(u)
                    navigate('Itinerary')
                  })
                }
              >
                加入{formatDate(date)}的行程
              </button>
            )}
            {!isPlan && (
              <button
                className="primary"
                onClick={() => {
                  select(active)
                  setActive(undefined)
                }}
              >
                {ids.includes(active.id) ? '取消选择' : '选入行程'}
              </button>
            )}
          </div>
        )}
      </main>
      {modal && (
        <div
          className="veil"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) close()
          }}
        >
          <section role="dialog" aria-label={modalTitle[modal]} className="dialog">
            <div className="row title">
              <h2>{modalTitle[modal]}</h2>
              <button disabled={!!busy} aria-label="关闭" onClick={close}>
                <X />
              </button>
            </div>
            {modal === 'storyPhoto' && postPhoto && (
              <>
                <img className="fullPhoto" src={photoFor(postPhoto)} alt={short(postPhoto)} />
                <PlaceSource place={postPhoto} photoOnly />
              </>
            )}
            {modal === 'photo' && active && (
              <>
                <img className="fullPhoto" src={photoFor(active)} alt={short(active)} />
                <PlaceSource place={active} photoOnly />
              </>
            )}
            {modal === 'filters' && (
              <>
                <h3>分类</h3>
                <div className="options">
                  {['All', ...Object.keys(cats)].map((t) => (
                    <button key={t} className={cat === t ? 'on' : ''} onClick={() => setCat(t)}>
                      {cn(t)}
                    </button>
                  ))}
                </div>
                <h3>显示范围</h3>
                <div className="options">
                  {['All places', 'Selected', 'Visited', 'Not visited'].map((t) => (
                    <button key={t} className={filter === t ? 'on' : ''} onClick={() => setFilter(t)}>
                      {cn(t)}
                    </button>
                  ))}
                </div>
                <button
                  className="secondary"
                  onClick={() => {
                    setPick('add')
                    setModal('')
                    setActive(undefined)
                  }}
                >
                  <MapPin size={16} />
                  在地图上添加地点
                </button>
                <button className="primary" onClick={close}>
                  显示 {visible.length} 个地点
                </button>
              </>
            )}
            {modal === 'add' && draft && (
              <>
                <label>
                  地点名称
                  <input
                    placeholder="输入名称"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </label>
                <label>
                  分类
                  <select
                    value={draft.cat}
                    onChange={(e) => setDraft({ ...draft, cat: e.target.value })}
                  >
                    {Object.keys(cats).map((k) => (
                      <option key={k} value={k}>
                        {cn(k)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  备注
                  <textarea
                    value={draft.note}
                    onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                  />
                </label>
                <button
                  className="primary"
                  disabled={!draft.name.trim() || !!busy}
                  onClick={() =>
                    run('save', async () => {
                      await save({ custom: [draft, ...(data.custom || [])] })
                      setSearch('')
                      setCat('All')
                      setFilter('All places')
                      close()
                      show(draft)
                    })
                  }
                >
                  保存地点
                </button>
              </>
            )}
            {modal === 'edit' && active && (
              <>
                <h3>{short(active)}</h3>
                <textarea rows={5} value={edit} onChange={(e) => setEdit(e.target.value)} />
                <p>备注只保存在本应用内。刷新清单时会保留你的修改，谷歌地图中的原备注不变。</p>
                <button
                  className="primary"
                  onClick={() =>
                    run('save', async () => {
                      await save({
                        edits: { ...data.edits, [active.id]: edit },
                        days: Object.fromEntries(
                          Object.entries(data.days).map(([k, d]) => [
                            k,
                            {
                              ...d,
                              stops: d.stops.map((s) => (s.id === active.id ? { ...s, note: edit } : s)),
                            },
                          ]),
                        ),
                      })
                      setActive({ ...active, note: edit })
                      close()
                    })
                  }
                >
                  保存备注
                </button>
              </>
            )}
            {modal === 'dates' && (
              <>
                <label>
                  规划其他日期
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => {
                      changeDate(e.target.value)
                      close()
                    }}
                  />
                </label>
                <button
                  className="secondary"
                  onClick={() => {
                    changeDate(today())
                    close()
                  }}
                >
                  今天（日本时间）
                </button>
                {Object.entries(data.days)
                  .sort()
                  .map(([d, plan]) => (
                    <button
                      key={d}
                      className="item"
                      onClick={() => {
                        changeDate(d)
                        close()
                      }}
                    >
                      {formatDate(d)} · {d.slice(0, 4)}年<span>{plan.stops.length} 站</span>
                    </button>
                  ))}
              </>
            )}
            {choice && (
              <>
                <button
                  className="item"
                  disabled={!!busy}
                  onClick={() =>
                    run('locating', async () => {
                      setField(modal, modal === 'origin' ? null : await readLocation())
                      setModal('planner')
                    })
                  }
                >
                  <LocateFixed />
                  使用当前位置
                </button>
                <button
                  className="item"
                  onClick={() => {
                    setPick(modal)
                    setModal('')
                  }}
                >
                  <MapPin />
                  在地图上选点
                </button>
                {modal === 'finish' && (
                  <button
                    className="item"
                    onClick={() => {
                      setField('finish', null)
                      setModal('planner')
                    }}
                  >
                    不设固定终点
                  </button>
                )}
                <input
                  value={placeQuery}
                  placeholder="搜索收藏地点"
                  onChange={(e) => setPlaceQuery(e.target.value)}
                />
                {all
                  .filter((p) => matchesPlace(p, placeQuery))
                  .map((p) => (
                    <button
                      className="item"
                      key={p.id}
                      onClick={() => {
                        setField(modal, point(p))
                        setModal('planner')
                      }}
                    >
                      {cn(p.name)}
                      <span>{cn(p.region)}</span>
                    </button>
                  ))}
              </>
            )}
            {modal === 'planner' && (
              <>
                <fieldset className="planFields" disabled={!!busy}>
                  <div className="departure">
                    <label htmlFor="startTime">出发时间</label>
                    <input
                      id="startTime"
                      type="time"
                      max="20:59"
                      required
                      value={form.start}
                      onChange={(e) => setField('start', e.target.value)}
                    />
                    {form.date === today() && time < cutoff && (
                      <button className="now" onClick={() => setField('start', clock())}>
                        <Clock3 size={16} />
                        现在出发
                      </button>
                    )}
                  </div>
                  {form.start >= cutoff && (
                    <p className="timeError" role="alert">
                      请在 21:00 前出发。
                    </p>
                  )}
                  <div className="points">
                    {(['origin', 'finish'] as const).map((k) => (
                      <button
                        key={k}
                        onClick={() => {
                          setPlaceQuery('')
                          setModal(k)
                        }}
                      >
                        {k === 'origin' && !form.origin ? (
                          <LocateFixed size={17} color="var(--blue)" />
                        ) : (
                          <MapPin size={17} />
                        )}
                        <span>{k === 'origin' ? '起点' : '终点'}</span>
                        <strong>
                          {cn(form[k]?.name) || (k === 'origin' ? '当前位置' : '最后一站')}
                        </strong>
                        <ChevronDown size={16} />
                      </button>
                    ))}
                  </div>
                  {data.api.shared && !form.origin && (
                    <p className="requestHelp">使用当前位置规划后，所有访客都能看到出发地点。</p>
                  )}
                  <label className="requestLabel">
                    自定义要求 <span>选填</span>
                    <textarea
                      rows={3}
                      maxLength={600}
                      placeholder="例如，午餐找一家顺路的汉堡店，晚上看夜景"
                      value={form.request}
                      onChange={(e) => setField('request', e.target.value)}
                    />
                  </label>
                  {!data.api.ai && (
                    <p className="requestHelp">
                      本地规划支持美食、咖啡、购物、夜景和少走路等关键词。配置 AI 后可理解更详细的要求。
                    </p>
                  )}
                  <div className="formrow">
                    <label>
                      行程安排
                      <select value={strategy} onChange={(e) => setField('strategy', e.target.value)}>
                        <option value="mix">{targets.length ? '顺路推荐地点' : '自动推荐'}</option>
                        <option value="only" disabled={!targets.length}>
                          只去已选地点
                        </option>
                      </select>
                    </label>
                    <label>
                      游览节奏
                      <select value={form.pace} onChange={(e) => setField('pace', e.target.value)}>
                        {['Relaxed', 'Balanced', 'Packed'].map((v) => (
                          <option key={v} value={v}>
                            {cn(v)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {targets.length > 0 && (
                    <div className="chosen">
                      {targets.map((p) => (
                        <button key={p.id} disabled={replan} onClick={() => select(p)}>
                          {short(p)}
                          {!replan && <X size={13} />}
                        </button>
                      ))}
                    </div>
                  )}
                  {strategy !== 'only' && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={form.outside}
                        onChange={(e) => setField('outside', e.target.checked)}
                      />
                      也推荐附近的其他景点
                    </label>
                  )}
                </fieldset>
                <button
                  className="primary"
                  disabled={!form.start || form.start >= cutoff || !!busy}
                  onClick={plan}
                >
                  {icon(!!busy)}
                  {busy === 'locating' ? '正在定位…' : busy ? '正在规划…' : '生成行程'}
                </button>
              </>
            )}
            {modal === 'settings' && (
              <>
                <h3>谷歌地图清单</h3>
                <p>
                  {data.places.length} 个已同步地点 ·{' '}
                  {data.synced
                    ? '更新于' +
                      new Date(data.synced).toLocaleString('zh-CN', { timeZone: 'Asia/Tokyo' }) +
                      '（日本时间）'
                    : '首次导入'}
                  <br />
                  刷新会同步共享清单，保留自定义地点和本地备注。新地点自动获得小红书搜索入口，不调用 AI。
                </p>
                <div className="row">
                  {data.api.original && (
                    <a href={data.api.original} target="_blank" rel="noreferrer">
                      查看北海道清单 <ExternalLink size={14} />
                    </a>
                  )}
                  <button className="refresh" disabled={!!busy} onClick={updateList}>
                    <RefreshCw />
                    刷新
                  </button>
                </div>
                <h3>规划服务</h3>
                <p>
                  智能规划 ·{' '}
                  {data.api.ai
                    ? '已配置 ' + data.api.model + '，使用时检查模型权限。'
                    : '当前使用本地规划。在服务器上填写 OPENAI_API_KEY 即可启用智能规划。'}
                </p>
                <p>
                  谷歌路线 ·{' '}
                  {data.api.google
                    ? '已配置'
                    : '填写 GOOGLE_MAPS_API_KEY 即可查询路程耗时，未配置时公共交通耗时为估算值。'}
                </p>
                <p>
                  {data.api.shared
                    ? '这是公开共享的行程。所有访客都可以查看和编辑，服务额度由大家共用。'
                    : '行程和编辑内容保存在本地服务器。'}
                  计算路线时会将站点坐标发送给路线服务商。启用智能规划后，候选地点、备注和偏好会发送给
                  OpenAI。
                </p>
                <h3>地图与图片</h3>
                <p>
                  默认底图为谷歌地图，备用底图来自开放街图及日本国土地理院。加载谷歌地图时会发送当前地图范围。沿途搜索会向谷歌发送地点关键词和附近路线。清单外地点的详情和照片来自谷歌地图。{' '}
                  <a href="/photos.html" target="_blank" rel="noreferrer">
                    图片来源
                  </a>
                </p>
                <button
                  className="secondary"
                  onClick={() => {
                    const a = document.createElement('a')
                    a.href = URL.createObjectURL(
                      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
                    )
                    a.download = '北海道行程备份.json'
                    a.click()
                    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
                  }}
                >
                  导出行程数据
                </button>
              </>
            )}
          </section>
        </div>
      )}
      {notice && (
        <button className="toast" role="status" onClick={() => setNotice('')}>
          {notice}
        </button>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
