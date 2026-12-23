const { DEFAULT_CROP } = require('./event-cover')

let state = null
// 退出后，新会话不再接受前一批请求的结果（包括失败回调）。
let session = 0
let loading = null
let serial = Promise.resolve()
const photoIds = new Map()
const coverCache = new Map()
const coverPending = new Map()
function discardCover(key) {
  const image = coverCache.get(key)
  coverCache.delete(key)
  if (image?.local) {
    try { wx.getFileSystemManager().unlinkSync(image.src) } catch (_) {}
  }
}
function clearCovers() {
  for (const key of coverCache.keys()) discardCover(key)
}
const files = new Map()
const pending = new Map()

async function call(action, ...args) {
  const started = session
  const { result } = await wx.cloud.callFunction({
    name: 'shiguangData',
    data: { action, args, timezoneOffset: new Date().getTimezoneOffset() }
  })
  if (started !== session) throw new Error('账号已变更，请重新登录')
  if (!result?.ok) throw Object.assign(new Error(result?.error || '云端连接失败'), {
    publicMessage: result?.error, code: result?.code
  })
  return result
}

async function getInviteQRCode(eventId, code, envVersion) {
  return call('inviteQRCode', eventId, code, envVersion)
}

async function photoPath(eventId, id) {
  if (files.has(id)) return files.get(id)
  if (pending.has(id)) return pending.get(id)
  const task = call('photo', eventId, id).then(({ content }) => {
    if (!active.has(id)) throw new Error('照片已移除')
    const ext = content.startsWith('/9j/') ? 'jpg' : 'png'
    const path = wx.env.USER_DATA_PATH + '/sg-' + id + '.' + ext
    wx.getFileSystemManager().writeFileSync(path, content, 'base64')
    photoIds.set(path, id)
    files.set(id, path)
    return path
  })
  pending.set(id, task)
  try { return await task } finally { if (pending.get(id) === task) pending.delete(id) }
}

// 只在当前账号的内存中缓存头像，同一个版本合并请求。
const avatarCache = new Map()
let memberAvatars = new Map()
function avatarKey(user) {
  return user?.avatarVersion ? user.id + ':' + user.avatarVersion : ''
}

function requestAvatar(user, eventId) {
  const key = avatarKey(user)
  const existing = avatarCache.get(user.id)
  if (existing?.key === key) return existing.request
  const args = eventId ? [user.avatarVersion, user.id, eventId] : [user.avatarVersion]
  const request = call('avatar', ...args).then(result => {
    if (result.id !== user.id || result.version !== user.avatarVersion || !result.content) throw new Error('头像已更新')
    return 'data:image/jpeg;base64,' + result.content
  }).catch(error => {
    if (avatarCache.get(user.id)?.request === request) avatarCache.delete(user.id)
    throw error
  })
  avatarCache.set(user.id, { key, request })
  return request
}

async function showAvatar(page) {
  const user = state?.user
  const key = avatarKey(user)
  const current = () => key === avatarKey(state?.user) && getCurrentPages().slice(-1)[0] === page
  if (page.avatarKey !== key) {
    page.avatarKey = key
    page.setData({ avatarSrc: '' })
  }
  if (!key) return
  try {
    const src = await requestAvatar(user)
    if (current() && page.data.avatarSrc !== src) page.setData({ avatarSrc: src })
  } catch (error) { /* 保留默认头像 */ }
}

function memberAvatar(id) {
  return state?.user && id === state.user.id ? { user: state.user } : memberAvatars.get(id)
}

async function showAvatars(page, ids, isVisible = () => getCurrentPages().slice(-1)[0] === page) {
  const viewerId = state?.user?.id
  const keys = new Map()
  const jobs = []
  for (const id of new Set(ids)) {
    const entry = memberAvatar(id)
    const key = avatarKey(entry?.user)
    if (!key) continue
    keys.set(id, key)
    jobs.push(entry)
  }
  const previous = page.profileAvatarKeys
  page.profileAvatarKeys = keys
  const clear = {}
  for (const [id, key] of previous || []) {
    if (keys.get(id) !== key || page.profileAvatarViewer !== viewerId) clear['profileAvatars.u' + id] = ''
  }
  page.profileAvatarViewer = viewerId
  if (Object.keys(clear).length) page.setData(clear)
  await Promise.all(jobs.map(async ({ user, eventId }) => {
    const id = user.id
    try {
      const src = await requestAvatar(user, eventId)
      const key = keys.get(id)
      if (state?.user?.id === viewerId && avatarKey(memberAvatar(id)?.user) === key &&
          page.profileAvatarKeys.get(id) === key && isVisible() &&
          page.data.profileAvatars?.['u' + id] !== src) {
        page.setData({ ['profileAvatars.u' + id]: src })
      }
    } catch (error) { /* 保留默认头像 */ }
  }))
}

