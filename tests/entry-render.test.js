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
