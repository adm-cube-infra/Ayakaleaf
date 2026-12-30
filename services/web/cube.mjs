// OIDC still owns login and linking. Only the existing binding is authoritative.
import https from 'node:https'
import { AsyncLocalStorage } from 'node:async_hooks'

// Bind the selected gateway to a single HTTP request, including OAuth token checks.
const entry = new AsyncLocalStorage()
export function isExternal(host) {
  return Boolean(env.CUBE_EXTERNAL_DOMAIN) && host === (env.CUBE_EXTERNAL_HOST || 'overleaf' + (env.CUBE_HOST_SUFFIX || '') + '.' + env.CUBE_EXTERNAL_DOMAIN)
}
export function cubeEntry(req, res, next) {
  entry.run(isExternal(req.headers.host), next)
}
import { createHash, timingSafeEqual, X509Certificate } from 'node:crypto'
import { checkServerIdentity } from 'node:tls'
import mongodb from 'mongodb-legacy'

const env = process.env
if (!['true', 'false'].includes(env.CUBE_ENABLED ?? 'false')) {
  throw Error('Invalid CUBE_ENABLED')
}
export const enabled = env.CUBE_ENABLED === 'true'
export const provider = env.CUBE_PROVIDER_ID || 'oidc'
const remote = env.CUBE_STATUS_URL
const token = env.CUBE_TOKEN
export const refreshChannel = 'CUBE_OVERLEAF_REFRESH'

export function validCallback(authorization) {
  if (!enabled) return false
  const supplied = Buffer.from(authorization || '')
  const expected = Buffer.from('Bearer ' + token)
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}

if (enabled) {
  if (!remote || !/^[A-Za-z0-9_-]{32,}$/.test(token || '')) {
    throw Error('Configure both CUBE_STATUS_URL and CUBE_TOKEN')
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
  if (!/^[A-Za-z0-9+/]{43}=$/.test(pin) ||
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
function request(path, deadline, sessionHeaders) {
  return new Promise((resolve, reject) => {
    const req = https.request(new URL(path, remote), {
      method: sessionHeaders ? "POST" : "GET",
      headers: { Authorization: 'Bearer ' + token, ...sessionHeaders },
      agent,
      rejectUnauthorized: true,
    }, res => {
      res.resume()
      resolve(res)
    })
    req.on('error', reject)
    req.end()
    const limit = setTimeout(() => req.destroy(Error('Cube ID timeout')), deadline)
    req.once('close', () => clearTimeout(limit))
  })
}

export async function policy(sub, external = false, revision) {
  if (!sub) return { code: 403, cutoff: 0 }
  try {
    const res = await request((external ? '/overleaf/external/' : '/overleaf/') + sub, timeout)
    const code = res.statusCode
    // Older receivers did not send a cutoff. A malformed cutoff is not equivalent to zero.
    const raw = res.headers['x-cube-revoked-through'] ?? '0'
    const cutoff = Number(raw)
    if ((!revision || res.headers['x-cube-revision'] === revision) &&
        res.headers['x-cube-policy'] === String(code) &&
        /^(0|[1-9][0-9]*)$/.test(raw) && Number.isSafeInteger(cutoff)) {
      return { code, cutoff }
    }
  } catch {
    // Fail closed without writing a permanent suspension.
  }
  return { code: 503, cutoff: 0 }
}

export async function status(sub, external, revision) {
  return (await policy(sub, external, revision)).code
}

const maintenanceSessions = new WeakSet()
const expiredSessions = new WeakSet()
export const cubeExpired = session => expiredSessions.has(session)

// Only inspect the token saved server-side by passport after OIDC login.
export async function cubeSession(session, action = 'check', expectedSub) {
  try {
    const claims = JSON.parse(Buffer.from(session.idToken.split('.')[1], 'base64url'))
    if (!claims.cube_session || !claims.sub || (expectedSub && claims.sub !== expectedSub)) return false
    const res = await request('/slo/' + action, timeout, {
      'X-Cube-Subject': claims.sub, 'X-Cube-Session': claims.cube_session,
    })
    if (action === 'check' && res.statusCode === 401) expiredSessions.add(session)
    return res.statusCode === 204
  } catch {
    return false
  }
}

export async function cubeAllowed(id, sessionUser = null, admin = false, bindingChange = false, external = entry.getStore(), session = null) {
  if (!enabled) return true
  try {
    const user = await client.db('sharelatex').collection('users').findOne(
      {_id: new mongodb.ObjectId(String(id))},
      {projection: {thirdPartyIdentifiers: 1, suspended: 1, isAdmin: 1, CUBE_ADMIN: 1, CUBE_SUSPENDED: 1, CUBE_FROZEN: 1,
        CUBE_CLEANUP_PENDING: 1, CUBE_CLEANED_THROUGH: 1}})
    if (!user || user.suspended || user.CUBE_FROZEN) return false
    const sub = subject(user)
    // A session issued before a change of ownership must not cross it.
    if (session && (session.externalAuth === 'oidc') !== (sub !== null)) return false
    if (sub === null) return !admin || Boolean(user.isAdmin)
    if (!sub || bindingChange || user.CUBE_SUSPENDED || user.CUBE_CLEANUP_PENDING) return false
    if (session?.externalAuth === 'oidc' && !await cubeSession(session, 'check', sub)) return false
    const { code, cutoff } = await policy(sub, external)
    if (code === 423 && session) maintenanceSessions.add(session)
    if (![200, 201].includes(code) || cutoff > (user.CUBE_CLEANED_THROUGH ?? 0)) return false
    // First OIDC login can follow the policy callback that predated this user.
    // Only mirror authoritative decisions for the same, unchanged binding.
    if (sessionUser && user.CUBE_ADMIN !== (code === 201)) {
      const result = await client.db('sharelatex').collection('users').updateOne(
        {
          _id: user._id,
          thirdPartyIdentifiers: user.thirdPartyIdentifiers,
          CUBE_ADMIN: user.CUBE_ADMIN ?? null,
          CUBE_SUSPENDED: { $ne: true },
          CUBE_CLEANUP_PENDING: { $ne: true },
          CUBE_FROZEN: { $ne: true },
        },
        { $set: { CUBE_ADMIN: code === 201 } }
      )
      if (!result.matchedCount) {
        // Another request may already have synchronized this exact user.
        const current = await client.db('sharelatex').collection('users').findOne(
          { _id: user._id, thirdPartyIdentifiers: user.thirdPartyIdentifiers,
            CUBE_ADMIN: code === 201, CUBE_SUSPENDED: { $ne: true },
            CUBE_CLEANUP_PENDING: { $ne: true }, CUBE_FROZEN: { $ne: true }, suspended: { $ne: true } },
          { projection: { _id: 1 } }
        )
        if (!current) return false
      }
    }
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
  res.set('Cache-Control', 'no-store')
  if (expiredSessions.has(req.session) && req.method === 'GET' &&
      req.get('Sec-Fetch-Mode') === 'navigate' && req.accepts('html')) {
    // A portal launch can carry an expired browser session from before SLO.
    // Restart only a plain OIDC launch, never a callback or linking request.
    const retry = req.path === '/oidc/login' && Object.keys(req.query).length === 0
    return req.session.destroy(err => {
      if (err) return res.sendStatus(503)
      return res.redirect(retry ? '/oidc/login?retry=1' : '/login')
    })
  }
  if (req.session && !maintenanceSessions.has(req.session)) req.session.destroy(() => {})
  return res.status(403).send('Cube ID access denied or temporarily unavailable')
}