function saveProfile(field, value) {
  const id = state?.user?.id
  const started = session
  return queue(async () => {
    if (!id || id !== state?.user?.id || id !== await getApp().loginToCloud() || started !== session) throw new Error('请重新登录')
    const result = await call('saveProfile', field, value)
    if (result.id !== id || started !== session) throw new Error('账号已变更，请重启')
    const user = { ...state.user }
    if (field === 'name') {
      user.name = result.name
      for (const event of state.events) {
        for (const moment of event.moments) {
          if (moment.authorId === id) moment.authorName = user.name
          for (const comment of moment.comments || []) {
            if (comment.authorId === id) comment.authorName = user.name
          }
        }
      }
    } else {
      user.avatarVersion = result.avatarVersion
      if (value) avatarCache.set(id, { key: avatarKey(user), request: Promise.resolve('data:image/jpeg;base64,' + value) })
      else avatarCache.delete(id)
    }
    state.user = user
    return user
  })
}

let active = new Set()
let galleries = []

// Points and hearts form one append-only snapshot for a single event.
function newerAnticipation(previous, incoming) {
  if (!previous) return incoming
  const previousCount = previous.anticipationCount || 0
  const incomingCount = incoming.anticipationCount || 0
  if (previousCount > incomingCount ||
      (previousCount === incomingCount &&
       (previous.anticipationHearts?.length || 0) > (incoming.anticipationHearts?.length || 0))) return previous
  return incoming
}
function copyAnticipation(target, source) {
  target.anticipationCount = source.anticipationCount
  target.anticipationHearts = source.anticipationHearts
  target.anticipationLegacyHearts = source.anticipationLegacyHearts
}

function accept(next) {
  const firstSnapshot = !state?.user && Boolean(next.user)
  active = new Set()
  galleries = []
  memberAvatars = new Map()
  const previousEvents = new Map(state?.user?.id === next.user?.id
    ? (state?.events || []).map(event => [event.id, event]) : [])
  const companions = new Map((next.companions || []).map(user => [user.id, user]))
  for (const event of next.events) {
    const current = newerAnticipation(previousEvents.get(event.id), event)
    if (current !== event) copyAnticipation(event, current)
    for (const id of event.memberIds || []) {
      const user = companions.get(id)
      if (user?.avatarVersion) memberAvatars.set(id, { user, eventId: event.id })
    }
    for (const moment of event.moments) {
      const ids = moment.images
      ids.forEach(id => active.add(id))
      moment.images = ids.map(id => files.get(id)).filter(Boolean)
      moment.imagesPending = moment.images.length < ids.length
      if (moment.imagesPending) galleries.push({ eventId: event.id, moment, ids })
    }
  }
  for (const [id, path] of files) {
    if (active.has(id)) continue
    files.delete(id)
    photoIds.delete(path)
    try { wx.getFileSystemManager().unlinkSync(path) } catch (error) { /* 已由微信清理 */ }
  }
  if (firstSnapshot) {
    try {
      const fs = wx.getFileSystemManager()
      for (const name of fs.readdirSync(wx.env.USER_DATA_PATH)) {
        const match = /^sg-(?:cover-)?([a-f0-9]{32})\.(jpg|png)$/.exec(name)
        if (!match) continue
        // New sessions reauthorize every photo before reading it from the server.
        try { fs.unlinkSync(wx.env.USER_DATA_PATH + '/' + name) } catch (_) {}
      }
    } catch (_) { /* 文件系统可能不可用 */ }
  }
  if (state?.user?.id !== next.user?.id) {
    avatarCache.clear()
    clearCovers()
    coverPending.clear()
  }
  const visibleCovers = new Set((next.events || []).filter(event => event.customCoverVersion)
    .map(event => String(next.user?.id) + ':' + event.id + ':' + event.customCoverVersion))
  for (const key of coverCache.keys()) if (!visibleCovers.has(key.split('#')[0])) discardCover(key)
  for (const [id, { key }] of avatarCache) {
    const user = next.user?.id === id ? next.user : memberAvatars.get(id)?.user
    if (avatarKey(user) !== key) avatarCache.delete(id)
  }
  state = next
}

