// OIDC still owns login and linking. Only the existing binding is authoritative.
import http from 'node:http'
import https from 'node:https'
import { createHash, X509Certificate } from 'node:crypto'
import { checkServerIdentity } from 'node:tls'
import fs from 'node:fs'
import mongodb from 'mongodb-legacy'

const env = process.env
if (!['true', 'false'].includes(env.CUBE_ENABLED ?? 'false')) {
  throw Error('Invalid CUBE_ENABLED')
}
export const enabled = env.CUBE_ENABLED === 'true'
export const provider = env.CUBE_PROVIDER_ID || 'oidc'
const socketPath = env.CUBE_SOCKET || '/cube/status.sock'
const remote = enabled && env.CUBE_STATUS_URL
const token = env.CUBE_STATUS_TOKEN
if (remote || (enabled && token)) {
  if (!remote || !/^[A-Za-z0-9_-]{32,}$/.test(token || '')) {
    throw Error('Configure both CUBE_STATUS_URL and CUBE_STATUS_TOKEN')
  }
  const url = new URL(remote)
  if (url.protocol !== 'https:' || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/') {
    throw Error('CUBE_STATUS_URL must be an HTTPS origin')
  }
}
const pin = env.CUBE_TLS_SPKI_SHA256
let agent
if (enabled && pin) {
  if (!remote || !/^[A-Za-z0-9+/]{43}=$/.test(pin) ||
      Buffer.from(pin, 'base64').toString('base64') !== pin) {
    throw Error('CUBE_TLS_SPKI_SHA256 requires HTTPS and a base64 SHA-256 digest')
  }
  // Keep pinned connections separate from the shared HTTPS pool.
  agent = new https.Agent({
    keepAlive: true,
    checkServerIdentity(host, cert) {
      const error = checkServerIdentity(host, cert)
      if (error) return error
      const key = new X509Certificate(cert.raw).publicKey
      const spki = key.export({ type: 'spki', format: 'der' })
      if (createHash('sha256').update(spki).digest('base64') !== pin) {
        return Error('Cube ID public key mismatch')
      }
    },
  })
}
const signalDir = env.CUBE_SIGNAL_DIR || '/cube-events'
function duration(key, fallback) {
  const n = Number(env[key] || fallback)
  if (!Number.isInteger(n) || n < 250 || n > 300000) throw Error('Invalid ' + key)
  return n
}
const timeout = duration('CUBE_TIMEOUT_MS', 5000)
export const syncInterval = duration('CUBE_SYNC_MS', 30000)
export const sessionInterval = duration('CUBE_RECHECK_MS', 10000)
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
    const path = '/overleaf/' + sub
    function receive(res) {
      res.resume()
      // A gateway error (including its own 403) is never a policy decision.
      if (remote && res.headers['x-cube-policy'] !== String(res.statusCode)) {
        return resolve(503)
      }
      resolve(res.statusCode)
    }
    const req = remote
      ? https.get(new URL(path, remote), {
          headers: { Authorization: 'Bearer ' + token },
          agent,
          rejectUnauthorized: true,
        }, receive)
      : http.get({ socketPath, path }, receive)
    req.on('error', () => resolve(503))
    const limit = setTimeout(() => req.destroy(), timeout)
    req.once('close', () => clearTimeout(limit))
  })
}
export function onSignal(callback) {
  if (!enabled || remote) return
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
