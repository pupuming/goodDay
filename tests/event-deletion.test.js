const test = require('node:test')
const assert = require('node:assert/strict')
const store = require('../utils/store')
const deletion = require('../utils/event-deletion')

function setup(t, creatorId = 'alice') {
  const event = { id: 'trip', title: '去西湖', creatorId }
  const page = { eventId: event.id, data: { title: '未保存的标题' }, setData(update) { Object.assign(this.data, update) } }
  const requests = []
  let destination
  global.wx = {
    showModal(options) { requests.push(options) },
    switchTab(options) { destination = options.url; options.success() },
    showToast() {},
    onNetworkStatusChange(fn) { this.reconnect = fn },
    offNetworkStatusChange(fn) { assert.equal(this.reconnect, fn); this.reconnect = null }
  }
  global.getCurrentPages = () => [page]
  t.mock.method(store, 'getState', () => ({ user: { id: 'alice' } }))
  const getEvent = t.mock.method(store, 'getMemberEvent', () => event)
  const remove = t.mock.method(store, 'deleteEvent', async () => true)
  store.refresh = async () => true
  return { page, requests, remove, getEvent, destination: () => destination }
}
test('普通成员不能发起删除', t => {
  const s = setup(t, 'bob')
  deletion.request.call(s.page)
  assert.equal(s.requests.length, 0)
  assert.equal(s.remove.mock.callCount(), 0)
})
test('两个入口共用确认，重复点击只弹一次，取消保留草稿', async t => {
  const s = setup(t)
  for (const name of ['event','event-form']) {
    global.Page = options => assert.equal(options.deleteEvent, deletion.request)
    require('../pages/' + name + '/index')
  }
  deletion.request.call(s.page)
  deletion.request.call(s.page)
  assert.equal(s.requests.length, 1)
  assert.match(s.requests[0].content,/去西湖/)
  await s.requests[0].success({ confirm:false })
  assert.equal(s.remove.mock.callCount(),0)
  assert.equal(s.page.data.title,'未保存的标题')
})
test('确认成功仅删除指定事件并回到首页', async t => {
  const s = setup(t)
  deletion.request.call(s.page)
  await s.requests[0].success({ confirm:true })
  assert.deepEqual(s.remove.mock.calls[0].arguments,['trip','alice'])
  assert.equal(s.destination(),'/pages/home/index')
})
test('响应丢失且断网时等待核对，恢复网络后不重复删除', async t => {
  const s = setup(t)
  s.remove.mock.mockImplementation(async () => false)
  store.refresh = async () => false
  deletion.request.call(s.page)
  await s.requests[0].success({ confirm:true })
  assert.equal(s.page.data.deleteStage,'pending')
  deletion.request.call(s.page)
  assert.equal(s.requests.length,1)
  store.refresh = async () => true
  s.getEvent.mock.mockImplementation(() => null)
  wx.reconnect({ isConnected:true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(s.destination(),'/pages/home/index')
  assert.equal(s.remove.mock.callCount(),1)
  assert.equal(wx.reconnect,null)
})
test('重新读取后事件仍存在，恢复编辑并要求再次确认', async t => {
  const s = setup(t)
  s.remove.mock.mockImplementation(async () => false)
  deletion.request.call(s.page)
  await s.requests[0].success({ confirm:true })
  assert.equal(s.page.data.deleteStage,'')
  assert.equal(s.destination(),undefined)
  deletion.request.call(s.page)
  assert.equal(s.requests.length,2)
})
