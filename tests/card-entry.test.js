const test = require('node:test')
const assert = require('node:assert/strict')
const store = require('../utils/store')
const data = require('../utils/cloud-data')
const invitation = require('../utils/invitation')
store.useCloud()
let options
global.Page = config => { options = config }
require('../pages/invite/index')

function open(code, reply, login = async () => 'guest') {
  const page = { ...options, data: { ...options.data }, setData(patch) { Object.assign(this.data, patch) } }
  const redirects = []
  const actions = []
  global.wx = {
    cloud: { callFunction: async ({ data }) => { actions.push(data.action); return { result: await reply(data) } } },
    redirectTo: ({ url }) => redirects.push(url),
    setStorageSync() {},
    showToast() {}
  }
  global.getApp = () => ({ loginToCloud: login })
  global.getCurrentPages = () => [page]
  page.onLoad({ code, id: 'incorrect' })
  return { page, redirects, actions }
}

const code = 'a'.repeat(32)
const state = () => ({ user: { id: 'guest' }, events: [
  { id: 'other', memberIds: ['guest'], moments: [] },
  { id: 'target', memberIds: ['owner','guest'], moments: [] }
] })
const joined = () => ({ ok: true, eventId: 'target', state: state() })
test('无缓存冷启动先等微信建档，重入只加入一次，按云端返回的 ID 直达', async () => {
  let login
  const deferred = new Promise(resolve => { login = resolve })
  const { page, redirects, actions } = open(code, joined, () => deferred)
  assert.equal(store.getState(), null)
  const pending = page.onShow()
  await page.onShow()
  assert.deepEqual(actions, [])
  login('guest')
  await pending
  assert.deepEqual(actions, ['join'])
  assert.deepEqual(redirects, ['/pages/event/index?id=target'])
})
test('失败保留网络提示，重试成功直达，不返回首页', async () => {
  let unavailable = true
  const { page, redirects } = open(code, () => {
    if (unavailable) throw new Error('network')
    return joined()
  })
  await page.onShow()
  assert.equal(page.data.retryable, true)
  assert.equal(redirects.length, 0)
  unavailable = false
  await page.acceptInvite()
  assert.deepEqual(redirects, ['/pages/event/index?id=target'])
})
test('已移除、过期或已满时不跳转，展示具体原因', async () => {
  for (const error of ['你已被移除','邀请已过期','人数已满']) {
    const { page, redirects } = open(code, () => ({ok:false, error}))
    await page.onShow()
    assert.equal(page.data.joinError,error)
    assert.equal(redirects.length,0)
  }
})
test('切换记忆时延迟返回的旧邀请码不会串到当前卡片', async () => {
  const original = store.invite
  let resolveFirst
  const { page } = open('', () => ({ok:true,state:state()}))
  await store.refresh()
  for (const event of store.getEvents()) Object.assign(event,{creatorId:'guest',inviteVersion:0})
  const result = code => ({code, version:0, expiresAt:Date.now()+86400000})
  try {
    store.invite = id => id === 'other' ? new Promise(resolve=>{resolveFirst=resolve}) : Promise.resolve(result(code))
    const earlier = invitation.prepare(page,'other')
    await invitation.prepare(page,'target')
    resolveFirst(result('b'.repeat(32)))
    await earlier
    assert.equal(invitation.share.call(page,{from:'button'}).path,'/pages/invite/index?code='+code)
  } finally { store.invite = original }
})
test('列表同步无需下载照片，详情仅下载当前动态，撤销权限后清理缓存',async()=>{
  let removed = false
  const {page,actions} = open('', ({action})=>{
    if(action==='photo')return {ok:true,content:'/9j/AQ=='}
    const next = state()
    for(const e of next.events) e.moments=[{id:e.id, images:['photo-'+e.id]}]
    if(removed) next.events=[]
    return {ok:true,state:next}
  })
  const deleted=[]
  wx.env={USER_DATA_PATH:'/temp'}
  wx.getFileSystemManager=()=>({writeFileSync(){},unlinkSync:path=>deleted.push(path)})
  await data.refresh()
  assert.deepEqual(actions,['snapshot'])
  const visible=store.getMemberEvent('target').moments
  await data.loadPhotos(page,visible,()=>{})
  assert.deepEqual(actions,['snapshot','photo'])
  assert.equal(await data.upload('target',visible[0].images[0]),'photo-target')
  removed=true
  await data.refresh()
  assert.deepEqual(deleted,['/temp/sg-photo-target.jpg'])
})

test('小程序码 scene 参数会作为邀请码冷启动并自动加入', () => {
  const page = { ...options, data: { ...options.data }, setData(patch) { Object.assign(this.data, patch) } }
  page.onLoad({ scene: encodeURIComponent(code) })
  assert.equal(page.fromCard, true)
  assert.equal(page.data.code, code)
})
