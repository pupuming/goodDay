const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const store = require('../utils/store')

let definition
global.Page = page => { definition = page }
require('../pages/home/index')

function pageWith(data = {}) {
  return {
    ...definition,
    data: { ...definition.data, ...data },
    setData(patch, done) { Object.assign(this.data, patch); done?.() },
    getTabBar() { return { setCovered: value => { this.covered = value } } }
  }
}

test('首页封面编辑只向创建者展示，并提供照片预览、构图、恢复与保存操作', () => {
  const template = fs.readFileSync(require.resolve('../pages/home/index.wxml'), 'utf8')
  assert.match(template, /wx:if="{{canEditCover}}".*catchtap="openCoverEditor"/)
  assert.match(template, /coverEditorOpen/)
  assert.match(template, /bindtap="chooseCover"/)
  assert.match(template, /bindtap="restoreCover"/)
  assert.match(template, /bindtap="saveCover"/)
  assert.equal(template.match(/bindchanging="onCover(?:Zoom|X|Y)"/g).length, 3)

  const owner = pageWith({ canEditCover: true, customCoverVersion: 'v1', event: { id: 'group', customCoverCrop: { zoom: 1.4, x: 20, y: 70 } }, heroImage: 'cover' })
  owner.openCoverEditor()
  assert.equal(owner.data.coverEditorOpen, true)
  assert.equal(owner.data.coverDraftSrc, 'cover')
  assert.equal(owner.data.coverDraftMode, 'crop')
  assert.deepEqual([owner.data.coverZoom, owner.data.coverX, owner.data.coverY], [1.4, 20, 70])
  assert.equal(owner.covered, true)
  owner.closeCoverEditor()
  assert.equal(owner.covered, false)

  const member = pageWith({ canEditCover: false, event: { id: 'group' } })
  member.openCoverEditor()
  assert.equal(member.data.coverEditorOpen, false)
})

test('默认封面按地点优先匹配，再使用事件主题和旅行兜底', () => {
  const { destinationImage } = require('../utils/places')
  assert.equal(destinationImage({ title: '周末见面', stops: [{ name: '上海迪士尼乐园' }, { name: '外滩' }] }), '/assets/destinations/disney-castle.jpg')
  assert.equal(destinationImage({ title: '迪士尼元旦过生日啦', stops: [{ name: '上海市' }] }), '/assets/destinations/disney-castle.jpg')
  assert.equal(destinationImage({ title: '和你去上海', stops: [] }), '/assets/destinations/shanghai-bund.jpg')
  assert.equal(destinationImage({ title: '周末看海', stops: [] }), '/assets/travel/ocean-memory.jpg')
  assert.equal(destinationImage({ title: '周末见面', stops: [] }), '/assets/travel/travel-hero.jpg')
})

test('首页保存自定义图片和恢复系统封面使用独立云端动作', async t => {
  const page = pageWith({ canEditCover: true, customCoverVersion: 'old', event: { id: 'group' }, coverDraftMode: 'crop', coverZoom: 1.2, coverX: 30, coverY: 60 })
  let saved
  page.load = () => {}
  store.saveEventCover = async () => {}
  t.mock.method(store, 'saveEventCover', async (...args) => { saved = args; return { coverVersion: 'new' } })
  t.mock.method(store, 'getMemberEvents', () => [])
  t.mock.method(store, 'getActiveEventId', () => '')
  t.mock.method(store, 'getState', () => ({ user: { id: 'owner' } }))
  global.wx = { showToast() {} }

  await page.saveCover()
  assert.deepEqual(saved, ['group', 'crop', undefined, { zoom: 1.2, x: 30, y: 60 }, 'old'])
  assert.equal(page.data.coverEditorOpen, false)

  page.data.coverEditorOpen = true
  await page.restoreCover()
  assert.deepEqual(saved, ['group', 'restore', '', null, 'old'])
})
