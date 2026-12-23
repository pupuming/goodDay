const test = require('node:test')
const assert = require('node:assert/strict')
const store = require('../utils/store')
const invitation = require('../utils/invitation')
const navigation = require('../utils/navigation')

let home
global.Page = options => { home = options }
require('../pages/home/index')

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100000 })
  const account = { id: 'me', name: '自己' }
  const event = (id, startAt, endAt, extras) => ({
    id, startAt, endAt, title: id, creatorId: account.id, memberIds: [account.id],
    moments: [], ...extras
  })
  const state = {
    user: account, moods: [],
    events: [
      event('older', 10000, 20000),
      event('next', 130000, 150000, { customCoverVersion: 'v1' }),
      event('recent', 30000, 40000),
      event('now', 80000, 120000, { coverImage: '/broken.jpg', memberStatuses: [{ userId: 'me', status: '见面中' }] })
    ]
  }
  let activeId = 'older'
  let snapshots = 0
  const selections = []
  const coverReads = []
  const links = []
  global.wx = {
    getStorageSync: key => key === 'shiguang-active-event-v1' ? activeId : '',
    setStorageSync(key, id) {
      assert.equal(key, 'shiguang-active-event-v1')
      activeId = id
      selections.push(id)
    }
  }
  t.mock.method(store, 'getEvents')
  // Use the same membership predicates as the store, over the current snapshot.
  const memberEvents = () => state.events.filter(item => item.memberIds.includes(state.user.id))
  t.mock.method(store, 'getMemberEvents', memberEvents)
  t.mock.method(store, 'getMemberEvent', id => memberEvents().find(item => item.id === id))
  t.mock.method(store, 'getActiveEventId', () => store.getMemberEvent(activeId) ? activeId : '')
  t.mock.method(store, 'setActiveEventId', id => {
    assert.ok(store.getMemberEvent(id))
    wx.setStorageSync('shiguang-active-event-v1', id)
  })
  t.mock.method(store, 'getState', () => state)
  t.mock.method(store, 'getEventMembers', item => item.memberIds.map(id => ({ id, name: id, memberColor: item.memberColors?.[id] })))
  t.mock.method(store, 'getDailyMood', () => null)
  t.mock.method(store, 'isDailyMoodPromptComplete', () => true)
  t.mock.method(invitation, 'prepare', (page, id) => page.setData({ shareEventId: id, canInvite: true }))
  t.mock.method(navigation, 'openPage', path => links.push(path))
  const page = {
    ...home, data: { ...home.data },
    setData(values) { Object.assign(this.data, values) },
    getTabBar() {}, applyTheme() {}
  }
  const original = { refresh: store.refresh, showAvatar: store.showAvatar, showEventCover: store.showEventCover }
  store.refresh = async () => { snapshots += 1; return true }
  store.showAvatar = () => {}
  store.showEventCover = (page, event, callback) => coverReads.push({ id: event.id, callback })
  t.after(() => Object.assign(store, original))
  global.getApp = () => ({ globalData: {} })
  global.getCurrentPages = () => [page]
  return { page, state, selections, coverReads, links, snapshots: () => snapshots }
}

function swipe(page, x, y) {
  page.onCardTouchStart({ touches: [{ pageX: 100, pageY: 100 }] })
  page.onCardTouchEnd({ changedTouches: [{ pageX: 100 + x, pageY: 100 + y }] })
}

test('期待瓶为历史爱心恢复成员配色，并保留新爱心的入账颜色', async t => {
  const { page, state } = setup(t)
  const event = state.events.find(item => item.id === 'next')
  Object.assign(event, {
    anticipationCount: 20,
    anticipationLegacyHearts: 2,
    memberIds: ['me', 'buddy'],
    memberColors: { me: '#D83B68', buddy: '#5B6CFF' },
    anticipationHearts: [{ id: 'earned', userId: 'me', color: '#833AB4', sequence: 1 }]
  })
  await page.onShow()
  assert.equal(page.data.event.anticipationCount, 20)
  assert.deepEqual(page.data.jarEntries.map(heart => heart.color), ['#D83B68', '#5B6CFF', '#833AB4'])
  page.applyHeartStateData(event.id, { jar: { totalHearts: 1, entries: [{ id: 'pat', color: '#F77737' }] } })
  assert.equal(page.data.jarTotalHearts, 1)
  assert.deepEqual(page.data.jarEntries.map(heart => heart.color), ['#D83B68', '#5B6CFF', '#833AB4', '#F77737'])
})

