import { Landmark, Search, Trees, Utensils, Coffee, ShoppingBag, Snowflake, MapPin } from 'lucide-react'
import media from './placeMedia.json'
import { searchLinks } from './rednote.mjs'
const catalog: Record<string, { title?: string; image: string; keyword: string; lead: string }> = media
export type Point = { lat: number; lng: number; name: string }
type Attribution = { name: string; url: string }
export type PlaceView = Point & {
  info: {
    rating?: number
    count?: number
    maxYen?: number
    detour?: number
    hours: { current: boolean; windows: [number, number][] }
    photo?: string
    credits?: Attribution[]
    authors?: Attribution[]
  }
}
export type Place = Point & {
  lookup?: string
  info?: PlaceView['info']
  id: string
  note: string
  region: string
  cat: string
  photo?: number
  suggestion?: boolean
}
export type Step = {
  kind: string
  minutes: number
  line?: string
  from?: string
  to?: string
  direction?: string
  count?: number
  meters?: number
  agency?: string
}
export type Stop = Place & {
  minutes: number
  manualMinutes?: boolean
  guide?: { highlight: string; activity: string; timing: string }
  travel: number
  wait?: number
  meal?: 'lunch' | 'dinner' | 'none'
  via: string
  arrival: string
  depart: string
}
export type Form = {
  date: string
  start: string
  end: string
  origin: Point
  finish?: Point | null
  mode: string
  pace: string
  strategy: string
  outside: boolean
  request: string
}
export type Day = Form & {
  stops: Stop[]
  line: number[][]
  directions?: Step[][]
  warning: string
  source: string
  ended: string
  over: number
  lastLeg: number
  finishVia: string
  history?: Stop[]
}
export type Trip = {
  rev: number
  places: Place[]
  selected: string[]
  visited: string[]
  days: Record<string, Day>
  edits: Record<string, string>
  custom?: Place[]
  synced: number
  api: { shared?: boolean; model: string; ai: boolean; google: boolean; original: string }
}
export const cats: Record<string, [typeof Landmark, string, string]> = {
  Sights: [Landmark, '#6251d9', 'Sightseeing'],
  Food: [Utensils, '#f47435', 'Food'],
  Nature: [Trees, '#12a17c', 'Nature'],
  Cafés: [Coffee, '#c17c48', 'Cafés'],
  Shopping: [ShoppingBag, '#da5489', 'Shopping'],
  Activities: [Snowflake, '#2586da', 'Activities'],
}
const labels: Record<string, string> = {
  Explore: '地图',
  Itinerary: '行程',
  All: '全部',
  Sights: '景点',
  Food: '美食',
  Nature: '自然',
  Cafés: '咖啡甜点',
  Shopping: '购物',
  Activities: '体验',
  'All places': '全部地点',
  Selected: '已选',
  Visited: '已去过',
  'Not visited': '未去过',
  Transit: '公共交通',
  Walk: '步行',
  Drive: '自驾',
  Taxi: '打车',
  Balanced: '适中',
  Packed: '紧凑',
  Relaxed: '轻松',
  Sapporo: '札幌',
  Hokkaido: '北海道',
  Otaru: '小樽',
  'All Hokkaido': '北海道全境',
  Ishikari: '石狩',
  Jozankei: '定山溪',
  Shiretoko: '知床',
  'Lake Toya': '洞爷湖',
  'Map pin': '地图选点',
  'My location': '我的位置',
  Estimate: '估算',
  OSRM: '道路估时',
  Local: '本地',
  OpenAI: '智能',
  'Sapporo TV Tower': '札幌电视塔',
  'Hokkaido Jingu': '北海道神宫',
  'Sapporo Beer Museum': '札幌啤酒博物馆',
  'Nijo Market': '二条市场',
  'Nakajima Park': '中岛公园',
  'Susukino Station': '薄野站',
  'Moerenuma Park': '莫埃来沼公园',
  Hōheikan: '丰平馆',
  'Mt. Moiwa Summit Observation Deck': '藻岩山山顶展望台',
  'Sapporo Station': '札幌站',
  'Maruyama Park': '圆山公园',
  'KINOTOYA BAKE POLE TOWN': '札幌芝士挞地下街店',
  'Snow Brand Parlor Sapporo Flagship Shop': '雪印冰淇淋札幌本店',
  'Miyakoshiya Coffee': '宫越屋咖啡圆山本店',
  'Morihico Coffee': '森彦咖啡圆山本店',
  'Sapporo Agricultural College JR Sapporo Station Store': '札幌农学校札幌站店',
  'Nemuro Hanamaru Cocono Susukino': '根室花丸回转寿司薄野店',
  'Menya Saimi': '面屋彩未',
  '【Hokkaido Ramen】Ebisoba Ichigen Main Shop': '一幻虾汤拉面总本店',
  'Jingisukan Daruma Main Shop': '达摩烤羊肉本店',
  'Sapporo Beer Garden': '札幌啤酒园',
  'Barato River': '茨户川',
  'JR Tower Observatory T38': '札幌站大楼38层展望室',
  'Parfaiteria Pal': '薄野夜芭菲 PaL',
  'Soup Curry GARAKU Sapporo Main Restaurant': '札幌 GARAKU 汤咖喱本店',
  'Ferris Wheel nORIA': '薄野屋顶摩天轮',
  'Jingu Tea Room': '神宫茶屋',
  'the bar nano. gould.': '薄野纳诺鸡尾酒吧',
  '夜パフェ専門店パフェテリア ミル': '狸小路夜芭菲 miL',
  'Soup Curry Daruo': '小樽达鲁欧汤咖喱',
  'Tenguyama Ropeway Base Station': '小樽天狗山缆车山麓站',
  'LeTao Canal Plaza Store': '小樽乐陶运河广场店',
  'ピッキオ知床（Picchio Shiretoko)': '知床宇登吕流冰漫步',
  '野あそびベース フリルフスリフ (Friluftsliv)': '定山溪雪景漂流',
  'Wonderland Sapporo': '札幌雪地摩托乐园',
  'Takino Suzuran Hillside Park': '泷野铃兰丘陵公园',
  'AOAO SAPPORO': '札幌水族馆',
  'Historical Village of Hokkaido': '北海道开拓村',
  'Hokkaido University': '北海道大学',
  'MEGAドン・キホーテ 札幌狸小路本店': '狸小路唐吉诃德本店',
  'Shiroi Koibito Park': '白色恋人公园',
  'Tanukikoji Shopping Street': '狸小路商店街',
  'Zenibako Station': '钱函站',
  'Snow・World・Toya': '洞爷湖雪地摩托',
  'Odori Park': '大通公园',
  'Sapporo Clock Tower': '札幌钟楼',
  'Former Hokkaido Government Office': '北海道旧道厅',
  'Sapporo Factory': '札幌工厂',
  'Otaru Canal': '小樽运河',
  'Otaru Music Box Museum': '小樽八音盒堂',
  'Hoheikyo Onsen': '丰平峡温泉',
}
export const cn = (text = '') => (Object.hasOwn(labels, text) ? labels[text] : text)
export const short = (p: Place) => catalog[p.id]?.title || cn(p.name)
export const zh = (p: Place) => p.note?.split('｜').slice(1).join('｜') || p.note || cn(p.region)
export const now = () => new Date(Date.now() + 9 * 3600000).toISOString()
export const today = () => now().slice(0, 10)
export const clock = () => now().slice(11, 16)
export const formatDate = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('zh-CN', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
export const toggle = (arr: string[], id: string) =>
  arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]
