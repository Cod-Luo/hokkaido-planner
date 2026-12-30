import { createGateway } from './gateway.mjs'
import { writeFileSync, renameSync } from 'node:fs'

const { TRIP_KEY, WEB_HOST, WEB_INVITE, WEB_SESSION } = process.env
const publicTrip = process.env.PUBLIC_TRIP === '1'
if (publicTrip) {
  // Do not expose an older backend without the shared limits and backups.
  const check = await fetch('http://127.0.0.1:4173/api/trip', {
    headers: { Authorization: 'Bearer ' + TRIP_KEY },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  if (!check.ok || !(await check.json()).api?.shared) throw Error('Shared backend is not ready')
}
if (!WEB_HOST || (!publicTrip && (!WEB_INVITE || !WEB_SESSION))) throw Error('Missing web configuration')
const { server, activate } = createGateway(TRIP_KEY, 4173, WEB_INVITE, WEB_SESSION, publicTrip)
const url = activate(WEB_HOST)
server.listen(4174, '127.0.0.1', () => {
  writeFileSync('access.url.tmp', url + '\n', { mode: 0o600 })
  renameSync('access.url.tmp', 'access.url')
})
