import { createGateway } from './gateway.mjs'
import { writeFileSync, renameSync } from 'node:fs'

const { TRIP_KEY, WEB_HOST, WEB_INVITE, WEB_SESSION } = process.env
if (!WEB_HOST || !WEB_INVITE || !WEB_SESSION) throw Error('Missing web configuration')
const { server, activate } = createGateway(TRIP_KEY, 4173, WEB_INVITE, WEB_SESSION)
const url = activate(WEB_HOST)
server.listen(4174, '127.0.0.1', () => {
  writeFileSync('access.url.tmp', url + '\n', { mode: 0o600 })
  renameSync('access.url.tmp', 'access.url')
})
