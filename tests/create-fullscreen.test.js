const test = require('node:test')
const assert = require('node:assert/strict')
const store = require('../utils/store')
let home
global.Page = options => { home = options }
require('../pages/home/index')
function open(returnTab) {
  const page = {
    ...home, data: { ...home.data },
    setData(values) { Object.assign(this.data, values) },
    getTabBar() { return { setCovered: covered => { this.covered = covered } } },
    load() {}, openInviteOverlay(id, tab) { this.invite = { id, tab } }
  }
  global.wx = {
    switchTab({ url }) { page.back = url }, showToast({ title }) { page.toast = title },
    chooseLocation({ fail, complete }) { fail({ errMsg: 'chooseLocation:fail cancel' }); complete() }
  }
  page.handleAddAction({ type: 'event', returnTab })
  return page
}
test('全屏创建时收起导航，键盘及地图取消保留草稿，返回原标签', async () => {
  for (const url of ['', '/pages/dynamic/index', '/pages/memories/index']) {
    const page = open(url)
    assert.equal(page.covered, true)
    page.onCreateTitle({ detail: { value: '杭州' } })
    page.onCreateKeyboardChange({ detail: { height: 308 } })
    assert.equal(page.data.createKeyboardHeight, 308)
    page.openCreatePlace()
    await Promise.resolve()
    assert.equal(page.data.createKeyboardHeight, 0)
    assert.equal(page.data.createTitle, '杭州')
    assert.equal(page.data.choosingPlace, false)
    page.closeCreateModal()
    assert.equal(page.covered, false)
    assert.equal(page.back || '', url)
  }
})
test('全屏创建检查日期和主题，允许不填地点，连点仅保存一次并进入邀请', async () => {
  const page = open('/pages/memories/index')
  const saved = []
  store.getState = () => ({ user: { id: 'me' } })
  store.upsertEvent = async event => saved.push(event)
  store.setActiveEventId = id => { page.active = id }
  await page.submitCreateEvent()
  assert.match(page.toast, /名字/)
  page.onCreateTitle({ detail: { value: '  周末见  ' } })
  page.onCreateEndDate({ detail: { value: '2000-01-01' } })
  await page.submitCreateEvent()
  assert.match(page.data.createDateError, /早于/)
  page.onCreateEndDate({ detail: { value: page.data.createStartDate } })
  await Promise.all([page.submitCreateEvent(), page.submitCreateEvent()])
  assert.equal(saved.length, 1)
  assert.equal(saved[0].title, '周末见')
  assert.deepEqual(saved[0].stops, [])
  assert.deepEqual(page.invite, { id: page.active, tab: '/pages/memories/index' })
  assert.equal(page.data.createModalOpen, false)
})
