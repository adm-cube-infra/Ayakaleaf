// OIDC still owns login and linking. Only the existing binding is authoritative.
import http from 'node:http'
import fs from 'node:fs'
import mongodb from 'mongodb-legacy'

const env = process.env
if (!['true', 'false'].includes(env.OVERLEAF_CUBE_ENABLED ?? 'false')) {
  throw Error('Invalid OVERLEAF_CUBE_ENABLED')
}
export const enabled = env.OVERLEAF_CUBE_ENABLED === 'true'
export const provider = env.OVERLEAF_CUBE_PROVIDER_ID || 'oidc'
const socketPath = env.OVERLEAF_CUBE_SOCKET || '/cube/status.sock'
const signalDir = env.OVERLEAF_CUBE_SIGNAL_DIR || '/cube-events'
function duration(key, fallback) {
  const n = Number(env[key] || fallback)
  if (!Number.isInteger(n) || n < 250 || n > 300000) throw Error('Invalid ' + key)
  return n
}
const timeout = duration('OVERLEAF_CUBE_TIMEOUT_MS', 5000)
export const syncInterval = duration('OVERLEAF_CUBE_SYNC_MS', 30000)
export const sessionInterval = duration('OVERLEAF_CUBE_RECHECK_MS', 10000)
const client = enabled && new mongodb.MongoClient(env.OVERLEAF_MONGO_URL, {
  maxPoolSize: 6, serverSelectionTimeoutMS: timeout,
})
export function subject(user) {
  const links = (user.thirdPartyIdentifiers || []).filter(x => x.providerId === provider)
  if (!links.length) return null
  const id = links[0].externalUserId
  return links.length === 1 && typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id) ? id : false
}
export function status(sub) {
  if (!sub) return Promise.resolve(403)
  return new Promise(resolve => {
    const req = http.get({ socketPath, path: '/overleaf/' + sub }, res => {
      res.resume()
      resolve(res.statusCode)
    })
    req.on('error', () => resolve(503))
    const limit = setTimeout(() => req.destroy(), timeout)
    req.once('close', () => clearTimeout(limit))
  })
}
export function onSignal(callback) {
  if (!enabled) return
  // This read-only mount contains a wake-up marker, never authority or credentials.
  try {
    const watcher = fs.watch(signalDir, {persistent: false}, (_, name) => {
      if (name === 'refresh') callback()
    })
    watcher.on('error', () => console.warn('Cube ID signal unavailable, polling'))
  } catch {
    console.warn('Cube ID signal unavailable, polling')
  }
}
export async function cubeAllowed(id, sessionUser = null, admin = false, bindingChange = false) {
  if (!enabled) return true
  try {
    const user = await client.db('sharelatex').collection('users').findOne(
      {_id: new mongodb.ObjectId(String(id))},
      {projection: {thirdPartyIdentifiers: 1, suspended: 1, isAdmin: 1, CUBE_SUSPENDED: 1}})
    if (!user || user.suspended) return false
    const sub = subject(user)
    if (sub === null) return !admin || Boolean(user.isAdmin)
    if (!sub || bindingChange || user.CUBE_SUSPENDED) return false
    const code = await status(sub)
    if (sessionUser) {
      sessionUser.isAdmin = code === 201
      delete sessionUser.adminRoles
    }
    return code === 201 || (!admin && code === 200)
  } catch {
    return false
  }
}
export function denyCube(req, res) {
  if (req.session) req.session.destroy(() => {})
  return res.status(403).send('Cube ID access denied or temporarily unavailable')
}
