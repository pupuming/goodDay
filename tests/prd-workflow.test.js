const test = require('node:test')
const assert = require('node:assert/strict')
const { setup } = require('./helpers/cloud-fixture')
const store = require('../utils/store')
const privacy = require('../utils/privacy')
const memory = require('../utils/memory-map')
const fs = require('node:fs')
const DAY = 86400000
const trip = (id='gallery') => ({ id, title:'周末看展', startAt:Date.now()+DAY, endAt:Date.now()+3*DAY })
const definitions = {}
for (const name of ['home','invite','settings','dynamic','event','comments','moment-detail']) {
  global.Page = options => { definitions[name] = options }
  require('../pages/' + name + '/index')
}
store.useCloud()
function harness(t) {
  store.clearCloudSession()
  const storage = new Map()
  const api = setup()
  const pages = [], routes = [], tips = []
  const app = { globalData:{}, loginToCloud: async () => (await api(who,'snapshot')).state.user.id }
  let who = 'A'
  global.getApp = () => app
  global.getCurrentPages = () => pages
  global.wx = {
    cloud:{callFunction:async ({data}) => ({result:await api(who,data.action,...data.args)})},
    showToast: ({title}) => tips.push(title),
    getStorageSync: key => storage.get(key),
    setStorageSync: (key,value) => storage.set(key,value),
    removeStorageSync: key => storage.delete(key),
    navigateTo: ({url}) => routes.push(url),
    redirectTo: ({url}) => routes.push(url),
    switchTab: ({url}) => routes.push(url),
    canIUse:()=>true, setNavigationBarColor() {}, pageScrollTo() {}, nextTick: fn => fn()
  }
  const mount = (name,options={}) => {
    const def = definitions[name]
    const page = {...def, data:structuredClone(def.data), getTabBar() {}, setData(patch,cb) {
      Object.assign(this.data,patch)
      cb?.()
    }}
    pages.push(page)
    page.onLoad?.(options)
    return page
  }
  t.after(() => { for (const p of pages) p.stopTimer?.() })
  return {api,mount,routes,storage,tips,as(user) { store.clearCloudSession(); who = user }}
}
async function create(api) {
  const data=trip()
  const res=await api('A','upsertEvent',data,true)
  assert.equal(res.ok,true)
  const {code} = await api('A','invite',data.id)
  assert.match(code,/^[a-f0-9]{32}$/)
  return {data,code}
}
test('T01/T03/T10 创建层→卡片→好友冷启动→详情→双方名单，连点和重入不重复',async t=>{
  const {mount,as,api,routes}=harness(t)
  const h=mount('home')
  await h.onShow()
  assert.equal(h.data.entryVisible,true)
  await h.skipEntry()
  assert.equal(h.data.entryVisible,false)
  h.createEvent()
  h.onCreateTitle({detail:{value:'周末看展'}})
  h.onCreateEndDate({detail:{value:h.data.createStartDate}})
  await Promise.all([h.submitCreateEvent(),h.submitCreateEvent()])
  await new Promise(done=>setImmediate(done))
  assert.equal(h.data.inviteMemberCount,1)
  assert.equal(h.data.inviteModalOpen,true)
  const path=h.onShareAppMessage({from:'button'}).path
  assert.match(path,/^\/pages\/invite\/index\?code=/)
  const id=h.data.inviteEvent.id
  const code=path.split('=')[1]
  h.stopTimer()
  as('B')
  const invite=mount('invite',{code})
  await invite.onShow()
  assert.equal(routes.at(-1),'/pages/event/index?id='+id)
  const detail=mount('event',{id})
  await detail.onShow()
  assert.equal(detail.data.event.title,'周末看展')
  assert.equal(detail.data.event.startAt,h.data.inviteEvent.startAt)
  assert.equal(detail.data.event.endAt,h.data.inviteEvent.endAt)
  assert.equal(detail.data.event.memberIds.length,2)
  const again=await api('B','join',code)
  const a=(await api('A','snapshot')).state
  assert.equal(a.events.length,1)
  assert.deepEqual(a.events[0].memberIds,again.state.events[0].memberIds)
  assert.equal(a.events[0].memberIds.length,2)
})
test('T02/T30 退出后迟到的刷新结果不能恢复已清除的账号',async t=>{
  const {api}=harness(t)
  const result=await api('A','snapshot')
  let release, started
  const sent=new Promise(resolve=>{ started=resolve })
  wx.cloud.callFunction=()=>new Promise(resolve=>{release=resolve;started()})
  const pending=store.refresh()
  await sent
  store.clearCloudSession()
  release({result})
  await pending
  assert.equal(store.getState(),null)
})
test('T30 先前账号的写入回包晚于新账号登录时不得覆盖新账号',async t=>{
  const {api,as}=harness(t)
  await store.refresh()
  const original=wx.cloud.callFunction
  let release
  wx.cloud.callFunction=({data})=>data.action==='saveCompanion'
    ? new Promise(r=>{release=r}) : original({data})
  const pending=store.saveCompanion('', '小李')
  await new Promise(done=>setImmediate(done))
  const result=await api('A','saveCompanion','','小李')
  as('B')
  assert.equal(await store.refresh(),true)
  const current=store.getState().user.id
  release({result})
  await pending
  assert.equal(store.getState().user.id,current)
})
test('T04 两场成员同步共享心情，关闭后两场同时隐藏',async ()=>{
  const api=setup()
  const {code}=await create(api)
  await api('B','join',code)
  await api('A','upsertEvent',trip('park'))
  await api('C','join',(await api('A','invite','park')).code)
  const today=require('../utils/date').businessDay()
  for(const shared of [true,false]){
    const saved=await api('A','saveDailyMood',today,'期待',-480,shared)
    assert.equal(saved.state.user.dailyMood,'期待')
    for(const user of ['B','C']){
      const state=(await api(user,'snapshot')).state
      assert.equal(state.events.length,1)
      assert.equal(state.events[0].dailyMoods.length,shared?1:0)
    }
  }
})
test('T10 空主题、日期倒序阻止提交，页面保留草稿',async t=>{
  const {mount,api}=harness(t)
  const p=mount('home')
  p.createEvent()
  p.onCreateTitle({detail:{value:'  '}})
  await p.submitCreateEvent()
  p.onCreateTitle({detail:{value:'旅行'}})
  p.onCreateEndDate({detail:{value:'2000-01-01'}})
  await p.submitCreateEvent()
  assert.equal(p.data.createModalOpen,true)
  assert.ok(p.data.createDateError)
  assert.equal((await api('A','snapshot')).state.events.length,0)
})
test('T11 30 个地点可保存，31 个或无效坐标拒绝，原路线保留',async ()=>{
  const api=setup()
  const {data}=await create(api)
  const stops=Array.from({length:30},(_,i)=>({name:'站'+i,latitude:30,longitude:100+i}))
  assert.equal((await api('A','upsertEvent',{...data,stops})).ok,true)
  for(const invalid of [[...stops,{name:'超限'}],[{...stops[0],latitude:91}]]){
    assert.equal((await api('A','upsertEvent',{...data,stops:invalid})).ok,false)
    assert.equal((await api('A','snapshot')).state.events[0].stops.length,30)
  }
})
test('T13 小程序码 scene 冷启动及跳转失败重试仍只占一席',async t=>{
  const {api,mount,as,routes}=harness(t)
  const {code,data}=await create(api)
  as('B')
  const p=mount('invite',{scene:encodeURIComponent(code)})
  const redirect=wx.redirectTo
  wx.redirectTo=opts=>opts.fail()
  await p.onShow()
  assert.equal(p.data.retryable,true)
  wx.redirectTo=redirect
  await p.acceptInvite()
  assert.equal(routes.at(-1),'/pages/event/index?id='+data.id)
  assert.equal((await api('A','snapshot')).state.events[0].memberIds.length,2)
})
test('T13 拒绝剪贴板授权不调用复制',async t=>{
  const {tips}=harness(t)
  wx.requirePrivacyAuthorize=opts=>opts.fail()
  wx.setClipboardData=()=>assert.fail('不可复制')
  assert.equal(await privacy.setClipboardData({}),false)
  assert.match(tips.at(-1),/隐私/)
})
test('T14 空白邀请码就地提示，不能误进成员管理页',async t=>{
  const {mount,routes,tips}=harness(t)
  let modal
  wx.showModal=options=>{modal=options}
  mount('home').enterInvite()
  await modal.success({confirm:true,content:'   '})
  assert.equal(routes.length,0)
  assert.match(tips.at(-1),/邀请码/)
})
test('T14 满 24 小时拒绝新人，已有成员可重入',async ()=>{
  const api=setup()
  const {code}=await create(api)
  api.advance(DAY-1)
  assert.equal((await api('B','join',code)).ok,true)
  api.advance(1)
  assert.equal((await api('C','join',code)).ok,false)
  assert.equal((await api('B','join',code)).ok,true)
})
test('T15 两个邀请码并发竞争最后一席，成功一次且总数为八',async ()=>{
  const api=setup()
  const {code,data}=await create(api)
  const other=(await api('A','invite',data.id)).code
  for(let i=0;i<6;i++)assert.equal((await api('member'+i,'join',code)).ok,true)
  const results=await Promise.all([api('B','join',code),api('C','join',other)])
  assert.equal(results.filter(r=>r.ok).length,1)
  assert.match(results.find(r=>!r.ok).error,/满/)
  const members=(await api('A','snapshot')).state.events[0].memberIds
  assert.equal(new Set(members).size,8)
  assert.equal(members.length,8)
})
for(const condition of ['已满','改期提前结束']){
  test('T15 '+condition+'时旧码不可继续生成邀请二维码',async ()=>{
    const api=setup()
    const {code,data}=await create(api)
    if(condition==='已满'){
      for(let i=0;i<7;i++)assert.equal((await api('user'+i,'join',code)).ok,true)
    }else{
      assert.equal((await api('A','upsertEvent',{...data,startAt:10,endAt:20})).ok,true)
    }
    assert.equal((await api('A','invite',data.id)).ok,false)
    assert.equal((await api('A','inviteQRCode',data.id,code,'trial')).ok,false)
  })
}
test('T15 已满的创建后邀请面板不再复制旧码',async t=>{
  const {mount,api}=harness(t)
  const {code,data}=await create(api)
  const page=mount('home')
  page.setData({inviteFull:true,inviteEvent:data,shareCode:code,shareExpiresAt:Date.now()+DAY})
  let copied=false
  wx.setClipboardData=()=>{copied=true}
  page.copyInvite()
  await new Promise(r=>setImmediate(r))
  assert.equal(copied,false)
})
test('T16 移除备注不撤权，移除成员后须使用新码，旧码对 C 也失效',async ()=>{
  const api=setup()
  const {data,code}=await create(api)
  const guest=(await api('B','join',code)).state.user.id
  await api('A','removeCompanion',guest)
  assert.equal((await api('B','addMoment',data.id,{text:'记录'})).ok,true)
  assert.equal((await api('A','removeEventMember',data.id,guest)).ok,true)
  for(const u of ['B','C'])assert.equal((await api(u,'join',code)).ok,false)
  const fresh=(await api('A','invite',data.id)).code
  assert.equal((await api('B','join',fresh)).state.events[0].moments[0].text,'记录')
})
test('T17 清单由其他成员编辑、勾选和删除，拒绝超长和空白',async ()=>{
  const api=setup()
  const {data,code}=await create(api)
  await api('B','join',code)
  for(const text of [' ','衣'.repeat(61)])assert.equal((await api('B','savePreparation',data.id,'',text)).ok,false)
  const item=(await api('A','savePreparation',data.id,'','衣'.repeat(60))).state.events[0].prepItems[0]
  assert.equal((await api('B','savePreparation',data.id,item.id,'购票')).ok,true)
  const state=(await api('B','togglePreparation',data.id,item.id)).state.events[0]
  assert.equal(state.prepItems[0].completed,true)
  assert.equal(state.anticipationCount,2)
  assert.equal((await api('A','deletePreparation',data.id,item.id)).state.events[0].prepItems.length,0)
})
test('T18 期待值 99→100，继续互动不超上限，删除不回扣',async ()=>{
  const api=setup()
  const {data}=await create(api)
  const {momentId}=await api('A','addMoment',data.id,{text:'到达'})
  for(let i=1;i<=100;i++){
    const r=await api('A','addMomentComment',data.id,momentId,null,'第'+i+'条')
    assert.equal(r.state.events[0].anticipationCount,Math.min(100,i+2))
  }
  assert.equal((await api('A','deleteMoment',data.id,momentId)).state.events[0].anticipationCount,100)
})
test('T19/T24 正文与评论 500 字可发，空白和 501 字拒绝，删除后不能回复',async ()=>{
  const api=setup()
  const {data}=await create(api)
  const text='图'.repeat(500)
  const {momentId}=await api('A','addMoment',data.id,{text})
  assert.ok(momentId)
  const {commentId}=await api('A','addMomentComment',data.id,momentId,null,text)
  assert.ok(commentId)
  for(const invalid of ['   ',text+'字']){
    assert.equal((await api('A','addMoment',data.id,{text:invalid,mood:'期待'})).ok,false)
    assert.equal((await api('A','addMomentComment',data.id,momentId,null,invalid)).ok,false)
  }
  assert.equal((await api('A','deleteMomentComment',data.id,momentId,commentId)).ok,true)
  assert.equal((await api('A','addMomentComment',data.id,momentId,null,'回复',commentId)).ok,false)
})
test('T19/T21 纯图 9 张通过，10 张拒绝，删除后不可再读取照片',async ()=>{
  const api=setup()
  const {data}=await create(api)
  const images=[]
  for(const name of fs.readdirSync('assets',{recursive:true}).filter(n=>n.endsWith('.jpg'))){
    const content=fs.readFileSync('assets/'+name).toString('base64')
    if(content.length>=850000)continue
    const result=await api('A','upload',data.id,content)
    assert.equal(result.ok,true)
    images.push(result.file)
    if(images.length===10)break
  }
  assert.equal(images.length,10)
  assert.equal((await api('A','addMoment',data.id,{text:'',images})).ok,false)
  const {momentId}=await api('A','addMoment',data.id,{text:'',images:images.slice(0,9)})
  assert.ok(momentId)
  assert.ok((await api('A','photo',data.id,images[0])).content)
  await api('A','deleteMoment',data.id,momentId)
  assert.equal((await api('A','photo',data.id,images[0])).ok,false)
})
test('T22 收藏按账号隔离，写失败不改变可见状态，退出只清本人收藏',async t=>{
  const {api,mount,as,storage,tips}=harness(t)
  const {data,code}=await create(api)
  await api('B','join',code)
  await api('A','addMoment',data.id,{text:'星'.repeat(33)})
  const p=mount('dynamic')
  await p.onShow()
  const key=p.data.moments[0].key
  const tap={currentTarget:{dataset:{key}}}
  p.toggleBookmark(tap)
  assert.equal(p.data.moments[0].bookmarked,true)
  const a=store.getState().user.id
  as('B')
  await p.onShow()
  assert.equal(p.data.moments[0].bookmarked,false)
  const write=wx.setStorageSync
  wx.setStorageSync=()=>{throw Error('full')}
  p.toggleBookmark(tap)
  assert.match(tips.at(-1),/失败/)
  assert.equal(p.data.moments[0].bookmarked,false)
  wx.setStorageSync=write
  p.toggleBookmark(tap)
  store.clearLocalAccountData(a)
  assert.ok(!storage.has('shiguang-bookmarked-moments:'+a))
  p.load()
  assert.equal(p.data.moments[0].bookmarked,true)
})
test('T23 旧评论页缺参可返回，带参定位正确动态的评论区',t=>{
  const {mount,routes}=harness(t)
  assert.equal(mount('comments',{}).data.loading,false)
  assert.equal(routes.length,0)
  mount('comments',{id:'e',momentId:'m'})
  assert.equal(routes[0],'/pages/moment-detail/index?eventId=e&momentId=m&focusComments=1')
})
test('T26 已结束场只取最新事后文字，三阶段图集排除删除内容',()=>{
  const moments=['before','during','after','after','after'].map((phaseAtCreation,i)=>({
    id:String(i),phaseAtCreation,createdAt:i,text:i===4?' ':String(i),images:[String(i)]
  }))
  moments.push({id:'6',createdAt:6,phaseAtCreation:'after',text:'已删除',images:['6'],deletedAt:7})
  const [event]=memory.buildMemoryEvents([{endAt:10,memberIds:['u'],moments}],'u',10)
  assert.equal(event.reflection.text,'3')
  assert.deepEqual(event.photos.map(x=>x.src),['4','3','2','1','0'])
})
test('T27 搭子备注独立，24 字可存，25 字和空白被拒',async ()=>{
  const api=setup()
  for(const v of [' ','友'.repeat(25)])assert.equal((await api('A','saveCompanion','',v)).ok,false)
  const state=(await api('A','saveCompanion','','友'.repeat(24))).state
  assert.equal(state.companions.length,1)
  assert.equal(state.events.length,0)
  assert.equal((await api('B','snapshot')).state.companions.length,0)
})
for(const [handler,field] of [['toggleDarkMode','darkMode'],['toggleNotifications','notificationEnabled']]){
  test('T29 '+field+' 存储失败时显式复位原生开关并给出提示',t=>{
    const {mount,tips}=harness(t)
    const p=mount('settings')
    p.setData({[field]:false})
    const patches=[]
    const update=p.setData.bind(p)
    p.setData=patch=>{patches.push(patch);update(patch)}
    wx.setStorageSync=()=>{throw Error('quota')}
    p[handler]({detail:{value:true}})
    assert.match(tips.at(-1),/未能保存/)
    assert.ok(patches.some(patch=>patch[field]===false))
  })
}
test('T31 结束的自建场仍阻止注销，删除后允许注销',async ()=>{
  const api=setup()
  const data={...trip(),startAt:10,endAt:20}
  assert.equal((await api('A','upsertEvent',data)).ok,true)
  assert.equal((await api('A','deleteAccount')).ok,false)
  assert.equal((await api('A','deleteEvent',data.id)).ok,true)
  assert.equal((await api('A','deleteAccount')).deleted,true)
})
test('T13 成员页断网后重试成功，错误态消失，可见成员列表',async t=>{
  const {api,mount,as}=harness(t)
  const {data,code}=await create(api)
  await api('B','join',code)
  as('B')
  const p=mount('invite',{id:data.id})
  const send=wx.cloud.callFunction
  wx.cloud.callFunction=async()=>{throw Error('offline')}
  await p.onShow()
  assert.equal(p.data.syncFailed,true)
  wx.cloud.callFunction=send
  await p.onShow()
  assert.equal(p.data.memberCount,2)
  assert.equal(p.data.syncFailed,false)
})
test('T14 邀请链接带空 code 时进入无效提示，不进入成员管理',async t=>{
  const {mount}=harness(t)
  const p=mount('invite',{code:''})
  await p.onShow()
  assert.match(p.data.joinError,/邀请码无效/)
})
test('T02 退出再登录后旧请求断网不能清空新账号',async t=>{
  const {as}=harness(t)
  const send=wx.cloud.callFunction
  let fail
  wx.cloud.callFunction=()=>new Promise((_,reject)=>{fail=reject})
  const old=store.refresh()
  await new Promise(done=>setImmediate(done))
  as('B')
  wx.cloud.callFunction=send
  assert.equal(await store.refresh(),true)
  const next=store.getState()
  fail(Error('offline'))
  assert.equal(await old,false)
  assert.equal(store.getState(),next)
})
test('T15 已满场次未关闭的分享入口不能继续附带邀请码',async t=>{
  const {api,mount}=harness(t)
  const {data,code}=await create(api)
  for(let i=0;i<7;i++)assert.equal((await api('guest'+i,'join',code)).ok,true)
  await store.refresh()
  const h=mount('home')
  h.setData({shareEventId:data.id,shareCode:code,shareExpiresAt:Date.now()+DAY})
  assert.equal(h.onShareAppMessage({from:'button'}).path,'/pages/home/index')
})
test('T05 三个 Tab 的创建与发布路由、无相聚及跳转失败恢复',async t=>{
  const {api,mount,routes}=harness(t)
  let definition
  global.Component=c=>{definition=c}
  require('../custom-tab-bar/index')
  const bar={...definition.methods,data:{...definition.data},setData(values){Object.assign(this.data,values)}}
  const action=type=>bar.chooseAddAction({currentTarget:{dataset:{type}}})
  const h=mount('home')
  h.route='pages/home/index'
  action('moment')
  assert.equal(routes.length,0)
  const {data}=await create(api)
  await store.refresh()
  h.data.event=data
  action('event')
  assert.equal(h.data.createModalOpen,true)
  h.closeCreateModal()
  action('moment')
  assert.equal(routes.at(-1),'/pages/dynamic/index')
  assert.equal(getApp().globalData.pendingAddAction.eventId,data.id)
  const d=mount('dynamic')
  d.route='pages/dynamic/index'
  await d.onShow()
  assert.equal(d.data.targetEventId,data.id)
  d.closeComposer()
  assert.equal(routes.at(-1),'/pages/home/index')
  d.route='pages/memories/index'
  wx.switchTab=opts=>opts.fail()
  for(const type of ['event','moment']){
    action(type)
    assert.equal(getApp().globalData.pendingAddAction,null)
  }
})
test('T20 图片读取中断后草稿存在，恢复后连点发布只有一条动态',async t=>{
  const {api,mount}=harness(t)
  const {data}=await create(api)
  const page=mount('dynamic')
  await page.onShow()
  page.handleAddAction({type:'moment',eventId:data.id})
  page.setData({draftText:'在路上',draftImages:['assets/travel/travel-hero.jpg']})
  wx.getFileSystemManager=()=>({readFile:({fail})=>fail(Error('图片读取失败'))})
  await page.publishMoment()
  assert.equal(page.data.draftText,'在路上')
  assert.equal(page.data.draftImages.length,1)
  assert.equal(page.data.submitting,false)
  assert.equal(store.getMemberEvent(data.id).moments.length,0)
  wx.env={USER_DATA_PATH:'/memory'}
  wx.getFileSystemManager=()=>({
    readFile:({filePath,success})=>success({data:fs.readFileSync(filePath,'base64')}),
    writeFileSync(){},unlinkSync(){}
  })
  await Promise.all([page.publishMoment(),page.publishMoment()])
  assert.equal(page.data.composerOpen,false)
  const moments=(await api('A','snapshot')).state.events[0].moments
  assert.equal(moments.length,1)
  assert.equal(moments[0].images.length,1)
  assert.equal(moments[0].text,'在路上')
})
test('T18 无传感器时拖动期待瓶可用，分数不变',t=>{
  const {mount,tips}=harness(t)
  const p=mount('home')
  p.setData({hasEvent:true,event:{anticipationCount:8}})
  wx.getWindowInfo=()=>({windowWidth:375})
  p.onJarTouchStart({touches:[{pageX:10}]})
  p.onJarTouchMove({touches:[{pageX:120}]})
  assert.ok(p.data.heartOffset>0)
  assert.match(tips.at(-1),/拖动/)
  p.onJarTouchEnd()
  assert.equal(p.data.jarDragging,false)
  assert.equal(p.data.event.anticipationCount,8)
})
test('T29 主题、提醒写入后重读，关于页能打开隐私指引',t=>{
  const {mount}=harness(t)
  const p=mount('settings')
  p.toggleDarkMode({detail:{value:true}})
  p.toggleNotifications({detail:{value:true}})
  assert.equal(store.getSettings().theme,'dark')
  assert.equal(store.getSettings().notificationEnabled,true)
  let opened=0
  wx.showModal=options=>options.success({confirm:true})
  wx.openPrivacyContract=()=>{opened++}
  p.showAbout()
  assert.equal(opened,1)
})
test('T32 共享封面在触摸、后台暂停，恢复可见，切换场次重置页码',()=>{
  let def
  global.Component=c=>{def=c}
  require('../components/event-cover/index')
  const p={data:{...def.data,position:1},setData(values){Object.assign(this.data,values)}}
  def.methods.start.call(p)
  assert.equal(p.data.touching,true)
  def.pageLifetimes.hide.call(p)
  assert.equal(p.data.visible,false)
  def.pageLifetimes.show.call(p)
  assert.equal(p.data.visible,true)
  def.properties.identity.observer.call(p)
  assert.equal(p.data.touching,false)
  assert.equal(p.data.position,0)
  assert.match(fs.readFileSync('components/event-cover/index.wxml','utf8'),/visible && !paused && !touching/)
})
