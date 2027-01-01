import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { searchLinks } from '../src/rednote.mjs'

const read = (file) => readFileSync(new URL(file, import.meta.url))
const places = JSON.parse(read('places.json'))
const media = JSON.parse(read('../src/placeMedia.json'))

test('每个原始地点按稳定编号关联一张本地图片和中文关键词', () => {
  const images = new Set()
  for (const place of [...places].reverse()) {
    const { image, keyword } = media[place.id]
    assert.match(keyword, /\p{Script=Han}/u)
    assert.match(image, /^\/img\/[a-z0-9-]+\.(jpg|webp)$/)
    assert.ok(read('../public' + image).length > 1000)
    images.add(image)
  }
  assert.equal(images.size, places.length)
})

test('小红书应用和网页版使用同一个关键词，特殊字符仅编码一次', () => {
  for (const name of [...Object.values(media).map((x) => x.keyword), '新地点 & 100% #札幌? + 茶屋']) {
    const links = searchLinks(name)
    const app = new URL(links.app)
    assert.equal(app.protocol, 'xhsdiscover:')
    assert.equal(app.host, 'search')
    assert.equal(app.pathname, '/result')
    assert.equal(app.searchParams.get('target_search'), 'notes')
    const web = new URL(links.web)
    assert.equal(web.origin, 'https://www.rednote.com')
    assert.equal(web.pathname, '/search_result')
    for (const url of [app, web]) assert.equal(url.searchParams.get('keyword'), name)
  }
})

test('地图标记使用英文名称，并保留未收录的新地点名称', async () => {
  const { mapName } = await import('../src/mapLabels.mjs')
  for (const p of places) {
    assert.match(mapName(p.name), /[a-z]/i)
    assert.doesNotMatch(mapName(p.name), /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u)
  }
  assert.equal(mapName('Hokkaido Jingu'), 'Hokkaido Shrine')
  assert.equal(mapName('My hotel'), 'My hotel')
})

test('日文地名按编号匹配，清单改名或排序后不串名，新增地点不显示虚构译名', async () => {
  const { japaneseName } = await import('../src/mapLabels.mjs')
  for (const place of [...places].reverse()) {
    assert.match(japaneseName(place), /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u)
  }
  const tower = places.find((place) => place.name === 'Sapporo TV Tower')
  assert.equal(japaneseName({ ...tower, name: 'TV Tower' }), 'さっぽろテレビ塔')
  assert.equal(japaneseName({ id: 'new', name: tower.name }), '')
})

test('行程长文只为收藏清单的地点预设中文介绍和本地配图', () => {
  const ids = places.map((p) => p.id)
  assert.deepEqual(Object.keys(media).sort(), [...ids].sort())
  for (const id of ids) {
    const { lead, image } = media[id]
    assert.match(lead, /[\p{Script=Han}]{4}/u)
    assert.ok(read('../public' + image).length > 1000)
  }
})

test('站前灯光秀、T38 和摩天轮使用各自的场馆照片及来源', () => {
  const credits = read('../public/photos.html').toString()
  for (const [name, file] of [
    ['Sapporo Station', 'station-lights.webp'],
    ['JR Tower Observatory T38', 't38-view.jpg'],
    ['Ferris Wheel nORIA', 'noria.jpg'],
  ]) {
    const entry = media[places.find((place) => place.name === name).id]
    assert.equal(entry.image, '/img/' + file)
    assert.ok(credits.includes('src="' + entry.image + '"><a href="https://'))
    if (name === 'Sapporo Station') assert.match(entry.title, /南口灯光秀/)
  }
})