// 只在展示照片的页面加载，旧请求不得覆盖刷新或退出后的状态。
async function loadPhotos(page, visible, render) {
  const snapshot = state
  const wanted = new Set(visible.map(item => item.id))
  const jobs = []
  const selected = galleries.filter(g => wanted.has(g.moment.id) && g.moment.imagesPending)
  for (const g of selected) {
    for (const id of g.ids) if (!files.has(id)) jobs.push([g.eventId, id])
  }
  if (!selected.length) return
  const visibleNow = () => {
    const stack = getCurrentPages()
    return state === snapshot && stack[stack.length - 1] === page
  }
  let index = 0
  async function worker() {
    while (index < jobs.length && visibleNow()) {
      try { await photoPath(...jobs[index++]) } catch (error) { /* 下拉时重新加载 */ }
    }
  }
  await Promise.all([worker(), worker(), worker()])
  if (!visibleNow()) return
  let failed = false
  for (const { ids, moment } of selected) {
    moment.images = ids.map(id => files.get(id)).filter(Boolean)
    moment.imagesPending = false
    moment.imageLoadFailed = moment.images.length < ids.length
    if (moment.imageLoadFailed) failed = true
  }
  render()
  if (failed) wx.showToast({ title: '部分照片未加载，请下拉重试', icon: 'none' })
}

async function showEventCover(page, event, field, onLoad, imageId = '') {
  if (typeof field === 'function') onLoad = field
  if (typeof onLoad !== 'function') onLoad = () => {}
  const userId = state?.user?.id
  const current = () => state?.user?.id === userId &&
    state?.events.some(item => item.id === event?.id && (item.customCoverVersion || '') === (event.customCoverVersion || ''))
  const visible = () => current() && !page.detached && getCurrentPages().slice(-1)[0] === page
  if (!userId || !event?.customCoverVersion) {
    if (visible()) onLoad({ src: '', crop: DEFAULT_CROP })
    return
  }
  const version = event.customCoverVersion
  const key = String(userId) + ':' + event.id + ':' + version + (imageId ? '#' + imageId : '')
  try {
    let image = coverCache.get(key)
    if (!image) {
      let request = coverPending.get(key)
      if (!request) {
        request = call('eventCover', event.id, version, imageId)
          .then(result => {
            if (result.actorId !== userId || result.eventId !== event.id || result.version !== version ||
                (imageId && result.imageId !== imageId) || !current()) throw new Error('封面已更新')
            if (imageId) {
              const ext = result.content.startsWith('/9j/') ? 'jpg' : 'png'
              const src = wx.env.USER_DATA_PATH + '/sg-cover-' + imageId + '.' + ext
              wx.getFileSystemManager().writeFileSync(src, result.content, 'base64')
              return { src, local: true, crop: result.crop }
            }
            return {
              src: 'data:image/' + (result.content.startsWith('/9j/') ? 'jpeg' : 'png') + ';base64,' + result.content,
              crop: result.crop || DEFAULT_CROP
            }
          })
        coverPending.set(key, request)
      }
      try { image = await request } finally {
        if (coverPending.get(key) === request) coverPending.delete(key)
      }
      if (current()) coverCache.set(key, image)
      else if (image.local) {
        try { wx.getFileSystemManager().unlinkSync(image.src) } catch (_) {}
      }
    }
    if (visible()) onLoad(image)
  } catch (_) {
    if (visible()) onLoad({ src: '', crop: DEFAULT_CROP })
  }
}

function queue(task) {
  const result = serial.then(task)
  serial = result.catch(() => {})
  return result
}

function refresh() {
  if (loading) return loading
  const started = session
  loading = queue(async () => {
    try {
      if (started !== session) return false
      const [id, result] = await Promise.all([getApp().loginToCloud(), call('snapshot')])
      if (started !== session) return false
      if (id !== result.state.user.id) throw new Error('账号已变更，请重启')
      accept(result.state)
      return true
    } catch (error) {
      if (started !== session) return false
      accept({ events: [] })
      state = null
      wx.showToast({ title: '同步失败，请下拉重试', icon: 'none' })
      return false
    } finally { if (started === session) loading = null }
  })
  return loading
}

function clearSession() {
  session++
  accept({ events: [] })
  state = null
  loading = null
  serial = Promise.resolve()
  avatarCache.clear()
  memberAvatars.clear()
  clearCovers()
  coverPending.clear()
  files.clear()
  photoIds.clear()
  pending.clear()
}

function accountDeletionStatus() { return call('accountDeletionStatus') }
function deleteAccount() { return call('deleteAccount') }