export const maps = (p: Point, mode?: string) => {
  if ('id' in p && typeof p.id === 'string' && p.id.startsWith('gp:')) {
    const id = encodeURIComponent(p.id.slice(3))
    const name = encodeURIComponent(p.name)
    return mode
      ? 'https://www.google.com/maps/dir/?api=1&destination=' +
          name +
          '&destination_place_id=' +
          id +
          '&travelmode=transit'
      : 'https://www.google.com/maps/search/?api=1&query=' + name + '&query_place_id=' + id
  }
  return mode
    ? 'https://www.google.com/maps/dir/?api=1&destination=' +
        p.lat +
        ',' +
        p.lng +
        '&travelmode=' +
        ({ Transit: 'transit', Walk: 'walking' }[mode] || 'driving')
    : 'https://www.google.com/maps/search/?api=1&query=' +
        encodeURIComponent(p.name + ' ' + ('region' in p ? p.region : '') + ' Hokkaido')
}
export const leadFor = (p: Place) => catalog[p.id]?.lead || ''
export const photoFor = (p: Place) =>
  p.info?.photo ?? catalog[p.id]?.image ?? (p.photo != null ? '/img/' + p.photo + '.jpg' : undefined)
export function RednoteSearch({ p }: { p: Place }) {
  const keyword = catalog[p.id]?.keyword || short(p)
  const links = searchLinks(keyword)
  const mobile =
    /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))
  return (
    <div className="rednote">
      <a
        className="redSearch"
        href={mobile ? links.app : links.web}
        target={mobile ? undefined : '_blank'}
        rel="noreferrer"
      >
        <Search size={17} />
        <span>小红书搜索</span>
        <span className="redTerm">{keyword}</span>
      </a>
    </div>
  )
}
export function Thumb({ p }: { p: Place }) {
  const [Icon, color] = cats[p.cat] || [MapPin, '#4871c7']
  const image = photoFor(p)
  return image ? (
    <img className="thumb" loading="lazy" decoding="async" src={image} alt="" />
  ) : (
    <span className="thumb placeholder" style={{ color, background: color + '17' }}>
      <Icon size={31} />
    </span>
  )
}
const key = new URLSearchParams(location.hash.slice(1)).get('key')
if (key) {
  localStorage.setItem('snow-key', key)
  history.replaceState(null, '', location.pathname)
}
export async function api(path: string, body?: unknown) {
  const res = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (localStorage.getItem('snow-key') || ''),
    },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => {
    throw Error('连接失败，请检查本地服务是否运行。')
  })
  const result = await res.json().catch(() => {
    throw Error('服务返回异常，请稍后重试。')
  })
  if (!res.ok) throw Object.assign(Error(result.error || '请求失败，请重试'), { status: res.status })
  return result
}