test('首页按相聚阶段翻页，动画期间拦截连点，垂直滑动和首尾手势不翻页', async t => {
  const { page, state, selections, coverReads, links, snapshots } = setup(t)
  const initialEvents = structuredClone(state.events)
  await page.onShow()
  assert.equal(page.data.event.id, 'next')
  assert.equal(page.data.hasPreviousGroup, false)
  assert.equal(page.data.groupPosition, '1 / 4')
  page.changeGroup(-1)
  swipe(page, -50, 80)
  assert.equal(page.data.groupChanging, false)

  swipe(page, -65, 10)
  page.changeGroup(1)
  t.mock.timers.tick(180)
  assert.equal(page.data.event.id, 'now')
  assert.equal(page.data.eventPhase, 'during')
  assert.equal(page.data.ownStatus, '见面中')
  assert.equal(page.data.shareEventId, 'now')
  assert.equal(page.data.groupPosition, '2 / 4')
  page.changeGroup(1)
  coverReads[0].callback({ src: 'late-cover' })
  assert.equal(page.data.heroImage, '/broken.jpg')
  page.onHeroImageError({ currentTarget: { dataset: { src: '/broken.jpg' } } })
  assert.equal(page.data.heroImage, '/assets/travel/travel-hero.jpg')
  t.mock.timers.tick(300)
  assert.equal(page.data.event.id, 'now')

  for (const id of ['recent', 'older']) {
    page.changeGroup(1)
    t.mock.timers.tick(180)
    t.mock.timers.tick(300)
    assert.equal(page.data.event.id, id)
    assert.equal(page.data.phaseCopy.action, '打开回顾')
  }
  assert.equal(page.data.hasNextGroup, false)
  swipe(page, -60, 0)
  assert.equal(page.data.groupChanging, false)
  page.onCardTouchStart({ touches: [{ pageX: 40, pageY: 40 }] })
  page.openEvent()
  assert.equal(links[0], '/pages/event/index?id=older')
  page.changeGroup(-1)
  t.mock.timers.tick(180)
  t.mock.timers.tick(300)
  assert.equal(page.data.event.id, 'recent')
  assert.deepEqual(selections, ['next', 'now', 'recent', 'older', 'recent'])
  assert.equal(snapshots(), 1)
  assert.deepEqual(state.events, initialEvents)
})

test('刷新取消旧翻页并按最新成员权限选卡，覆盖单场、无期待中及空相聚', async t => {
  const { page, state, selections } = setup(t)
  await page.onShow()
  page.changeGroup(1)
  state.events.find(item => item.id === 'now').memberIds = ['peer']
  t.mock.timers.tick(180)
  assert.equal(page.data.event.id, 'next')
  assert.equal(page.data.groupChanging, false)

  page.changeGroup(1)
  state.events = state.events.filter(item => item.id !== 'next')
  await page.onShow()
  assert.equal(page.data.event.id, 'recent')
  assert.equal(page.data.groupPosition, '1 / 2')
  t.mock.timers.tick(480)
  assert.deepEqual(selections, ['next', 'recent'])

  state.events = state.events.filter(item => item.id === 'older')
  await page.onShow()
  assert.equal(page.data.groupPosition, '1 / 1')
  assert.equal(page.data.hasPreviousGroup, false)
  assert.equal(page.data.hasNextGroup, false)
  state.events = []
  await page.onShow()
  assert.equal(page.data.hasEvent, false)
  assert.equal(page.data.canInvite, false)
  assert.equal(page.data.groupPosition, '')
})

test('刷新移除当前事件后选中最新排序中的下一场可见事件', async t => {
  const { page, state, selections } = setup(t)
  await page.onShow()
  page.changeGroup(1)
  t.mock.timers.tick(180)
  t.mock.timers.tick(300)
  assert.equal(page.data.event.id, 'now')

  state.events = state.events.filter(item => item.id !== 'now')
  await page.onShow()

  assert.equal(page.data.event.id, 'next')
  assert.equal(page.data.groupPosition, '1 / 3')
  assert.equal(page.data.eventPhase, 'before')
  assert.equal(selections.at(-1), 'next')
})

test('首页期待值按当前相聚切换，漂流瓶心数独立显示', async t => {
  const { page, state } = setup(t)
  const next = state.events.find(item => item.id === 'next')
  const now = state.events.find(item => item.id === 'now')
  next.anticipationCount = 68
  now.anticipationCount = 101

  await page.onShow()
  assert.equal(page.data.displayAnticipation, 68)
  page.applyHeartStateData(next.id, { jar: { totalHearts: 9 } })
  page.openJarModal({})
  assert.equal(page.data.jarModalOpen, true)
  assert.equal(page.data.displayAnticipation, 68)
  assert.equal(page.data.jarTotalHearts, 9)
  page.closeJarModal()

  page.changeGroup(1)
  t.mock.timers.tick(180)
  t.mock.timers.tick(300)
  assert.equal(page.data.displayAnticipation, 100)
  assert.equal(page.data.jarTotalHearts, 0)

  page.changeGroup(1)
  t.mock.timers.tick(180)
  t.mock.timers.tick(300)
  assert.equal(page.data.displayAnticipation, 0)
})
