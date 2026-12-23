const test = require('node:test')
const assert = require('node:assert/strict')
const cloud = require('../utils/cloud-data')
const cropper = require('../utils/avatar-crop')

test('头像按账号和版本缓存，迟到的图片不会覆盖新头像，切换账号清除旧图', async () => {
  let user = { id: 'alice', name: '甲', avatarVersion: 'v1' }
  const page = { data: {}, setData(values) { Object.assign(this.data, values) } }
  let finish, requests = 0
  global.getCurrentPages = () => [page]
  global.getApp = () => ({ loginToCloud: async () => user.id })
  global.wx = { cloud: { callFunction: async ({ data }) => {
    if (data.action === 'snapshot') return { result: { ok: true, state: { user: { ...user }, events: [] } } }
    if (data.action === 'avatar') {
      requests++
      return new Promise(resolve => { finish = () => resolve({ result: { ok: true, id: 'alice', version: 'v1', content: 'old' } }) })
    }
    assert.equal(data.action, 'saveProfile')
    user.avatarVersion = 'v2'
    return { result: { ok: true, id: 'alice', avatarVersion: 'v2' } }
  } } }
  await cloud.refresh()
  const old = cloud.showAvatar(page)
  await cloud.saveProfile('avatar', 'new')
  await cloud.showAvatar(page)
  finish()
  await old
  await cloud.refresh()
  await cloud.showAvatar(page)
  assert.equal(requests, 1)
  assert.equal(page.data.avatarSrc, 'data:image/jpeg;base64,new')
  user = { id: 'bob', name: '乙' }
  await cloud.refresh()
  await cloud.showAvatar(page)
  assert.equal(page.data.avatarSrc, '')
})

test('横图竖图及缩放拖到边缘后都能铺满 512 方图', () => {
  for (const [width, height] of [[1920, 1080], [600, 1800], [128, 128]]) {
    for (const zoom of [1, 2.5, 3]) {
      const ctx = { fillRect() {}, drawImage(image, x, y, w, h) {
        assert.ok(x <= 0 && y <= 0 && x + w >= 512 && y + h >= 512)
        assert.ok(Math.abs(w / h - width / height) < 1e-8)
      } }
      cropper.draw({ canvas: { getContext: () => ctx }, image: { width, height }, x: 4000, y: -4000, zoom })
    }
  }
})

test('动态头像合并重复请求，换头像后忽略旧响应，移除成员后清理图片', async () => {
  const peerId = '303a'
  const snapshot = { user: { id: 'alice' }, companions: [{ id: peerId, avatarVersion: 'old' }],
    events: [{ id: 'group', memberIds: ['alice', peerId], moments: [] }] }
  const page = { data: { profileAvatars: {} }, setData(patch) {
    for (const [path, value] of Object.entries(patch)) this.data.profileAvatars[path.split('.')[1]] = value
  } }
  global.getCurrentPages = () => [page]
  global.getApp = () => ({ loginToCloud: async () => snapshot.user.id })
  const requests = []
  let finishOld
  global.wx = { cloud: { callFunction: async ({ data }) => {
    if (data.action === 'snapshot') return { result: { ok: true, state: structuredClone(snapshot) } }
    assert.equal(data.action, 'avatar')
    const [version, id, eventId] = data.args
    assert.equal(id, peerId)
    assert.equal(eventId, 'group')
    requests.push(version)
    const response = { result: { ok: true, id, version, content: version } }
    if (version === 'old') return new Promise(resolve => { finishOld = () => resolve(response) })
    return response
  } } }
  await cloud.refresh()
  const pending = cloud.showAvatars(page, [peerId, peerId])
  const duplicate = cloud.showAvatars(page, [peerId])
  snapshot.companions[0].avatarVersion = 'new'
  await cloud.refresh()
  await cloud.showAvatars(page, [peerId])
  finishOld()
  await Promise.all([pending, duplicate])
  assert.deepEqual(requests, ['old', 'new'])
  assert.equal(page.data.profileAvatars['u' + peerId], 'data:image/jpeg;base64,new')
  snapshot.events[0].memberIds.pop()
  await cloud.refresh()
  await cloud.showAvatars(page, [peerId])
  assert.equal(page.data.profileAvatars['u' + peerId], '')
})

