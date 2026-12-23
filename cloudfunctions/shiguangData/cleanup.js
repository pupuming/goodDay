const { purgeMemories } = require('./memories')
const DAY = 86400000
const RETENTION = 30 * DAY
const BATCH_SIZE = 8

async function batch(db, collection, filter) {
  const { data } = await db.collection(collection).where(filter).field({ _id: true }).limit(BATCH_SIZE).get()
  return data
}

async function clearChildren(db, parentId, field, collections) {
  for (const collection of collections) {
    const rows = await batch(db, collection, { [field]: parentId })
    if (!rows.length) continue
    for (const row of rows) await db.collection(collection).doc(row._id).remove()
    return false
  }
  return true
}

async function purgeDeleted(db, now, read) {
  const eligible = { deletedAt: db.command.lte(now - RETENTION), purgedAt: db.command.exists(false) }

  const moments = await batch(db, 'moments', eligible)
  for (const { _id } of moments.slice(0, 2)) {
    if (!await clearChildren(db, _id, 'momentId', ['moment_media', 'moment_comments', 'moment_likes'])) continue
    const doc = db.collection('moments').doc(_id)
    // Keep the original ID so a delayed retry cannot recreate a deleted dynamic.
    await doc.update({ data: {
      purgedAt: now, text: '', images: [], stopId: '', locationName: '', mood: '', authorNameAtCreation: ''
    } })
  }

  const events = await batch(db, 'events', eligible)
  for (const { _id } of events.slice(0, 2)) {
    const children = ['moment_media', 'moment_comments', 'moment_likes', 'moments',
      'event_stops', 'preparations', 'daily_moods', 'invites', 'event_members', 'anticipation_scores']
    if (!await clearChildren(db, _id, 'eventId', children)) continue
    if (!await read(db, 'events', _id)) continue
    await db.collection('events').doc(_id).update({ data: {
      purgedAt: now, title: '', subtitle: '', stopIds: [], memberIds: [], coverImage: '', customCovers: [], customCoverContent: '', customCoverVersion: '', customCoverCrop: null, coverRevision: ''
    } })
  }
}

async function cleanup(db, now, read) {
  const age = db.command.lte(now - DAY)
  const pending = await batch(db, 'moment_media', { createdAt: age, momentId: db.command.exists(false), bound: db.command.exists(false) })
  for (const { _id } of pending) {
    // An older draft can still be submitted while cleanup runs.
    await db.runTransaction(async tx => {
      const row = await read(tx, 'moment_media', _id)
      if (row && !row.bound && !row.momentId && row.createdAt <= now - DAY) await tx.collection('moment_media').doc(_id).remove()
    })
  }
  await purgeDeleted(db, now, read)
  await purgeMemories(db, now, { deletedAt: db.command.lte(now - RETENTION), purgedAt: db.command.exists(false) }, batch, clearChildren)
}

module.exports = { cleanup }
