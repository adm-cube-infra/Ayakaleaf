import redis from '@overleaf/redis-wrapper'
import Settings from '@overleaf/settings'
import { db } from './app/src/infrastructure/mongodb.mjs'
import { User } from './app/src/models/User.mjs'
import Sessions from './app/src/Features/User/UserSessionsManager.mjs'
import Audit from './app/src/Features/User/UserAuditLogHandler.mjs'
import { enabled, provider, subject, status, syncInterval, validCallback, refreshChannel } from './cube.mjs'

async function syncUser(user, revision) {
  const sub = subject(user)
  if (sub === null) return
  const code = await status(sub, false, revision)
  // Never persist an outage as an administrative decision.
  if (![200, 201, 403].includes(code)) throw Error('Cube directory unavailable')
  const blocked = code === 403
  const admin = code === 201
  const filter = { _id: user._id, thirdPartyIdentifiers: user.thirdPartyIdentifiers }
  if (blocked !== Boolean(user.CUBE_SUSPENDED)) {
    const result = await User.updateOne(
      {...filter, CUBE_SUSPENDED: {$ne: blocked}},
      {$set: {CUBE_ADMIN: admin, CUBE_SUSPENDED: blocked, CUBE_CLEANUP_PENDING: blocked || Boolean(user.CUBE_CLEANUP_PENDING)}}
    )
    if (!result.modifiedCount) throw Error('Cube binding changed')
    console.info('Cube ID policy', String(user._id), blocked ? 'blocked' : 'restored')
    await Audit.promises.addEntry(user._id,
      blocked ? 'account-suspension' : 'account-suspension-lifted',
      null, '127.0.0.1', {script: 'cube-id', CUBE_LOCAL_SUSPENDED: Boolean(user.suspended)})
  } else if (admin !== user.CUBE_ADMIN) {
    // Display only. Request authorization continues to use live IAM status.
    const result = await User.updateOne(filter, { $set: { CUBE_ADMIN: admin } })
    if (!result.matchedCount) throw Error('Cube binding changed')
  }
  if (blocked || user.CUBE_CLEANUP_PENDING) {
    // A temporary sync failure must not resurrect a token after reactivation.
    // Recheck the binding before retrying cleanup for a suspended user.
    if (!await User.exists({ ...filter, CUBE_SUSPENDED: blocked })) {
      throw Error('Cube binding changed')
    }
    await db.oauthAccessTokens.deleteMany({
      type: 'personal_access_token',
      scope: 'git_bridge',
      user_id: { $in: [String(user._id), user._id] },
    })
    await Sessions.promises.removeSessionsFromRedis({_id: user._id})
    const cleaned = await User.updateOne({...filter, CUBE_SUSPENDED: blocked}, {$unset: {CUBE_CLEANUP_PENDING: 1}})
    if (!cleaned.matchedCount) throw Error('Cube binding changed')
  }
}

let refresh
let publisher

export async function handleCallback(req, res) {
  if (!validCallback(req.get('authorization'))) return res.sendStatus(401)
  if (!refresh) return res.sendStatus(503)
  // Ignore the request body. Only IAM's authenticated status response is authoritative.
  const revision = req.get('x-cube-revision')
  if (revision !== undefined && !/^[1-9][0-9]{0,15}$/.test(revision)) {
    return res.sendStatus(400)
  }
  try {
    publisher ??= redis.createClient(Settings.redis.pubsub || Settings.redis.web)
    await publisher.publish(refreshChannel, 'refresh')
    if (!revision) {
      refresh()
      return res.sendStatus(202)
    }
    if (!(await refresh(revision))) return res.sendStatus(503)
    return res.status(200).type('text/plain').send(revision)
  } catch {
    return res.sendStatus(503)
  }
}

export function startSync() {
  if (!enabled || process.env.ENABLED_SERVICES !== 'web') return
  // A callback arriving mid-scan must wait for a new pass. Coalesce
  // identical requests, and fail closed if IAM advances during a scan.
  let running
  let queued
  function reconcile(revision) {
    if (running) {
      if (!queued) {
        queued = {revision, promise: running.then(() => {
          queued = undefined
          return reconcile(revision)
        })}
      }
      return queued.revision === revision ? queued.promise : Promise.resolve(false)
    }
    running = scan(revision).finally(() => { running = undefined })
    return running
  }
  async function scan(revision) {
    try {
      const cursor = User.find({'thirdPartyIdentifiers.providerId': provider},
        'thirdPartyIdentifiers suspended CUBE_ADMIN CUBE_SUSPENDED CUBE_CLEANUP_PENDING').lean().cursor()
      await cursor.eachAsync(user => syncUser(user, revision), {parallel: 3, continueOnError: true})
      return true
    } catch (err) {
      console.error('Cube ID reconciliation failed; retrying', err.name, err.code)
      return false
    }
  }
  refresh = reconcile
  setInterval(reconcile, syncInterval).unref()
  reconcile()
}
