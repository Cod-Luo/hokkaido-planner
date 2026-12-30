import media from './placeMedia.json' with { type: 'json' }

// Keep the original Google names for synchronization, the Chinese names for the list,
// and compact English names for the pins on narrow screens.
const mapNames = new Map([
  ['Sapporo Station', 'Sapporo Station · Winter Lights'],
  ['Hokkaido Jingu', 'Hokkaido Shrine'],
  ['Mt. Moiwa Summit Observation Deck', 'Mt. Moiwa Observatory'],
  ['KINOTOYA BAKE POLE TOWN', 'Kinotoya Bake · Pole Town'],
  ['Snow Brand Parlor Sapporo Flagship Shop', 'Snow Brand Parlor'],
  ['Sapporo Agricultural College JR Sapporo Station Store', 'Sapporo Agricultural College · JR Station'],
  ['【Hokkaido Ramen】Ebisoba Ichigen Main Shop', 'Ebisoba Ichigen'],
  ['Jingisukan Daruma Main Shop', 'Daruma Main Shop'],
  ['Soup Curry GARAKU Sapporo Main Restaurant', 'Soup Curry Garaku'],
  ['夜パフェ専門店パフェテリア ミル', 'Parfaiteria miL'],
  ['ピッキオ知床（Picchio Shiretoko)', 'Picchio Shiretoko'],
  ['野あそびベース フリルフスリフ (Friluftsliv)', 'Friluftsliv'],
  ['MEGAドン・キホーテ 札幌狸小路本店', 'MEGA Don Quijote · Tanukikoji'],
  ['Snow・World・Toya', 'Snow World Toya'],
])

export const mapName = (name) => mapNames.get(name) ?? name
// Match the local name by place ID so two branches with the same name stay distinct.
export const japaneseName = (place) => media[place.id]?.ja ?? ''
