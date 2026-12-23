const test = require('node:test')
const assert = require('node:assert/strict')
const { setup } = require('./helpers/cloud-fixture')
const date = require('../utils/date')
const map = require('../utils/memory-map')

const DAY = 86400000
const today = date.businessDay()
const yesterday = date.businessDay(Date.now() - DAY)
const jpeg = '/9j/AQ=='
const photo2 = '/9j/Ag=='
const draft = (patch = {}) => ({
  memoryId: 'private-trip', requestId: 'first-save', expectedRevision: 0,
  title: '鼓浪屿散步', startDate: yesterday, endDate: today, ...patch
})

test('same-account reads, real business dates, ownership, and separation from shared events', async () => {
  const call = setup()
  for (const input of [
    draft({ title: '   ' }), draft({ startDate: '2023-02-29' }),
    draft({ startDate: today, endDate: yesterday }),
    draft({ endDate: date.businessDay(Date.now() + DAY) }),
    draft({ place: { name: '厦门', longitude: 180 } })
  ]) assert.equal((await call('甲', 'saveMemory', input)).ok, false)

  const saved = await call('甲', 'saveMemory', draft({ place: { name: '鼓浪屿' } }))
  assert.equal(saved.memory.revision, 1)
  assert.equal((await call('甲', 'getMemory', saved.memory.id)).memory.endDate, today)
  assert.equal((await call('甲', 'snapshot')).state.events.length, 0)
  assert.equal((await call('甲', 'listMemories')).memories[0].place.name, '鼓浪屿')
  assert.equal((await call('乙', 'listMemories')).memories.length, 0)
  assert.equal((await call('乙', 'getMemory', saved.memory.id)).code, 'MEMORY_GONE')
  assert.equal((await call('乙', 'deleteMemory', saved.memory.id)).ok, false)
  assert.equal((await call('乙', 'saveMemory', draft({ expectedRevision: 1 }))).code, 'MEMORY_CONFLICT')
})

test('photo staging, moderation, reference checks, ordering, and continued reads after editing', async () => {
  let block = true
  const call = setup({
    msgSecCheck: async () => ({ errCode: 0, result: { suggest: block ? 'risky' : 'pass' } }),
    imgSecCheck: async () => ({ errCode: block ? 87014 : 0 })
  })
  const id = draft().memoryId
  assert.equal((await call('甲', 'uploadMemoryPhoto', id, jpeg)).ok, false)
  assert.equal((await call('甲', 'saveMemory', draft())).ok, false)
  block = false
  const first = (await call('甲', 'uploadMemoryPhoto', id, jpeg)).photoId
  const second = (await call('甲', 'uploadMemoryPhoto', id, photo2)).photoId
  const foreign = (await call('乙', 'uploadMemoryPhoto', id, jpeg)).photoId
  assert.equal((await call('甲', 'uploadMemoryPhoto', id, jpeg)).photoId, first)
  assert.equal((await call('甲', 'getMemoryPhoto', id, first)).ok, false)
  assert.equal((await call('甲', 'saveMemory', draft({ photoIds: [first, foreign] }))).ok, false)
  assert.equal((await call('甲', 'listMemories')).memories.length, 0)
  assert.equal((await call('甲', 'saveMemory', draft({ photoIds: [second, first], note: '吹晚风' }))).ok, true)
  const [card] = (await call('甲', 'listMemories')).memories
  assert.equal(card.coverPhotoId, second)
  assert.equal(card.photoCount, 2)
  assert.equal(card.note, undefined)
  assert.equal((await call('乙', 'getMemoryPhoto', id, first)).ok, false)
  assert.equal((await call('甲', 'getMemoryPhoto', id, first)).content, jpeg)
  const updated = await call('甲', 'saveMemory', draft({ requestId: 'edit-save', expectedRevision: 1, photoIds: [first] }))
  assert.deepEqual([...updated.memory.photoIds], [first])
  assert.equal((await call('甲', 'getMemoryPhoto', id, second)).ok, false)
  assert.equal(call.tables.get('moment_media').has(second), false)
})

