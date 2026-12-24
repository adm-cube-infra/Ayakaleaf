import { createHmac, timingSafeEqual } from 'node:crypto'

// Keep the ownership key outside MongoDB, independent of OIDC and SLO rotation.
// A DB restore must include credentials from the same deployment.
export async function verifyCubeInstance(db, env = process.env) {
  const id = env.CUBE_INSTANCE_UUID
  const key = env.CUBE_INSTANCE_KEY
  const adopt = env.CUBE_ADOPT_INSTANCE_UUID
  const markers = db.collection('CUBE_INSTANCE')
  const marker = await markers.findOne({ _id: 'site' })
  if (env.CUBE_ENABLED !== 'true') {
    if (marker || id || key || adopt) {
      throw Error('Cube instance requires Cube integration')
    }
    return
  }
  if (
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id ?? '') ||
    id === '00000000-0000-0000-0000-000000000000' ||
    !/^[a-f0-9]{64}$/.test(key ?? '')
  ) {
    throw Error('Invalid CUBE_INSTANCE_UUID or CUBE_INSTANCE_KEY')
  }
  const proof = createHmac('sha256', Buffer.from(key, 'hex')).update(id).digest()
  if (marker) {
    if (
      marker.CUBE_UUID !== id ||
      !/^[a-f0-9]{64}$/.test(marker.CUBE_PROOF ?? '') ||
      !timingSafeEqual(proof, Buffer.from(marker.CUBE_PROOF, 'hex'))
    ) {
      throw Error('Cube instance does not match MongoDB')
    }
    return
  }
  const collections = await db.listCollections({}, { nameOnly: true }).toArray()
  if (collections.some(c => c.name === 'CUBE_INSTANCE')) {
    throw Error('Missing Cube instance marker in existing collection')
  }
  if (adopt) {
    if (adopt !== id || !collections.some(c => c.name === 'users')) {
      throw Error('Invalid legacy Overleaf adoption')
    }
  } else if (collections.length !== 0) {
    throw Error('Unmarked database requires verified offline adoption')
  }
  // A concurrent first boot can fail with duplicate key, never replace a marker.
  await markers.insertOne(
    { _id: 'site', CUBE_UUID: id, CUBE_PROOF: proof.toString('hex') },
    { writeConcern: { w: 'majority' } }
  )
}
