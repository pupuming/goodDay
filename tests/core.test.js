const test = require('node:test')
const assert = require('node:assert/strict')

const date = require('../utils/date')
const flow = require('../utils/flow')
const { seedLocalStore } = require('./helpers/local-fixture')

test('event pages prefer their route event over a different active event', () => {
  const events = [{ id: 'route-event' }, { id: 'active-event' }]
  assert.equal(flow.resolveEventId('route-event', 'active-event', events), 'route-event')
  assert.equal(flow.resolveEventId('', 'active-event', events), 'active-event')
  assert.equal(flow.resolveEventId('missing', 'active-event', events), '')
  assert.equal(flow.resolveEventId('', 'missing-too', events), 'route-event')
})

test('global composer uses the selected group and never guesses when no target is chosen', () => {
  const events = [{ id: 'one' }, { id: 'two' }]
  assert.equal(flow.resolveComposerTarget(events, 'one', 'two'), 'one')
  assert.equal(flow.resolveComposerTarget(events, '', 'two'), 'two')
  assert.equal(flow.resolveComposerTarget(events, 'two', ''), 'two')
  assert.equal(flow.resolveComposerTarget(events, '', ''), '')
  assert.equal(flow.resolveComposerTarget(events, 'removed', ''), '')
})

test('event phase boundaries are inclusive at start and end', () => {
  const event = { startAt: 1000, endAt: 2000 }
  assert.equal(date.phaseFor(event, 999), 'before')
  assert.equal(date.phaseFor(event, 1000), 'during')
  assert.equal(date.phaseFor(event, 1999), 'during')
  assert.equal(date.phaseFor(event, 2000), 'after')
})

test('countdown clamps past events to zero', () => {
  assert.deepEqual(date.countdown(5000, 5000), { days: 0, hours: 0, minutes: 0, seconds: 0, reached: true })
  assert.deepEqual(date.countdown(0, 1000), { days: 0, hours: 0, minutes: 0, seconds: 0, reached: true })
  assert.deepEqual(date.countdown(90061000, 0), { days: 1, hours: 1, minutes: 1, seconds: 1, reached: false })
})

test('date labels are stable for local device time', () => {
  const value = new Date(2026, 11, 24, 10, 5).getTime()
  assert.equal(date.localDay(value), '2026-12-24')
  assert.equal(date.localDay(new Date(2026, 11, 24, 0, 0).getTime()), '2026-12-24')
  assert.equal(date.formatDate(value), '12月24日')
  assert.equal(date.formatDate(value, { year: true }), '2026年12月24日')
  assert.equal(date.formatDate(value, { time: true }), '12月24日 10:05')
  assert.equal(date.durationLabel(value, value + 86400000), '12月24日 — 12月25日')
})

test('local test fixture adds a moment exactly once per call', () => {
  const values = new Map()
  global.wx = {
    getStorageSync(key) { return values.get(key) },
    setStorageSync(key, value) { values.set(key, value) }
  }
  const store = require('../utils/store')
  seedLocalStore(store)
  const initial = store.getEvents()
  assert.equal(initial.length, 2)
  assert.equal(initial[0].memberIds.length, 2)
  assert.equal(store.getEvents().length, 2)

  const event = store.getEvent(initial[0].id)
  assert.equal(store.upsertEvent({ ...event, title: '无权修改' }, 'test-companion'), false)
  assert.equal(store.getEvent(event.id).title, event.title)
  assert.equal(store.upsertEvent({ ...event, title: '创建者修改' }, 'test-owner'), true)
  assert.equal(store.getEvent(event.id).title, '创建者修改')

  const moment = { id: 'test-moment', phaseAtCreation: 'before', createdAt: 5, images: [] }
  assert.equal(store.addMoment(event.id, { ...moment, authorId: 'test-owner' }, 'test-owner'), true)
  assert.equal(store.getEvent(event.id).moments[0].id, 'test-moment')
  assert.equal(store.addMoment(event.id, { ...moment, id: 'outsider', authorId: 'outsider' }, 'outsider'), false)
  assert.equal(store.updateMoment(event.id, 'test-moment', { text: 'updated' }, 'test-owner'), true)
  assert.equal(store.getEvent(event.id).moments[0].text, 'updated')
  assert.equal(store.updateMoment(event.id, 'test-moment', { text: 'unauthorized' }, 'test-companion'), false)
  assert.equal(store.deleteMoment(event.id, 'test-moment', 'test-owner'), true)
  assert.ok(store.getEvent(event.id).moments[0].deletedAt)
  assert.equal(store.addMoment('missing', moment, 'test-owner'), false)

  assert.equal(store.getDailyMood(event.id, '2026-12-12'), null)
  assert.equal(store.saveDailyMood(event.id, '2026-12-12', '期待'), true)
  assert.deepEqual(store.getDailyMood(event.id, '2026-12-12').mood, '期待')
  assert.equal(store.saveDailyMood(event.id, '2026-12-12', '开心'), true)
  assert.equal(store.getDailyMood(event.id, '2026-12-12').mood, '开心')
  assert.equal(store.getDailyMood(event.id, '2026-12-13'), null)
  assert.equal(store.getDailyMood('another-event', '2026-12-12'), null)
  assert.equal(store.saveDailyMood(event.id, '2026-12-12', '不在选项内'), false)

  assert.equal(store.togglePreparation(event.id, 'camera'), true)
  assert.equal(store.getEvent(event.id).prepItems.find(item => item.id === 'camera').completed, true)
  assert.equal(store.getEvent(event.id).anticipationCount, 89)
  assert.equal(store.setMemberStatus(event.id, 'test-owner', '已经出门 ✈️'), true)
  assert.equal(store.getEvent(event.id).memberStatuses.find(item => item.userId === 'test-owner').status, '已经出门 ✈️')
  assert.equal(store.setMemberStatus(event.id, 'test-companion', '冒充状态'), false)
  assert.equal(store.setMemberStatus(event.id, 'test-owner', '一二三四五六七八九'), false)
  assert.equal(store.setMemberStatus(event.id, 'test-owner', ''), true)
  assert.equal(store.getEvent(event.id).memberStatuses.some(item => item.userId === 'test-owner'), false)
  assert.equal(store.toggleMomentLike(event.id, 'moment-1', 'test-owner'), true)
  assert.ok(store.getEvent(event.id).moments.find(item => item.id === 'moment-1').likedBy.includes('test-owner'))
  assert.equal(store.addMomentComment(event.id, 'moment-1', { id: 'test-owner', name: '测试账号' }, '一路顺风'), true)
  assert.equal(store.getEvent(event.id).moments.find(item => item.id === 'moment-1').comments[0].text, '一路顺风')
  assert.equal(store.saveSettings({ theme: 'dark' }), true)
  assert.equal(store.getSettings().theme, 'dark')
})

