const auto = require('miniprogram-automator')
const fs = require('node:fs')
const path = require('node:path')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const dir = path.join(require('node:os').tmpdir(),'shiguang-runs',String(Date.now()))
console.log(dir)
fs.mkdirSync(dir,{recursive:true})
const results = []
async function limit(fn,ms) {
  let t
  try { return await Promise.race([fn(),new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('timeout')),ms)})]) }
  finally {clearTimeout(t)}
}
async function main(){
  const m=await auto.connect({wsEndpoint:process.env.WS || 'ws://127.0.0.1:9420'})
  let errors=[]
  m.on('exception',e=>errors.push(e.message || String(e)))
  m.on('console',e=>{if(e.type==='error')errors.push(JSON.stringify(e.args))})
  let id=process.env.EVENT_ID, momentQuery
  async function check(name,selector,ready,query='',label=name,back=false){
    const row={label}
    try{
      await limit(async()=>{
        await m.reLaunch('/pages/'+name+'/index'+query)
        const end=Date.now()+18000; while(Date.now()<end){
          await sleep(300)
          const p=await m.currentPage()
          if(p?.path!=='pages/'+name+'/index')continue
          const d=await p.data()
          if(d.syncFailed || d.loadState==='error'||d.accountStatus?.includes('失败'))throw Error('sync failed')
          if(!ready(d))continue
          const target=typeof selector==='function'?selector(d):selector
          const el=await p.$(target)
          if(!el)continue
          const size=await el.size()
          if(!size.width||!size.height)continue
          row.selector=target
          if(name==='home' && !id)id=d.event?.id
          if(name==='dynamic' && d.moments?.length){
            const m=d.moments[0]
            momentQuery='?eventId='+encodeURIComponent(m.eventId)+'&momentId='+encodeURIComponent(m.id)
          }
          if(back){
            await (await p.$('.route-back')).tap()
            while(Date.now()<end && (await m.currentPage()).path!=='pages/home/index')await sleep(300)
            const home=await m.currentPage()
            if(home.path!=='pages/home/index')throw Error('back failed')
            row.returnedHome=true
          }
          await sleep(650)
          if(errors.length)throw Error('runtime error')
          return
        }
        throw Error("render timeout")
      },20000)
      row.status='PASS'
    }catch(e){
      row.status='FAIL'
      row.reason=e.message
      try{await limit(()=>m.screenshot({path:path.join(dir,label+'.png')}),6000)}
      catch(err){row.screenshotError=err.message}
      process.exitCode=1
    }
    row.errors=errors.splice(0)
    results.push(row)
    console.log(label,row.status,row.reason||'')
    fs.writeFileSync(path.join(dir,'summary.json'),JSON.stringify(results,null,2))
  }
  try{
    const synced=d=>d.syncFailed===false
    await check('home',d=>d.entryVisible?'.daily-entry':d.hasEvent?'.home-page':'.empty-home',d=>d.loadState==='ready')
    const q='?id='+encodeURIComponent(id||'missing')
    results[0].memberEvent=!!id
    const match=d=>id?d.event?.id===id:!d.event?.id
    console.log(id?'member event':'unavailable branch')
    await check('event','.route-back',d=>d.loadState==='ready'&&match(d),q,'event',true)
    await check('during','.during-page',d=>synced(d)&&!d.loading&&match(d),q)
    await check('invite',id?'.member-count':'.invite-header',d=>!d.loading&&match(d),q)
    await check('invite','.invite-caption',d=>!!d.joinError,'?code=invalid','invalid-card',true)
    await check('comments','.empty-state',d=>!d.loading)
    await check('event-form','.submit-button',d=>!!d.startDate&&!d.unavailable)
    await check('dynamic','.dynamic-header',synced)
    await check('memories','.memory-map-section',synced)
    await check('event-list','.page-heading',synced)
    await check('companions','.page-heading',synced)
    await check('settings','.settings-profile',d=>d.accountStatus==='已登录')
    await check('moment-detail',momentQuery?'.detail-post':'.detail-missing',
      d=>synced(d)&&!d.loading&&(momentQuery?!!d.moment?.id:!d.moment?.id),momentQuery||'')
  }finally{m.disconnect()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
