import test from 'node:test'
import assert from 'node:assert/strict'
import { currentPosition, departure } from '../src/planning.mjs'
test('日本时间 21:00 起默认规划次日上午，保留主动切换的行程日期', () => {
  const d = '2026-12-31'
  assert.deepEqual(departure(d, '20:59', d), { date: d, start: '20:59' })
  assert.deepEqual(departure(d, '21:00', d), { date: '2027-01-01', start: '09:00' })
  assert.deepEqual(departure(d, '22:30', '2027-01-12'), { date: '2027-01-12', start: '09:00' })
  assert.deepEqual(departure(d, '22:30', d, { start: '10:15' }), { date: d, start: '10:15' })
})
test('定位成功后使用实际坐标，定位失败时要求手动选择', async () => {
  const p = await currentPosition({
    getCurrentPosition(ok) {
      ok({ coords: { latitude: 43, longitude: 141 } })
    },
  })
  assert.deepEqual(p, { name: 'My location', lat: 43, lng: 141 })
  await assert.rejects(() => currentPosition(undefined), /手动/)
  await assert.rejects(
    () =>
      currentPosition({
        getCurrentPosition(ok, fail) {
          fail()
        },
      }),
    /手动/,
  )
})