test('existing local data receives neutral defaults without synthetic demo content', () => {
  const values = new Map()
  global.wx = { getStorageSync(key) { return values.get(key) }, setStorageSync(key, value) { values.set(key, value) }, removeStorageSync(key) { values.delete(key) } }
  const store = require('../utils/store')
  store.saveState({ user: { id: 'legacy-user', name: '用户' }, companions: [], events: [{ id: 'legacy-event', creatorId: 'legacy-user', memberIds: ['legacy-user'], startAt: 500, endAt: 1000, moments: [{ id: 'legacy-moment', authorId: 'legacy-user', images: [] }] }], memories: [] })
  store.ensureSeedData()
  const event = store.getEvent('legacy-event')
  assert.deepEqual(event.prepItems, [])
  assert.equal(event.anticipationCount, 0)
  assert.deepEqual(event.memberStatuses, [])
  assert.deepEqual(event.moments[0].likedBy, [])
  assert.deepEqual(event.moments[0].comments, [])
  assert.deepEqual(store.getMemberEvents().map(item => item.id), ['legacy-event'])
})

test('event invitations stop at eight members', () => {
  const values = new Map()
  global.wx = {
    getStorageSync(key) { return structuredClone(values.get(key)) },
    setStorageSync(key, value) { values.set(key, structuredClone(value)) }
  }
  const store = require('../utils/store')
  seedLocalStore(store)
  const state = store.getState()
  const event = { id: 'invite-cap-test', title: '测试相聚', creatorId: state.user.id, memberIds: [state.user.id], startAt: 1, endAt: 2, moments: [] }
  assert.equal(store.upsertEvent(event, state.user.id), true)
  for (let count = 2; count <= 8; count += 1) {
    const result = store.joinEvent(event.id)
    assert.equal(result.ok, true)
    assert.equal(result.count, count)
    assert.equal(store.getEventMembers(store.getEvent(event.id)).length, count)
  }
  assert.deepEqual(store.joinEvent(event.id), { ok: false, reason: 'full', count: 8 })
  assert.equal(store.getEvent(event.id).memberIds.length, 8)
})

test('本地照片只落一颗，取消和重试继续复用原爱心记录', () => {
  const values = new Map()
  global.wx = {
    getStorageSync: key => structuredClone(values.get(key)),
    setStorageSync: (key, value) => values.set(key, structuredClone(value))
  }
  const store = require('../utils/store')
  seedLocalStore(store)
  const userId = store.getState().user.id
  const id = 'local-anticipation'
  assert.equal(store.upsertEvent({ id, creatorId: userId, memberIds: [userId], moments: [] }, userId), true)
  const moment = { id: 'picture', authorId: userId, images: ['photo.jpg'] }
  assert.equal(store.addMoment(id, moment, userId), true)
  assert.equal(store.getEvent(id).anticipationCount, 3)
  assert.equal(store.getEvent(id).anticipationHearts.length, 1)
  store.setMomentLike(id, moment.id, true, 'like-first')
  store.setMomentLike(id, moment.id, false, 'unlike')
  store.setMomentLike(id, moment.id, true, 'like-first')
  assert.equal((store.getEvent(id).moments[0].likedBy || []).length, 0)
  store.setMomentLike(id, moment.id, true, 'like-second')
  store.deleteMoment(id, moment.id, userId)
  store.addMoment(id, moment, userId)
  const event = store.getEvent(id)
  assert.equal(event.anticipationCount, 5)
  assert.equal(event.moments.filter(item => !item.deletedAt).length, 0)
  assert.deepEqual(event.anticipationHearts.map(heart => heart.sequence), [1, 2, 3])
  assert.ok(event.anticipationHearts.every(heart => heart.color === event.memberColors[userId]))
})
