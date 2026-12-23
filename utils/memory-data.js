const cloud = require('./cloud-data')

let generation = 0
let owner = ''
let initialized = false
const photos = new Map()
const pending = new Map()

function unlink(path) {
  try { wx.getFileSystemManager().unlinkSync(path) } catch (_) { /* Already removed. */ }
}

function clear() {
  generation += 1
  owner = ''
  for (const entry of photos.values()) unlink(entry.path)
  photos.clear()
  pending.clear()
}

async function session() {
  const started = generation
  const uid = await getApp().loginToCloud()
  if (started !== generation) throw new Error('账号已变更，请重新登录')
  if (owner && owner !== uid) clear()
  owner = uid
  if (!initialized) {
    initialized = true
    try {
      const dir = wx.env.USER_DATA_PATH
      for (const file of wx.getFileSystemManager().readdirSync(dir)) {
        if (/^sg-memory-[a-f0-9]{32}\.(jpg|png)$/.test(file)) unlink(dir + '/' + file)
      }
    } catch (_) { /* File system unavailable. */ }
  }
  return { uid, generation }
}

function current(actor) {
  return owner === actor.uid && generation === actor.generation
}

async function request(actor, action, ...args) {
  if (!current(actor)) throw new Error('账号已变更，请重新登录')
  const result = await cloud.call(action, ...args)
  if (!current(actor) || result.actorId !== actor.uid) throw new Error('账号已变更，请重新登录')
  return result
}

async function call(action, ...args) {
  return request(await session(), action, ...args)
}

function evict(matches) {
  for (const [id, entry] of photos) {
    if (!matches(entry, id)) continue
    photos.delete(id)
    unlink(entry.path)
  }
  for (const [id, entry] of pending) {
    if (matches(entry, id)) pending.delete(id)
  }
}

function reconcile(memory) {
  const allowed = new Set(memory.photoIds)
  evict((entry, id) => entry.memoryId === memory.id && !allowed.has(id))
  return memory
}

async function list() {
  const { memories } = await call('listMemories')
  const revisions = new Map(memories.map(memory => [memory.id, memory.revision]))
  evict(entry => revisions.get(entry.memoryId) !== entry.revision)
  return memories
}

async function get(id) {
  try {
    return reconcile((await call('getMemory', id)).memory)
  } catch (error) {
    if (error.code === 'MEMORY_GONE') evict(entry => entry.memoryId === id)
    throw error
  }
}

async function save(input) {
  return reconcile((await call('saveMemory', input)).memory)
}

async function upload(id, path) {
  const actor = await session()
  const content = await cloud.readUploadImage(path)
  return (await request(actor, 'uploadMemoryPhoto', id, content)).photoId
}

async function remove(id) {
  await call('deleteMemory', id)
  evict(entry => entry.memoryId === id)
}

async function photo(memoryId, revision, id) {
  const actor = await session()
  const cached = photos.get(id)
  if (cached?.memoryId === memoryId && cached.revision === revision) return cached.path
  const existing = pending.get(id)
  if (existing?.memoryId === memoryId && existing.revision === revision) return existing.task
  const entry = { memoryId, revision }
  entry.task = request(actor, 'getMemoryPhoto', memoryId, id).then(({ content }) => {
    if (pending.get(id) !== entry) throw new Error('照片已更新')
    const ext = content.startsWith('/9j/') ? 'jpg' : 'png'
    const path = wx.env.USER_DATA_PATH + '/sg-memory-' + id + '.' + ext
    wx.getFileSystemManager().writeFileSync(path, content, 'base64')
    photos.set(id, { memoryId, revision, path })
    return path
  })
  pending.set(id, entry)
  try { return await entry.task } finally {
    if (pending.get(id) === entry) pending.delete(id)
  }
}

module.exports = { list, get, save, upload, remove, photo, clear }
