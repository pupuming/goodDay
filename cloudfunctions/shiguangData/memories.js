const TABLE = 'memory_events'
const RECEIPTS = 'memory_requests'
const MEDIA = 'moment_media'
const KIND = 'memory'

function details(row) {
  const { memoryId: id, title, startDate, endDate, place, note, photoIds, revision, createdAt, updatedAt } = row
  return { id, title, startDate, endDate, place, note, photoIds, revision, createdAt, updatedAt }
}

function memoryActions({ db, read, rows, put, change, check, validId, key, hash, dateKey, checkImage, securityCheck }) {
  const active = (row, uid) => row?.ownerId === uid && !row.deletedAt
  const actions = new Set(['listMemories', 'getMemory', 'uploadMemoryPhoto', 'saveMemory', 'getMemoryPhoto', 'deleteMemory'])
  let collectionSetup

  async function ensureCollections() {
    if (!collectionSetup) {
      const pending = Promise.all([TABLE, RECEIPTS].map(async name => {
        try { await db.createCollection(name) }
        catch (error) {
          if (!/already exists|collection.*exist|集合.*已存在/i.test(error.message || '')) throw error
        }
      }))
      const setup = pending.catch(error => {
        if (collectionSetup === setup) collectionSetup = null
        throw error
      })
      collectionSetup = setup
    }
    await collectionSetup
  }

  async function requireAccount(tx, uid) {
    const user = await read(tx, 'users', uid)
    check(user && !user.deletingAccount, '账号尚未就绪，请重新登录')
  }

  function date(value) {
    check(typeof value === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value), '日期格式无效')
    const time = Date.parse(value + 'T12:00:00+08:00')
    check(value >= '0001-01-01' && Number.isFinite(time) && new Date(time + 8 * 3600000).toISOString().slice(0, 10) === value, '请选择有效的日历日期')
    return value
  }

  function text(value, max, message, optional = false) {
    check(typeof value === 'string', message)
    const clean = value.trim()
    check((clean || optional) && Array.from(clean).length <= max, message)
    return clean
  }

  function location(value) {
    if (value == null) return null
    check(typeof value === 'object' && !Array.isArray(value), '地点格式无效')
    const name = text(value.name, 200, '请输入有效的地点名称')
    const { latitude, longitude } = value
    if (latitude == null && longitude == null) return { name }
    check(Number.isFinite(latitude) && Math.abs(latitude) <= 90 && Number.isFinite(longitude) && Math.abs(longitude) <= 180, '地点坐标无效')
    return { name, address: text(value.address ?? '', 512, '地点地址过长', true), latitude, longitude }
  }

  function validSave(input, now) {
    const startDate = date(input.startDate)
    const endDate = date(input.endDate)
    check(startDate <= endDate, '结束日期不能早于开始日期')
    check(endDate <= dateKey(now), '发生日期不能晚于今天')
    check(Number.isSafeInteger(input.expectedRevision) && input.expectedRevision >= 0, '补记版本无效')
    const photoIds = input.photoIds ?? []
    check(Array.isArray(photoIds) && photoIds.length <= 9 && new Set(photoIds).size === photoIds.length, '最多保存 9 张不同的照片')
    photoIds.forEach(validId)
    return { startDate, endDate, title: text(input.title, 40, '请输入 1 至 40 字的标题'),
      note: text(input.note ?? '', 200, '回忆最多 200 字', true), place: location(input.place), photoIds }
  }

  function conflict() {
    const message = '这条记忆已在其他设备更新，请重新载入'
    throw Object.assign(new Error(message), { publicMessage: message, code: 'MEMORY_CONFLICT' })
  }

  function requireVisible(row, uid) {
    if (active(row, uid)) return
    const message = '这条记忆已无法查看'
    throw Object.assign(new Error(message), { publicMessage: message, code: 'MEMORY_GONE' })
  }

  async function upload(uid, memoryKey, content, now) {
    check(typeof content === 'string' && content.length < 850000, '请选择较小的 JPG 或 PNG 照片')
    const photoId = key(KIND, memoryKey, hash(content))
    const current = await read(db, TABLE, memoryKey)
    check(!current || active(current, uid), '这条记忆已删除')
    const existing = await read(db, MEDIA, photoId)
    if (!existing) await checkImage(content, false)
    return db.runTransaction(async tx => {
      await requireAccount(tx, uid)
      const row = await read(tx, TABLE, memoryKey)
      check(!row || active(row, uid), '这条记忆已删除')
      const media = await read(tx, MEDIA, photoId)
      if (media) {
        check(media.kind === KIND && media.memoryKey === memoryKey && media.ownerId === uid && media.securityVersion === 1)
        if (!media.bound) await change(tx, MEDIA, photoId, { createdAt: now })
      } else {
        check(!existing, '照片草稿已过期，请重新提交')
        await put(tx, MEDIA, photoId, { kind: KIND, memoryKey, ownerId: uid, content, securityVersion: 1, createdAt: now })
      }
      return { photoId }
    })
  }

  async function save(uid, openid, memoryId, memoryKey, input, now) {
    const receiptId = key(KIND, memoryKey, validId(input.requestId))
    const fields = validSave(input, now)
    const receipt = await read(db, RECEIPTS, receiptId)
    if (receipt) {
      const current = await read(db, TABLE, memoryKey)
      check(active(current, uid), '这条记忆已删除')
      return { memory: details(current) }
    }
    const content = [fields.title, fields.note, fields.place?.name, fields.place?.address].filter(Boolean).join('\n')
    await securityCheck('msgSecCheck', { openid, version: 2, scene: 3, content }, false)
    return db.runTransaction(async tx => {
      await requireAccount(tx, uid)
      const current = await read(tx, TABLE, memoryKey)
      check(!current || active(current, uid), '这条记忆已删除')
      if (await read(tx, RECEIPTS, receiptId)) return { memory: details(current) }
      if ((current?.revision || 0) !== input.expectedRevision) conflict()
      const media = []
      for (const id of fields.photoIds) media.push(await read(tx, MEDIA, id))
      check(media.every((row, index) => row?.kind === KIND && row.ownerId === uid && row.memoryKey === memoryKey &&
        row.securityVersion === 1 && (!row.bound || current?.photoIds.includes(fields.photoIds[index]))), '有照片已过期或不可用，请重新选择')
      const next = { ...fields, memoryId, ownerId: uid, revision: (current?.revision || 0) + 1, createdAt: current?.createdAt ?? now, updatedAt: now }
      for (const [index, id] of fields.photoIds.entries()) {
        if (!media[index].bound) await change(tx, MEDIA, id, { bound: true })
      }
      for (const id of current?.photoIds || []) {
        if (!fields.photoIds.includes(id)) await tx.collection(MEDIA).doc(id).remove()
      }
      await put(tx, TABLE, memoryKey, next)
      await put(tx, RECEIPTS, receiptId, { memoryKey, ownerId: uid, createdAt: now })
      return { memory: details(next) }
    })
  }

  async function run(action, args, uid, openid, now) {
    await requireAccount(db, uid)
    await ensureCollections()
    if (action === 'listMemories') {
      const own = await rows(TABLE, { ownerId: uid, deletedAt: db.command.exists(false) })
      own.sort((a, b) => b.endDate.localeCompare(a.endDate) || b.createdAt - a.createdAt || a.memoryId.localeCompare(b.memoryId))
      return { memories: own.map(row => {
        const { note, photoIds, ...fields } = details(row)
        return { ...fields, coverPhotoId: photoIds[0] || '', photoCount: photoIds.length }
      }) }
    }
    const memoryId = validId(action === 'saveMemory' ? args[0]?.memoryId : args[0])
    const memoryKey = key(KIND, uid, memoryId)
    if (action === 'uploadMemoryPhoto') return upload(uid, memoryKey, args[1], now)
    if (action === 'saveMemory') return save(uid, openid, memoryId, memoryKey, args[0], now)
    if (action === 'deleteMemory') {
      return db.runTransaction(async tx => {
        await requireAccount(tx, uid)
        const row = await read(tx, TABLE, memoryKey)
        check(row?.ownerId === uid, '这条记忆已无法查看')
        if (!row.deletedAt) await change(tx, TABLE, memoryKey, { deletedAt: now, updatedAt: now })
        return { memoryId }
      })
    }
    const row = await read(db, TABLE, memoryKey)
    requireVisible(row, uid)
    if (action === 'getMemory') return { memory: details(row) }
    const photoId = validId(args[1])
    check(row.photoIds.includes(photoId), '照片已无法查看')
    const media = await read(db, MEDIA, photoId)
    check(media?.kind === KIND && media.bound && media.ownerId === uid && media.memoryKey === memoryKey, '照片已无法查看')
    const latest = await read(db, TABLE, memoryKey)
    check(active(latest, uid) && latest.photoIds.includes(photoId), '照片已无法查看')
    return { content: media.content }
  }

  async function deleteOwned(uid) {
    for (const [table, filter] of [[MEDIA, { kind: KIND, ownerId: uid }], [RECEIPTS, { ownerId: uid }], [TABLE, { ownerId: uid }]]) {
      for (const row of await rows(table, filter)) await db.collection(table).doc(row._id).remove()
    }
  }

  return { actions, run, deleteOwned, ensureCollections }
}

async function purgeMemories(db, now, eligible, batch, clearChildren) {
  const deleted = await batch(db, TABLE, eligible)
  for (const { _id } of deleted.slice(0, 2)) {
    if (!await clearChildren(db, _id, 'memoryKey', [MEDIA, RECEIPTS])) continue
    // Keep a tombstone so a delayed retry cannot restore the memory.
    await db.collection(TABLE).doc(_id).update({ data: {
      purgedAt: now, title: '', note: '', place: null, photoIds: [], startDate: '', endDate: ''
    } })
  }
}

module.exports = { memoryActions, purgeMemories }
