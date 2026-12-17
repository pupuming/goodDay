const test = require('node:test')
const assert = require('node:assert/strict')
const store = require('../utils/store')
const navigation = require('../utils/navigation')
const { buildMemoryEvents } = require('../utils/memory-map')
const { seedLocalStore } = require('./helpers/local-fixture')

function seed() {
  const values = new Map()
  global.wx = {
    getStorageSync(key) { return structuredClone(values.get(key)) },
    setStorageSync(key, value) { values.set(key, structuredClone(value)) }
  }
  return seedLocalStore(store)
}

test('deleting an event removes it from member lists and memory and invalidates its active ID', () => {
  const user = seed()
  const event = store.getEvent('fixture-memory-event')
  assert.ok(buildMemoryEvents(store.getMemberEvents(), user.id).some(item => item.id === event.id))
  store.setActiveEventId(event.id)
  assert.equal(store.deleteEvent(event.id, 'buddy-he'), false)
  assert.equal(store.getActiveEventId(), event.id)
  assert.equal(store.deleteEvent(event.id, user.id), true)
  assert.equal(store.getEvent(event.id), null)
  assert.equal(store.getActiveEventId(), '')
  assert.ok(!store.getMemories().some(item => item.eventId === event.id))
  assert.ok(!buildMemoryEvents(store.getMemberEvents(), user.id).some(item => item.id === event.id))
  store.ensureSeedData()
  assert.equal(store.getEvent(event.id), null)
})

test('responses can only be edited or removed by their author and deleted moments reject mutations', () => {
  const user = seed()
  const eventId = 'fixture-event'
  const momentId = 'moment-1'
  const getMoment = () => store.getEvent(eventId).moments.find(item => item.id === momentId)
  assert.equal(store.addMomentComment(eventId, 'missing', user, '回应'), false)
  assert.equal(store.addMomentComment(eventId, momentId, user, '回应'), true)
  const commentId = getMoment().comments[0].id
  assert.equal(store.updateMomentComment(eventId, momentId, commentId, 'buddy-he', '修改'), false)
  assert.equal(store.deleteMomentComment(eventId, momentId, commentId, 'buddy-he'), false)
  assert.equal(store.updateMomentComment(eventId, momentId, commentId, user.id, '修改'), true)
  assert.equal(getMoment().comments[0].text, '修改')
  assert.equal(store.deleteMomentComment(eventId, momentId, commentId, user.id), true)
  assert.deepEqual(getMoment().comments, [])
  assert.equal(store.deleteMoment(eventId, momentId, user.id), true)
  assert.equal(store.updateMoment(eventId, momentId, { text: '修改' }, user.id), false)
  assert.equal(store.toggleMomentLike(eventId, momentId, user.id), false)
})

test('removing a local companion preserves existing membership and the creator can manage event members', () => {
  const user = seed()
  const eventId = 'fixture-event'
  assert.equal(store.saveCompanion('', '小夏', user.id), true)
  const companion = store.getCompanions().find(item => item.name === '小夏')
  assert.equal(store.saveCompanion(companion.id, '夏夏', user.id), true)
  assert.equal(store.joinEvent(eventId, companion.id).ok, true)
  assert.equal(store.joinEvent(eventId, companion.id).ok, false)
  assert.equal(store.removeCompanion(companion.id, user.id), true)
  assert.ok(!store.getCompanions().some(item => item.id === companion.id))
  assert.ok(store.getEventMembers(store.getEvent(eventId)).some(item => item.name === '夏夏'))
  assert.equal(store.removeEventMember(eventId, user.id, user.id), false)
  assert.equal(store.removeEventMember(eventId, companion.id, 'buddy-he'), false)
  assert.equal(store.removeEventMember(eventId, companion.id, user.id), true)
  assert.ok(!store.getEvent(eventId).memberIds.includes(companion.id))
})

test('cleared moods and deleted preparation items stay removed after reload', () => {
  const user = seed()
  const eventId = 'fixture-event'
  const moodDate = '2026-12-14'
  assert.equal(store.saveDailyMood(eventId, moodDate, '期待'), true)
  assert.equal(store.removeDailyMood(eventId, moodDate), true)
  assert.equal(store.getDailyMood(eventId, moodDate), null)
  for (const item of store.getEvent(eventId).prepItems) assert.equal(store.deletePreparation(eventId, item.id, user.id), true)
  assert.equal(store.savePreparation(eventId, '', '买票', user.id), true)
  const item = store.getEvent(eventId).prepItems[0]
  assert.equal(store.savePreparation(eventId, item.id, '取票', user.id), true)
  assert.equal(store.getEvent(eventId).prepItems[0].title, '取票')
  assert.equal(store.deletePreparation(eventId, item.id, user.id), true)
  store.ensureSeedData()
  assert.deepEqual(store.getEvent(eventId).prepItems, [])
})

test('back returns to the caller first and uses its fallback only without a usable page stack', () => {
  let stack = [{}, {}]
  const calls = []
  global.getCurrentPages = () => stack
  global.wx = {
    navigateBack(options) { calls.push(['back', options]) },
    switchTab({ url }) { calls.push(['tab', url]) }
  }
  navigation.back()
  assert.deepEqual(calls.map(call => call[0]), ['back'])
  calls[0][1].fail()
  assert.deepEqual(calls[1], ['tab', '/pages/home/index'])
  stack = [{}]
  navigation.back('/pages/dynamic/index')
  assert.deepEqual(calls[2], ['tab', '/pages/dynamic/index'])
})