test('retries survive competing edits and delete tombstones, and cleanup removes old or abandoned media', async () => {
  const call = setup()
  const id = draft().memoryId
  const pending = (await call('甲', 'uploadMemoryPhoto', id, jpeg)).photoId
  const bound = (await call('甲', 'uploadMemoryPhoto', id, photo2)).photoId
  const created = await Promise.all([
    call('甲', 'saveMemory', draft({ photoIds: [bound] })),
    call('甲', 'saveMemory', draft({ photoIds: [bound] }))
  ])
  assert.deepEqual(created.map(result => result.memory.revision), [1, 1])
  const edit = draft({ requestId: 'edit-first', expectedRevision: 1, title: '新的标题', photoIds: [bound] })
  const revisions = await Promise.all([
    call('甲', 'saveMemory', edit),
    call('甲', 'saveMemory', { ...edit, requestId: 'edit-other' })
  ])
  assert.equal(revisions.filter(result => result.ok).length, 1)
  assert.equal(revisions.find(result => !result.ok).code, 'MEMORY_CONFLICT')
  const winner = revisions[0].ok ? edit : { ...edit, requestId: 'edit-other' }
  assert.equal((await call('甲', 'saveMemory', winner)).memory.revision, 2)
  call.advance(2 * DAY)
  await call.cleanup()
  assert.equal(call.tables.get('moment_media').has(pending), false)
  assert.equal((await call('甲', 'getMemoryPhoto', id, bound)).ok, true)
  assert.equal((await call('甲', 'deleteMemory', id)).ok, true)
  assert.equal((await call('甲', 'deleteMemory', id)).ok, true)
  assert.equal((await call('甲', 'getMemoryPhoto', id, bound)).ok, false)
  call.advance(31 * DAY)
  for (let i = 0; i < 3; i++) await call.cleanup()
  assert.equal(call.tables.get('moment_media').has(bound), false)
  assert.equal((await call('甲', 'saveMemory', draft())).ok, false)
})

test('account deletion removes private records, receipts and pending photos', async () => {
  const call = setup()
  await call('甲', 'saveMemory', draft())
  await call('甲', 'uploadMemoryPhoto', 'unsaved', jpeg)
  await call('乙', 'saveMemory', draft())
  assert.equal((await call('甲', 'accountDeletionStatus')).createdEvents.length, 0)
  assert.equal((await call('甲', 'deleteAccount')).ok, true)
  assert.equal((await call('甲', 'listMemories')).memories.length, 0)
  assert.equal((await call('乙', 'listMemories')).memories.length, 1)
  assert.equal(call.tables.get('moment_media').size, 0)
  assert.equal(call.tables.get('memory_requests').size, 1)
})

test('personal memories merge by event day and creation time and only mapped places get markers', () => {
  const shared = map.buildMemoryEvents([
    { id: 'trip', title: '相聚', memberIds: ['me'], startAt: 100, endAt: date.businessDateTime(today, '00:00:00'), createdAt: 10 }
  ], 'me', Date.now())
  const memories = map.mergeMemoryEvents(shared, [
    { id: 'text-place', title: '手填地点', startDate: yesterday, endDate: yesterday, createdAt: 30, place: { name: '厦门' } },
    { id: 'map-place', title: '地图地点', startDate: yesterday, endDate: today, createdAt: 20,
      place: { name: '鼓浪屿', latitude: 24.45, longitude: 118.07 } }
  ])
  assert.deepEqual(memories.map(memory => memory.id), ['memory:map-place', 'trip', 'memory:text-place'])
  assert.equal(memories[0].completed, true)
  assert.equal(memories[2].placesLabel, '厦门')
  assert.deepEqual(Object.values(map.toMapOverlays(memories).eventForMarker), ['memory:map-place'])
})

test('photo permission refusal unlocks the form and an ambiguous save retries the same submission', async t => {
  const memoryData = require('../utils/memory-data')
  const calls = []
  let redirected
  t.mock.method(memoryData, 'save', async input => {
    calls.push(input)
    if (calls.length === 1) throw new Error('network timeout')
    return { ...input, id: input.memoryId, revision: 1 }
  })
  const { wx, Page } = global
  t.after(() => Object.assign(global, { wx, Page }))
  global.wx = {
    getStorageSync: () => null, showToast() {},
    requirePrivacyAuthorize: ({ fail }) => fail(),
    redirectTo: ({ url }) => { redirected = url }
  }
  let page
  global.Page = definition => {
    page = { ...definition, setData: function (fields) { Object.assign(this.data, fields) } }
  }
  require('../pages/memory-record/index')
  page.onLoad({})
  assert.equal(page.data.startDate, yesterday)
  page.addPhotos()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(page.data.choosing, false)
  page.field({ currentTarget: { dataset: { field: 'title' } }, detail: { value: '补记相聚' } })
  await page.save()
  assert.equal(page.data.uncertain, true)
  assert.equal(page.data.title, '补记相聚')
  assert.equal(redirected, undefined)
  await Promise.all([page.save(), page.save()])
  assert.equal(calls.length, 2)
  assert.equal(calls[0].requestId, calls[1].requestId)
  assert.match(redirected, /^\/pages\/memory-record\/index\?id=/)
})
