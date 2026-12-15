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