test('云端确认写入后补读超时，客户端保留已提交回执和旧快照', async () => {
  const cloudPath = require.resolve('../utils/cloud-data')
  delete require.cache[cloudPath]
  const cloud = require(cloudPath)
  const notices = []
  let first = true
  global.getApp = () => ({ loginToCloud: async () => 'alice' })
  global.wx = {
    showToast: ({ title }) => notices.push(title),
    cloud: { callFunction: async ({ data }) => {
      if (data.action === 'addMoment') {
        return { result: { ok: true, actorId: 'alice', refreshRequired: true, momentId: 'saved' } }
      }
      if (!first) throw new Error('补读超时')
      first = false
      return { result: { ok: true, state: { user: { id: 'alice' }, events: [] } } }
    } }
  }
  assert.equal(await cloud.refresh(), true)
  const outcome = await cloud.write('addMoment', 'event', { id: 'draft-1' })
  assert.equal(outcome.momentId, 'saved')
  assert.equal(outcome.refreshRequired, true)
  assert.equal(cloud.getState().user.id, 'alice')
  assert.match(notices[0], /已保存.*待同步/)
})

test('今日心情写入成功后补读超时，按回执更新心情并保留同伴、状态与头像', async () => {
  const cloudPath = require.resolve('../utils/cloud-data')
  delete require.cache[cloudPath]
  const cloud = require(cloudPath)
  const date = '2026-12-16'
  const user = { id: 'alice', avatarVersion: 'current-avatar' }
  const memberStatuses = [{ userId: 'alice', status: '准备出发' }]
  const peerMood = { userId: 'bob', date, mood: '忙碌' }
  const trip = { id: 'trip', memberIds: ['alice', 'bob'], moments: [], memberStatuses, dailyMoods: [peerMood] }
  const other = { id: 'other', memberIds: ['alice'], moments: [], dailyMoods: [] }
  let first = true
  global.getApp = () => ({ loginToCloud: async () => 'alice' })
  global.wx = {
    showToast() {},
    cloud: { callFunction: async ({ data: { action } }) => {
      if (action === 'snapshot') {
        if (!first) throw new Error('补读超时')
        first = false
        return { result: { ok: true, state: { user, moods: [], events: [trip, other] } } }
      }
      return { result: {
        ok: true, actorId: 'alice', refreshRequired: true, dailyMoodPromptDate: date,
        dailyMoodPromptTimezoneOffset: 480,
        dailyMoodChange: { date, mood: action === 'saveDailyMood' ? '期待' : '' }
      } }
    } }
  }
  assert.equal(await cloud.refresh(), true)
  assert.equal((await cloud.write('saveDailyMood', date, '期待', 480)).refreshRequired, false)
  assert.deepEqual(trip.dailyMoods, [peerMood, { userId: 'alice', date, mood: '期待' }])
  assert.equal(cloud.getState().user.dailyMood, '期待')
  assert.equal(cloud.getState().user.dailyMoodDate, date)
  assert.equal(cloud.getState().dailyMoodPromptDate, date)
  assert.equal(cloud.getState().user.avatarVersion, 'current-avatar')
  assert.deepEqual(trip.memberStatuses, [{ userId: 'alice', status: '准备出发' }])
  assert.deepEqual(other.dailyMoods, [{ userId: 'alice', date, mood: '期待' }])
  assert.equal((await cloud.write('removeDailyMood', date, 480)).refreshRequired, false)
  assert.deepEqual(trip.dailyMoods, [peerMood])
  assert.deepEqual(other.dailyMoods, [])
  assert.equal(cloud.getState().user.dailyMood, '')
  assert.equal(cloud.getState().user.dailyMoodDate, date)
  assert.deepEqual(cloud.getState().moods, [])
  assert.equal(cloud.getState().dailyMoodPromptDate, date)
})

