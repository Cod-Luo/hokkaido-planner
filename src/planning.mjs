export const cutoff = '21:00'

// The clock and dates passed here are already in Japan time.
export function departure(today, time, selected, existing) {
  if (selected === today && time >= cutoff && !existing) {
    const tomorrow = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10)
    return { date: tomorrow, start: '09:00' }
  }
  const start =
    selected === today && time < cutoff
      ? time
      : existing?.start && existing.start < cutoff
        ? existing.start
        : '09:00'
  return { date: selected, start }
}

export function currentPosition(geo) {
  return new Promise((resolve, reject) => {
    if (!geo) return reject(new Error('当前页面无法定位，请使用本机地址或 HTTPS，或手动选择起点。'))
    geo.getCurrentPosition(
      ({ coords }) => resolve({ name: 'My location', lat: coords.latitude, lng: coords.longitude }),
      () => reject(new Error('无法获取当前位置，请允许定位或手动选择地点。')),
      { timeout: 12000, maximumAge: 30000 },
    )
  })
}
