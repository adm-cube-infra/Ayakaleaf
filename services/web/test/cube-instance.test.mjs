import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { verifyCubeInstance } from '../cube-instance.mjs'

const uri = process.env.TEST_CUBE_MONGO_URL
const settings = {
  CUBE_ENABLED: 'true',
  CUBE_INSTANCE_UUID: randomUUID(),
  CUBE_INSTANCE_KEY: 'ab'.repeat(32),
}

test('marker validation rejects malformed credentials before insert', async () => {
  const empty = { collection: () => ({ findOne: async () => null }) }
  await verifyCubeInstance(empty, {})
  for (const change of [
    { CUBE_INSTANCE_UUID: 'invalid' },
    { CUBE_INSTANCE_UUID: '00000000-0000-0000-0000-000000000000' },
    { CUBE_INSTANCE_KEY: '' },
    { CUBE_INSTANCE_KEY: 'xx'.repeat(32) },
  ]) {
    await assert.rejects(verifyCubeInstance(empty, { ...settings, ...change }), /Invalid/)
  }
})

test('MongoDB requires original UUID and independent proof after restart', { skip: !uri }, async () => {
  const { default: mongodb } = await import('mongodb-legacy')
  const client = new mongodb.MongoClient(uri)
  const db = client.db('cube_test_' + randomUUID().replaceAll('-', ''))
  try {
    const other = { ...settings, CUBE_INSTANCE_UUID: randomUUID() }
    const attempts = await Promise.allSettled([
      verifyCubeInstance(db, settings),
      verifyCubeInstance(db, other),
    ])
    assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1)
    const owner = attempts[0].status === 'fulfilled' ? settings : other
    await verifyCubeInstance(db, owner)
    const markers = db.collection('CUBE_INSTANCE')
    const original = await markers.findOne({ _id: 'site' })
    assert.equal(original.CUBE_UUID, owner.CUBE_INSTANCE_UUID)
    const id = randomUUID()
    for (const wrong of [
      {},
      { ...owner, CUBE_INSTANCE_KEY: 'cc'.repeat(32) },
      { ...owner, CUBE_INSTANCE_UUID: id, CUBE_ADOPT_INSTANCE_UUID: id },
    ]) {
      await assert.rejects(verifyCubeInstance(db, wrong))
      assert.deepEqual(await markers.findOne({ _id: 'site' }), original)
    }
    await markers.deleteMany({})
    await assert.rejects(verifyCubeInstance(db, owner), /Missing/)
    await markers.drop()
    await db.collection('users').insertOne({ _id: 'legacy' })
    await assert.rejects(verifyCubeInstance(db, owner), /offline adoption/)
    await assert.rejects(verifyCubeInstance(db, { ...owner, CUBE_ADOPT_INSTANCE_UUID: id }), /Invalid/)
    await verifyCubeInstance(db, { ...owner, CUBE_ADOPT_INSTANCE_UUID: owner.CUBE_INSTANCE_UUID })
    await verifyCubeInstance(db, owner)
    assert.deepEqual(await db.collection('users').findOne({}), { _id: 'legacy' })
  } finally {
    await db.dropDatabase()
    await client.close()
  }
})