test('评论提交后整场快照不可用时，仅合并云端确认的单条评论列表', async () => {
  const cloudPath = require.resolve('../utils/cloud-data')
  delete require.cache[cloudPath]
  const data = require(cloudPath)
  const calls = []
  const heart = { id: 'comment-heart', userId: 'alice', color: '#D83B68', sequence: 1 }
  const snapshot = { user: { id: 'alice' }, events: [{
    id: 'group', anticipationCount: 2,
    moments: [{ id: 'post', images: [], comments: [] }, { id: 'other', images: [], comments: [{ id: 'old' }] }]
  }] }
  global.getApp = () => ({ loginToCloud: async () => 'alice' })
  global.wx = {
    showToast() {},
    cloud: { callFunction: async ({ data: request }) => {
      calls.push(request.action)
      if (request.action === 'snapshot') return { result: { ok: true, state: structuredClone(snapshot) } }
      if (request.action === 'addMomentComment') return { result: { ok: true, actorId: 'alice', refreshRequired: true } }
      assert.deepEqual(request.args, ['group', 'post'])
      return { result: { ok: true, actorId: 'alice', thread: {
        eventId: 'group', momentId: 'post', anticipationCount: 3, anticipationLegacyHearts: 0,
        anticipationHearts: [heart], comments: [{ id: 'new', text: '已发布' }]
      } } }
    } }
  }
  assert.equal(await data.refresh(), true)
  const result = await data.write('addMomentComment', 'group', 'post', { id: 'alice' }, '已发布', '', 'request-1')
  assert.equal(result.refreshRequired, false)
  const event = data.getState().events[0]
  assert.equal(event.anticipationCount, 3)
  assert.deepEqual(event.anticipationHearts, [heart])
  assert.equal(event.moments[0].comments[0].id, 'new')
  assert.equal(event.moments[1].comments[0].id, 'old')
  assert.deepEqual(calls, ['snapshot', 'addMomentComment', 'commentThread'])
  assert.equal(await data.refresh(), true)
  assert.equal(data.getState().events[0].anticipationCount, 3)
  assert.deepEqual(data.getState().events[0].anticipationHearts, [heart])
})

test('自定义相聚封面按版本缓存，并忽略退出页面后的迟到图片', async t => {
  const cloudPath = require.resolve('../utils/cloud-data')
  delete require.cache[cloudPath]
  const data = require(cloudPath)
  let finish
  const event = { id: 'group', customCoverVersion: 'v1', moments: [] }
  global.getApp = () => ({ loginToCloud: async () => 'alice' })
  global.wx = { showToast() {}, cloud: { callFunction: ({ data: request }) => {
    if (request.action === 'snapshot') return Promise.resolve({ result: { ok: true, state: { user: { id: 'alice' }, events: [event] } } })
    return new Promise(resolve => { finish = () => resolve({ result: { ok: true, actorId: 'alice', eventId: 'group', version: 'v1', content: '/9j/jpeg', crop: { zoom: 1.5, x: 42, y: 61 } } }) })
  } } }
  await data.refresh()
  let visible = true
  const page = {}
  const updates = []
  global.getCurrentPages = () => visible ? [page] : []
  const pending = data.showEventCover(page, event, 'heroImage', result => updates.push(result))
  visible = false
  finish()
  await pending
  assert.equal(updates.length, 0)

  visible = true
  await data.showEventCover(page, event, result => updates.push(result))
  assert.equal(updates.length, 1)
  assert.equal(updates[0].src, 'data:image/jpeg;base64,/9j/jpeg')
  assert.deepEqual(updates[0].crop, { zoom: 1.5, x: 42, y: 61 })
})

test('封面保存按确认回执更新本地事件，不再读取整场快照', async t => {
  const cloudPath = require.resolve('../utils/cloud-data')
  delete require.cache[cloudPath]
  const data = require(cloudPath)
  const event = { id: 'group', memberIds: ['alice'], moments: [], customCoverVersion: '', coverRevision: 'r1' }
  let snapshotCalls = 0
  let saveCalls = 0
  global.getApp = () => ({ loginToCloud: async () => 'alice' })
  global.wx = { showToast() {}, cloud: { callFunction: async ({ data: request }) => {
    if (request.action === 'snapshot') {
      snapshotCalls++
      return { result: { ok: true, state: { user: { id: 'alice' }, events: [event] } } }
    }
    assert.equal(request.action, 'saveEventCovers')
    saveCalls++
    return { result: { ok: true, actorId: 'alice', coverVersion: 'v2', coverRevision: 'r2',
      customCovers: [{ id: 'cover-1', crop: { zoom: 1, x: 50, y: 50 } }], crop: { zoom: 1, x: 50, y: 50 } } }
  } } }
  assert.equal(await data.refresh(), true)
  await assert.rejects(data.saveEventCovers('group', [{ path: '/tmp/new-cover.jpg', crop: { zoom: 1, x: 50, y: 50 } }], 'stale'),
    error => error.code === 'COVER_CONFLICT')
  assert.equal(saveCalls, 0)
  const saved = await data.saveEventCovers('group', [{ id: 'cover-1', crop: { zoom: 1, x: 50, y: 50 } }], 'r1')
  assert.equal(saved.coverVersion, 'v2')
  assert.equal(snapshotCalls, 1)
  assert.equal(data.getState().events[0].customCovers[0].id, 'cover-1')
  assert.equal(data.getState().events[0].coverRevision, 'r2')
})