const commentWrites = new Set(['addMomentComment', 'updateMomentComment', 'deleteMomentComment', 'setCommentLike'])

async function recoverCommentThread(eventId, momentId) {
  const viewerId = state?.user?.id
  const event = state?.events.find(item => item.id === eventId)
  const moment = event?.moments.find(item => item.id === momentId)
  if (!viewerId || !moment) return false
  const { actorId, thread } = await call('commentThread', eventId, momentId)
  if (actorId !== viewerId || thread?.eventId !== eventId || thread.momentId !== momentId) return false
  moment.comments = thread.comments
  copyAnticipation(event, newerAnticipation(event, thread))
  return true
}

async function coverContent(path) {
  const fs = wx.getFileSystemManager()
  const readImage = filePath => new Promise((resolve, reject) => {
    fs.readFile({ filePath, encoding: 'base64', success: result => resolve(result.data), fail: reject })
  })
  let content = await readImage(path)
  for (const quality of [70, 40, 20]) {
    if (content.length < 850000 && /^\/9j\//.test(content)) break
    const compressed = await new Promise((resolve, reject) => {
      wx.compressImage({ src: path, quality, compressedWidth: 1440, success: resolve, fail: reject })
    })
    content = await readImage(compressed.tempFilePath)
  }
  if (content.length >= 850000 || !/^\/9j\//.test(content)) {
    wx.showToast({ title: '请选择较小的 JPG 或 PNG 照片', icon: 'none' })
    return false
  }
  return content
}

async function saveEventCovers(eventId, items, revision) {
  const actor = state?.user?.id
  if (!actor || items.length > 6) return false
  const event = state.events.find(item => item.id === eventId)
  if (!event || (event.coverRevision || event.customCoverVersion || '') !== revision) {
    throw Object.assign(new Error('封面已被其他成员更新'), { publicMessage: '封面已被其他成员更新', code: 'COVER_CONFLICT' })
  }
  const list = []
  for (const item of items) {
    let id = item.id
    if (item.path) {
      const content = await coverContent(item.path)
      if (!content || actor !== state?.user?.id) return false
      const result = await call('uploadEventCover', eventId, content)
      if (actor !== state?.user?.id || result.actorId !== actor) return false
      id = result.file
    }
    list.push({ id, crop: item.crop })
  }
  return write('saveEventCovers', eventId, list, revision)
}

function applyDailyMoodWrite(result) {
  if (!state?.user?.id || state.user.id !== result.actorId) return false
  const { dailyMoodChange: change, dailyMoodPromptDate } = result
  if (!change && !dailyMoodPromptDate) return false
  if (change) {
    const userId = state.user.id
    const { date, mood } = change
    const hasShared = Object.prototype.hasOwnProperty.call(change, 'shared')
    const shared = hasShared ? change.shared !== false : true
    state.moods = (state.moods || []).filter(item => item.userId !== userId || item.date !== date)
    for (const event of state.events || []) {
      event.dailyMoods = (event.dailyMoods || []).filter(item => item.userId !== userId || item.date !== date)
    }
    state.user.dailyMood = mood || ''
    state.user.dailyMoodDate = date
    state.user.dailyMoodTimezoneOffset = result.dailyMoodPromptTimezoneOffset
    state.user.dailyMoodShared = shared
    if (mood) {
      state.moods.push(hasShared ? { ...change, userId, shared } : { ...change, userId })
      for (const event of state.events || []) {
        if (event.memberIds?.includes(userId) && shared) {
          event.dailyMoods.push(hasShared ? { userId, date, mood, shared } : { userId, date, mood })
        }
      }
    }
  }
  if (dailyMoodPromptDate) {
    state.dailyMoodPromptDate = dailyMoodPromptDate
    state.dailyMoodPromptTimezoneOffset = result.dailyMoodPromptTimezoneOffset
  }
  return true
}

function write(action, ...args) {
  const started = session
  const coverWrite = action === 'saveEventCovers'
  const coverActor = coverWrite ? state?.user?.id : null
  return queue(async () => {
    let result
    const actor = state?.user?.id
    const validActor = id => !actor || !id || actor === id
    try {
      if (started !== session) return false
      if (coverWrite && actor !== coverActor) return false
      result = await call(action, ...args)
      if (started !== session) return false
      if (coverWrite && state?.user?.id !== actor) return false
      if (!validActor(result.actorId || result.state?.user?.id)) {
        accept({ events: [] })
        state = null
        throw new Error('账号已变更，请重启')
      }
    } catch (error) {
      if (started !== session) return false
      if (coverWrite) throw Object.assign(error, { coverResultUnknown: !error.publicMessage })
      if (action !== 'deleteEvent') wx.showToast({ title: error.message || '云端保存失败，请重试', icon: 'none' })
      return false
    }

    if (coverWrite) {
      const event = state?.events.find(item => item.id === args[0])
      if (!event || started !== session || state?.user?.id !== actor) return false
      for (const key of coverCache.keys()) {
        if (key.startsWith(String(actor) + ':' + event.id + ':')) discardCover(key)
      }
      event.customCovers = result.customCovers || []
      event.customCoverVersion = result.coverVersion || ''
      event.customCoverCrop = result.crop || null
      event.coverRevision = result.coverRevision || ''
      return result
    }

    if (result.refreshRequired) {
      const receipt = result.anticipation
      const event = receipt && state?.events.find(item => item.id === receipt.eventId)
      if (event?.memberIds?.includes(actor) && result.actorId === actor) {
        copyAnticipation(event, newerAnticipation(event, receipt))
      }
      if (commentWrites.has(action)) {
        try {
          if (await recoverCommentThread(args[0], args[1])) return started === session && { ...result, refreshRequired: false }
        } catch (_) { /* 再尝试同步相聚快照 */ }
      }
      if (started !== session) return false
      try {
        const next = (await call('snapshot')).state
        if (started !== session) return false
        if (coverWrite && state?.user?.id !== actor) return false
        if (!validActor(next.user.id)) throw new Error('账号已变更，请重启')
        result.state = next
      } catch (error) {
        if (started !== session) return false
        if (applyDailyMoodWrite(result)) return { ...result, refreshRequired: false }
        if (coverWrite && state?.user?.id === actor && result.coverVersion !== undefined) {
          const event = state?.events.find(item => item.id === args[0])
          if (event) {
            discardCover(String(actor) + ':' + event.id + ':' + event.customCoverVersion)
            event.customCoverVersion = result.coverVersion
            event.customCoverCrop = result.coverVersion ? result.crop : null
            event.coverRevision = result.coverRevision
            event.customCovers = result.customCovers
            result.refreshRequired = false
          }
        }
        if (result.refreshRequired) wx.showToast({ title: '已保存，列表待同步，请下拉刷新', icon: 'none' })
        return result
      }
    }
    if (result.state) accept(result.state)
    return result
  })
}

async function readUploadImage(path) {
  const fs = wx.getFileSystemManager()
  const readImage = filePath => new Promise((resolve, reject) => {
    fs.readFile({ filePath, encoding: 'base64', success: r => resolve(r.data), fail: reject })
  })
  let content = await readImage(path)
  for (const quality of [70, 40, 20]) {
    if (content.length < 850000 && /^(\/9j\/|iVBORw0KGgo)/.test(content)) break
    const compressed = await new Promise((resolve, reject) => {
      wx.compressImage({ src: path, quality, compressedWidth: 1440, success: resolve, fail: reject })
    })
    content = await readImage(compressed.tempFilePath)
  }
  if (content.length >= 850000 || !/^(\/9j\/|iVBORw0KGgo)/.test(content)) throw new Error('请选择较小的 JPG 或 PNG 照片')
  return content
}

async function upload(eventId, path, requestId) {
  if (photoIds.has(path)) return photoIds.get(path)
  const started = session
  const content = await readUploadImage(path)
  if (started !== session) throw new Error('账号已变更，请重新登录')
  return (await call('upload', eventId, content, requestId)).file
}

// 卡片冷启动时先完成微信账号建档，加入与状态回读在一次云函数调用中完成。
function joinByCode(code) {
  const started = session
  return queue(async () => {
    const uid = await getApp().loginToCloud()
    if (started !== session) throw new Error('请重新登录')
    const joined = await call('join', code)
    if (started !== session) throw new Error('请重新登录')
    const next = joined.state || (await call('snapshot')).state
    if (started !== session || uid !== next.user.id || !next.events.some(e => e.id === joined.eventId && e.memberIds.includes(uid))) {
      throw new Error('暂时无法读取相聚')
    }
    accept(next)
    return joined.eventId
  })
}

module.exports = { showAvatar, showAvatars, showEventCover, saveEventCovers, saveProfile, getInviteQRCode, accountDeletionStatus, deleteAccount, clearSession, joinByCode, refresh, write, upload, loadPhotos, call, readUploadImage, getState: () => state }
