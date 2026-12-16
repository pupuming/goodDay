const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const store = require('../utils/store')

let definition
global.Component = value => { definition = value }
require('../components/moment-comments/index')

function createComponent() {
  const events = []
  return {
    ...definition.methods, events,
    data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch) },
    triggerEvent(name, detail) { events.push([name, detail]) }
  }
}

test('三个页面使用同一个评论组件，旧链接转到所属相聚的同一弹层', () => {
  const built = {}
  for (const name of ['dynamic', 'event', 'during', 'comments']) {
    global.Page = value => { built[name] = value }
    require('../pages/' + name + '/index')
  }
  for (const name of ['dynamic', 'event', 'during']) {
    const path = '../pages/' + name + '/index'
    assert.equal(require(path + '.json').usingComponents['moment-comments'], '/components/moment-comments/index')
    const template = fs.readFileSync(require.resolve(path + '.wxml'), 'utf8')
    assert.match(template, /<moment-comments id="moment-comments"/)
    const calls = []
    const instance = {
      ...built[name], eventId: 'group',
      selectComponent: id => {
        assert.equal(id, '#moment-comments')
        return { open: (...args) => calls.push(args) }
      }
    }
    instance.addComment({ currentTarget: { dataset: { eventId: 'group', id: 'post' } } })
    assert.deepEqual(calls, [['group', 'post']])
  }

  let redirect
  global.wx = {
    getSystemInfoSync: () => ({ statusBarHeight: 20 }),
    redirectTo: ({ url }) => { redirect = url }
  }
  const route = { ...built.comments, setData() {} }
  route.onLoad({ id: 'one & two', momentId: 'post #1' })
  assert.equal(redirect, '/pages/event/index?id=one%20%26%20two&commentId=post%20%231')
})

test('评论弹层发送后更新计数，关闭后清草稿，失权时禁用输入', async t => {
  const page = {}
  global.getCurrentPages = () => [page]
  const moment = { id: 'one', authorId: 'me', comments: [] }
  let accessible = true
  t.mock.method(store, 'getMemberEvent', id => accessible && id === 'group' ? { title: '相聚', moments: [moment] } : null)
  t.mock.method(store, 'getState', () => ({ user: { id: 'me', name: '小满' } }))
  t.mock.method(store, 'addMomentComment', async (eventId, momentId, user, text, replyTo, requestId) => {
    assert.equal(eventId, 'group')
    assert.equal(momentId, 'one')
    assert.ok(requestId)
    moment.comments.push({ id: 'c1', text, authorId: user.id, authorName: user.name })
    return true
  })
  const panel = createComponent()
  panel.open('group', 'one')
  assert.equal(panel.data.visibleCommentCount, 0)
  assert.equal(panel.data.commentContext, '相聚')
  panel.onCommentInput({ detail: { value: ' ' } })
  assert.equal(panel.data.canSend, false)
  panel.onCommentInput({ detail: { value: '评论' } })
  await panel.submitComment()
  assert.equal(panel.data.visibleCommentCount, 1)
  assert.equal(panel.events.at(-1)[0], 'change')
  panel.onCommentInput({ detail: { value: '草稿' } })
  panel.close()
  assert.equal(panel.data.commentDraft, '')
  panel.open('group', 'one')
  accessible = false
  panel.sync(true)
  assert.equal(panel.data.commentReady, false)
  assert.equal(panel.data.comments.length, 0)
})

test('评论确认保存但暂不可回读时，弹层显示同步入口且不会重复发送', async t => {
  global.getCurrentPages = () => [{}]
  const moment = { id: 'post', authorId: 'me', comments: [] }
  let writes = 0
  t.mock.method(store, 'getState', () => ({ user: { id: 'me' } }))
  t.mock.method(store, 'getMemberEvent', () => ({ title: '相聚', moments: [moment] }))
  t.mock.method(store, 'addMomentComment', async () => {
    writes++
    return { refreshRequired: true }
  })
  store.refresh ||= async () => true
  t.mock.method(store, 'refresh', async () => {
    moment.comments = [{ id: 'confirmed', authorId: 'me', text: '保存成功' }]
    return true
  })
  const panel = createComponent()
  panel.open('group', 'post')
  panel.onCommentInput({ detail: { value: '保存成功' } })
  await panel.submitComment()
  assert.equal(panel.data.savedPendingSync, true)
  assert.equal(panel.data.commentReady, false)
  await panel.submitComment()
  await panel.retrySync()
  assert.equal(writes, 1)
  assert.equal(panel.data.savedPendingSync, false)
  assert.equal(panel.data.visibleCommentCount, 1)
  assert.deepEqual(panel.events.at(-1), ['change', { resynced: true }])
})
