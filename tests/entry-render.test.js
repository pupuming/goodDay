const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const store = require('../utils/store')
const invitation = require('../utils/invitation')

store.useCloud()

for (const name of ['home', 'event']) {
  let definition
  global.Page = page => { definition = page }
  require('../pages/' + name + '/index')
  const template = fs.readFileSync(require.resolve('../pages/' + name + '/index.wxml'), 'utf8')

  test(name + ' 首屏在数据就绪前隐藏空态，慢网、重试和后台刷新展示正确内容', async t => {
    let finish
    t.mock.method(store, 'refresh', () => new Promise(resolve => { finish = resolve }))
    t.mock.method(invitation, 'prepare', () => {})
    const frames = []
    let event = { id: 'sample' }
    const render = function () { this.setData({ event, hasEvent: !!event.id }) }
    const page = {
      ...definition, data: { ...definition.data }, eventId: 'sample',
      setData(patch) { Object.assign(this.data, patch); frames.push({ ...this.data }) },
      load: render, loadEvent: render, applyTheme() {}, getTabBar() {}, loadEntryMood() {}
    }
    global.getCurrentPages = () => [page]
    global.getApp = () => ({ globalData: {} })
    global.wx = { getStorageSync: () => '', setStorageSync() {} }
    t.mock.method(store, 'showAvatar', () => {})
    assert.equal(page.data.loadState, 'loading')
    assert.match(template, /wx:if="{{loadState === 'loading'}}"/)
    assert.match(template, /wx:elif="{{loadState === 'error'}}"[\s\S]*?<block wx:else>/)
    let pending = page.onShow()
    assert.equal(page.data.loadState, 'loading')
    finish(true)
    await pending
    const first = frames.find(frame => frame.loadState === 'ready')
    assert.equal(first.event.id, 'sample')
    if (name === 'home') assert.equal(first.entryVisible, true)

    pending = page.onShow()
    assert.equal(page.data.loadState, 'ready')
    finish(false)
    await pending
    assert.equal(page.data.loadState, 'error')

    event = {}
    pending = page.onShow()
    assert.equal(page.data.loadState, 'loading')
    finish(true)
    await pending
    assert.equal(page.data.loadState, 'ready')
    assert.equal(page.data.event.id, undefined)
  })
  if (name === 'home') test('今日心情等待保存、允许重试，选择与跳过都只关闭对应账号当天的提示', async t => {
    const date = require('../utils/date')
    let now = Date.parse('2026-12-16T23:55:00+08:00')
    t.mock.method(Date, 'now', () => now)
    let completed = ''
    let user = { id: 'owner' }
    t.mock.method(store, 'getState', () => ({ user }))
    t.mock.method(store, 'getDailyMood', () => undefined)
    t.mock.method(store, 'isDailyMoodPromptComplete', day => completed === day)
    let saveCalls = 0
    let finishSave
    t.mock.method(store, 'saveDailyMood', (day, mood, timezoneOffset, shared) => {
      saveCalls += 1
      assert.deepEqual([day, mood, timezoneOffset, shared], [date.localDay(now), '期待', new Date().getTimezoneOffset(), true])
      return new Promise(resolve => {
        finishSave = ok => { if (ok) completed = day; resolve(ok) }
      })
    })
    t.mock.method(store, 'completeDailyMoodPrompt', async day => { completed = day; return true })
    global.wx = { getStorageSync() {} }
    global.getApp = () => ({ globalData: {} })
    const page = {
      ...definition, data: { ...definition.data, loadState: 'ready', hasEvent: true, event: { id: 'trip' } },
      setData(patch) { Object.assign(this.data, patch) }, getTabBar() {}, load() {}
    }
    global.getCurrentPages = () => [page]
    page.resolveEntry()
    assert.equal(page.data.entryVisible, true)
    assert.deepEqual(page.data.entryMoods.map(item => item.label), ['开心', '期待', '平静', '疲惫', '低落', '烦躁'])
    assert.match(template, /你参与的共同事件中的陪伴成员可见/)
    assert.match(template, /bindtap="toggleEntryMoodSharing"/)
    assert.doesNotMatch(template, /清除今日心情/)
    assert.match(template, /entry-heading/)
    assert.match(template, /class="home-today-mood empty-home-mood"/)
    assert.doesNotMatch(template, /今天想到这次见面/)
    assert.doesNotMatch(template, /entry-title/)
    assert.doesNotMatch(template, /entry-cover-photo/)
    assert.equal(page.data.entryMoodShared, true)
    page.toggleEntryMoodSharing()
    assert.equal(page.data.entryMoodShared, false)
    page.toggleEntryMoodSharing()
    assert.equal(page.data.entryMoodShared, true)
    const tap = { currentTarget: { dataset: { mood: '期待' } } }
    let save = page.selectEntryMood(tap)
    await page.selectEntryMood(tap)
    await page.skipEntry()
    assert.equal(saveCalls, 1)
    finishSave(false)
    await save
    assert.equal(page.data.entryVisible, true)
    assert.match(page.data.entryError, /重试/)

    save = page.selectEntryMood(tap)
    finishSave(true)
    await save
    assert.equal(page.data.todayMoodDisplay, '期待')
    assert.equal(page.data.hasOwnDailyMood, true)
    page.resolveEntry()
    assert.equal(page.data.entryVisible, false)

    now += 10 * 60000
    page.resolveEntry()
    assert.equal(page.data.entryVisible, true)
    await page.skipEntry()
    page.resolveEntry()
    assert.equal(page.data.entryVisible, false)

    user = { id: 'guest' }
    completed = ''
    page.setData({ event: {}, hasEvent: false })
    page.resolveEntry()
    assert.equal(page.data.entryVisible, true)
  })

}

for (const name of ['during']) {
  let definition
  global.Page = page => { definition = page }
  require('../pages/' + name + '/index')

  test(name + ' 首次查询期间保持加载，回前台后重新校验成员可见性', async t => {
    let finish
    let visible = true
    t.mock.method(store, 'refresh', () => new Promise(resolve => { finish = resolve }))
    t.mock.method(store, 'getSettings', () => ({ theme: 'light' }))
    const page = {
      ...definition, data: { ...definition.data }, eventId: 'sample',
      setData(patch) { Object.assign(this.data, patch) },
      getTabBar() {},
      load() { this.setData({ canView: visible }) }
    }
    global.getCurrentPages = () => [page]
    let pending = page.onShow()
    assert.equal(page.data.loading, true)
    assert.equal(page.data.canView, undefined)
    finish(true)
    await pending
    assert.equal(page.data.loading, false)
    assert.equal(page.data.canView, true)
    visible = false
    pending = page.onShow()
    finish(true)
    await pending
    assert.equal(page.data.canView, false)
  })
}
