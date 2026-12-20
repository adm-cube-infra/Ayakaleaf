import redis from '@overleaf/redis-wrapper'
import Settings from '@overleaf/settings'
import { User } from './app/src/models/User.mjs'
import Sessions from './app/src/Features/User/UserSessionsManager.mjs'
import Audit from './app/src/Features/User/UserAuditLogHandler.mjs'
import { enabled, provider, subject, status, syncInterval, validCallback, refreshChannel } from './cube.mjs'

async function syncUser(user) {
  const sub = subject(user)
  if (sub === null) return
  const code = await status(sub)
  // Never persist an outage as an administrative decision.
  if (![200, 201, 403].includes(code)) throw Error('Cube directory unavailable')
  const blocked = code === 403
  const filter = { _id: user._id, thirdPartyIdentifiers: user.thirdPartyIdentifiers }
  if (blocked !== Boolean(user.CUBE_SUSPENDED)) {
    const result = await User.updateOne(
      {...filter, CUBE_SUSPENDED: {$ne: blocked}},
      {$set: {CUBE_SUSPENDED: blocked, CUBE_CLEANUP_PENDING: blocked || Boolean(user.CUBE_CLEANUP_PENDING)}}
    )
    if (!result.modifiedCount) return
    console.info('Cube ID policy', String(user._id), blocked ? 'blocked' : 'restored')
    await Audit.promises.addEntry(user._id,
      blocked ? 'account-suspension' : 'account-suspension-lifted',
      null, '127.0.0.1', {script: 'cube-id', CUBE_LOCAL_SUSPENDED: Boolean(user.suspended)})
  } else if (!user.CUBE_CLEANUP_PENDING) return
  if (blocked || user.CUBE_CLEANUP_PENDING) {
    await Sessions.promises.removeSessionsFromRedis({_id: user._id})
    await User.updateOne({...filter, CUBE_SUSPENDED: blocked}, {$unset: {CUBE_CLEANUP_PENDING: 1}})
  }
}

let refresh
let publisher

export async function handleCallback(req, res) {
  if (!validCallback(req.get('authorization'))) return res.sendStatus(401)
  if (!refresh) return res.sendStatus(503)
  // Ignore the request body. Only IAM's authenticated status response is authoritative.
  refresh()
  try {
    publisher ??= redis.createClient(Settings.redis.pubsub || Settings.redis.web)
    await publisher.publish(refreshChannel, 'refresh')
    return res.sendStatus(202)
  } catch {
    return res.sendStatus(503)
  }
}

export function startSync() {
  if (!enabled || process.env.ENABLED_SERVICES !== 'web') return
  let running = false
  let pending = false
  async function reconcile() {
    pending = true
    if (running) return
    running = true
    try {
      do {
        pending = false
        const cursor = User.find({'thirdPartyIdentifiers.providerId': provider},
          'thirdPartyIdentifiers suspended CUBE_SUSPENDED CUBE_CLEANUP_PENDING').lean().cursor()
        await cursor.eachAsync(syncUser, {parallel: 3, continueOnError: true})
      } while (pending)
    } catch (err) {
      console.error('Cube ID reconciliation failed; retrying', err.name, err.code)
    } finally {
      running = false
    }
  }
  refresh = reconcile
  setInterval(reconcile, syncInterval).unref()
  reconcile()
}
