let state = null
let loading = null
let serial = Promise.resolve()
const photoIds = new Map()
const files = new Map()
const pending = new Map()

async function call(action, ...args) {
  const { result } = await wx.cloud.callFunction({ name: 'shiguangData', data: { action, args } })
  if (!result?.ok) throw Object.assign(new Error(result?.error || '云端连接失败'), { publicMessage: result?.error })
  return result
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
  try { return await task } finally { pending.delete(id) }
}

let active = new Set()
let galleries = []

function accept(next) {
  active = new Set()
  galleries = []
  for (const event of next.events) {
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

function queue(task) {
  const result = serial.then(task)
  serial = result.catch(() => {})
  return result
}

function refresh() {
  if (loading) return loading
  loading = queue(async () => {
    try {
      const [id, result] = await Promise.all([getApp().loginToCloud(), call('snapshot')])
      if (id !== result.state.user.id) throw new Error('账号已变更，请重启')
      accept(result.state)
      return true
    } catch (error) {
      accept({ events: [] })
      state = null
      wx.showToast({ title: '同步失败，请下拉重试', icon: 'none' })
      return false
    } finally { loading = null }
  })
  return loading
}

function write(action, ...args) {
  return queue(async () => {
    try {
      const result = await call(action, ...args)
      if (result.refreshRequired) result.state = (await call('snapshot')).state
      if (result.state) accept(result.state)
      return result
    } catch (error) {
      wx.showToast({ title: error.message || '云端保存失败，请重试', icon: 'none' })
      return false
    }
  })
}

async function upload(eventId, path) {
  if (photoIds.has(path)) return photoIds.get(path)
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
  return (await call('upload', eventId, content)).file
}

// 卡片冷启动时先完成微信账号建档，加入与状态回读在一次云函数调用中完成。
function joinByCode(code) {
  return queue(async () => {
    const uid = await getApp().loginToCloud()
    const joined = await call('join', code)
    const next = joined.state || (await call('snapshot')).state
    if (uid !== next.user.id || !next.events.some(e => e.id === joined.eventId && e.memberIds.includes(uid))) {
      throw new Error('暂时无法读取相聚')
    }
    accept(next)
    return joined.eventId
  })
}

module.exports = { joinByCode, refresh, write, upload, loadPhotos, getState: () => state }
