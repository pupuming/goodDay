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

test('首页封面编辑向所有相聚成员展示，并提供照片预览、构图、恢复与保存操作', t => {
  const template = fs.readFileSync(require.resolve('../pages/home/index.wxml'), 'utf8')
  assert.match(template, /class="hero-cover-edit".*catchtap="openCoverEditor"/)
  assert.match(template, /coverEditorOpen/)
  assert.match(template, /bindtap="chooseCover"/)
  assert.match(template, /bindtap="restoreCover"/)
  assert.match(template, /bindtap="saveCover"/)
  assert.equal(template.match(/bindchanging="onCoverAdjustment"/g).length, 3)

  const event = { id: 'group', customCoverVersion: 'v1', customCoverCrop: { zoom: 1.4, x: 20, y: 70 } }
  t.mock.method(store, 'getMemberEvent', id => id === event.id ? event : undefined)
  t.mock.method(store, 'getState', () => ({ user: { id: 'member' } }))
  const owner = pageWith({ hasEvent: true, canEditCover: true, event })
  owner.gallery = { slides: [{ id: 'legacy', src: 'cover' }] }
  owner.openCoverEditor()
  assert.equal(owner.data.coverEditorOpen, true)
  assert.equal(owner.data.coverDraftSrc, 'cover')
  assert.equal(owner.data.coverCropReady, true)
  assert.deepEqual([owner.data.coverZoom, owner.data.coverX, owner.data.coverY], [1.4, 20, 70])
  assert.equal(owner.covered, true)
  owner.closeCoverEditor()
  assert.equal(owner.covered, false)

  const member = pageWith({ hasEvent: true, event: { id: 'group' } })
  member.openCoverEditor()
  assert.equal(member.data.coverEditorOpen, true)
})

test('默认封面按地点优先匹配，再使用事件主题和旅行兜底', () => {
  const { destinationImage } = require('../utils/places')
  assert.equal(destinationImage({ title: '周末见面', stops: [{ name: '上海迪士尼乐园' }, { name: '外滩' }] }), '/assets/destinations/disney-castle.jpg')
  assert.equal(destinationImage({ title: '迪士尼元旦过生日啦', stops: [{ name: '上海市' }] }), '/assets/destinations/disney-castle.jpg')
  assert.equal(destinationImage({ title: '和你去上海', stops: [] }), '/assets/destinations/shanghai-bund.jpg')
  assert.equal(destinationImage({ title: '周末看海', stops: [] }), '/assets/travel/ocean-memory.jpg')
  assert.equal(destinationImage({ title: '周末见面', stops: [] }), '/assets/travel/travel-hero.jpg')
})

test('构图与恢复仅在保存时提交，取消恢复丢弃草稿', async t => {
  const event = { id: 'group', customCoverVersion: 'old', coverRevision: 'r1', coverImage: 'system',
    customCoverCrop: { zoom: 1.2, x: 30, y: 60 } }
  const page = pageWith({ hasEvent: true, canEditCover: true, event })
  page.gallery = { slides: [{ id: 'legacy', src: 'custom' }] }
  page.load = () => {}
  const writes = []
  store.saveEventCovers ??= async () => {}
  t.mock.method(store, 'saveEventCovers', async (...args) => {
    writes.push(args)
    return { coverVersion: 'new' }
  })
  t.mock.method(store, 'getMemberEvent', () => event)
  t.mock.method(store, 'getState', () => ({ user: { id: 'owner' } }))
  global.wx = { showToast() {}, showModal({ success }) { success({ confirm: true }) } }

  page.openCoverEditor()
  await page.saveCover()
  assert.deepEqual(writes[0], ['group', [{id: 'legacy', src: 'custom', crop: { zoom: 1.2, x: 30, y: 60 }}], 'r1'])
  assert.equal(page.data.coverEditorOpen, false)

  page.openCoverEditor()
  page.restoreCover()
  assert.equal(page.data.coverDraftSrc, 'system')
  page.closeCoverEditor()
  assert.equal(writes.length, 1)
  page.openCoverEditor()
  assert.equal(page.data.coverDraftSrc, 'custom')
  page.restoreCover()
  await page.saveCover()
  assert.deepEqual(writes[1], ['group', [], 'r1'])
})

test('多张封面切换、独立构图、排序和移除不影响原始列表', t => {
  const event = { id: 'group', customCoverVersion: 'v', customCovers: ['a','b'].map(id => ({ id, crop: { zoom: 1, x: 50, y: 50 } })) }
  t.mock.method(store, 'getMemberEvent', () => event)
  t.mock.method(store, 'getState', () => ({ user: { id: 'owner' } }))
  const page = pageWith({ event })
  page.gallery = { slides: event.customCovers.map(({id}) => ({id, src:id})) }
  page.selectedCover = 'b'
  page.openCoverEditor()
  page.onCoverAdjustment({ currentTarget: { dataset: { axis: 'zoom' } }, detail: { value: 2 } })
  page.moveCover({ currentTarget: { dataset: { to: 0 } } })
  assert.equal(page.data.coverDraftSrc, 'b')
  assert.equal(page.data.coverZoom, 2)
  assert.equal(event.customCovers[1].crop.zoom, 1)
  page.removeCover()
  assert.equal(page.data.coverDraftSrc, 'a')
  assert.equal(page.data.coverZoom, 1)
  page.closeCoverEditor()
  assert.equal(event.customCovers.length, 2)
})

test('首页与详情使用三秒轮播，进行中仅保留动态照片轮播', () => {
  const template = name => fs.readFileSync(require.resolve('../' + name + '/index.wxml'), 'utf8')
  for (const page of ['home','event']) assert.match(template('pages/' + page), /<event-cover /)
  assert.match(template('components/event-cover'), /interval="3000"/)
  assert.match(template('components/event-cover'), /catchtouchstart="start"/)
  assert.doesNotMatch(template('pages/during'), /event-cover|journey-card/)
  assert.match(template('pages/during'), /post-swiper/)
})
