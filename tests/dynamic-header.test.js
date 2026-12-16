const test = require('node:test')
const assert = require('node:assert/strict')
const store = require('../utils/store')

let definition
global.Page = options => { definition = options }
require('../pages/dynamic/index')

function createPage() {
  return {
    ...definition,
    data: { ...definition.data },
    setData(patch) { Object.assign(this.data, patch) }
  }
}

test('动态标题跟随胶囊位置变化，读不到胶囊时避开状态栏', () => {
  const page = createPage()
  global.wx = {
    getMenuButtonBoundingClientRect: () => ({ top: 51, height: 32, left: 296 }),
    getSystemInfoSync: () => ({ statusBarHeight: 24 })
  }
  const layout = () => [page.data.topInset, page.data.menuHeight, page.data.menuLeft]
  page.onLoad()
  assert.deepEqual(layout(), [51, 32, 296])
  wx.getMenuButtonBoundingClientRect = () => ({ top: 30, height: 34, left: 245 })
  page.onResize()
  assert.deepEqual(layout(), [30, 34, 245])
  wx.getMenuButtonBoundingClientRect = () => { throw new Error('unavailable') }
  page.onResize()
  assert.deepEqual(layout(), [32, 32, 0])
})

test('切换动态分组回到首条，重复点击保留位置，收藏筛选可退出', () => {
  const page = createPage()
  const events = ['a', 'b', 'c'].map(id => ({
    id, title: id, memberIds: ['me'], moments: id === 'c' ? [] : [{ id: '1', createdAt: 100 }]
  }))
  const scrolls = []
  global.wx = {
    getStorageSync: key => key === 'shiguang-local-state-v1'
      ? { user: { id: 'me' }, events } : ['a:1'],
    pageScrollTo: options => scrolls.push(options.scrollTop)
  }
  store.loadPhotos = () => {}
  const select = id => page.selectGroup({ currentTarget: { dataset: { id } } })
  page.load()
  assert.equal(page.data.moments.length, 2)
  select('b')
  select('b')
  assert.deepEqual(scrolls, [0])
  assert.deepEqual(page.data.moments.map(item => item.key), ['b:1'])
  page.toggleBookmarkFilter()
  assert.equal(page.data.moments.length, 0)
  select('')
  assert.deepEqual(page.data.moments.map(item => item.key), ['a:1'])
  page.toggleBookmarkFilter()
  assert.equal(page.data.moments.length, 2)
  select('c')
  assert.equal(page.data.moments.length, 0)
})

test('同一场相聚的收藏按账号隔离，失权后隐藏并在重新加入后恢复', () => {
  const page = createPage()
  let userId = 'alice'
  let authorized = true
  const event = { id: 'group', title: '相聚', memberIds: ['alice', 'bob'], moments: [{ id: 'post', createdAt: 100 }] }
  const storage = new Map()
  global.wx = {
    getStorageSync: key => key === 'shiguang-local-state-v1'
      ? { user: { id: userId }, events: authorized ? [event] : [] } : storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    showToast() {}
  }
  store.loadPhotos = () => {}
  page.load()
  page.toggleBookmark({ currentTarget: { dataset: { key: 'group:post' } } })
  assert.equal(page.data.moments[0].bookmarked, true)
  userId = 'bob'
  page.load()
  assert.equal(page.data.moments[0].bookmarked, false)
  userId = 'alice'
  authorized = false
  page.load()
  assert.equal(page.data.moments.length, 0)
  authorized = true
  page.load()
  assert.equal(page.data.moments[0].bookmarked, true)
})
