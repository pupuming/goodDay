const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const crypto = require('node:crypto')

function setup(security = { msgSecCheck: async () => ({ errCode: 0, result: { suggest: 'pass' } }), imgSecCheck: async () => ({ errCode: 0 }) }) {
  const tables = new Map()
  const db = {
    serverDate: () => Date.now(),
    command: { in: ids => new Set(ids) },
    collection(name) {
      if (!tables.has(name)) tables.set(name, new Map())
      const table = tables.get(name)
      return {
        doc(id) {
          return {
            get: async () => ({ data: structuredClone(table.get(id)) }),
            set: async ({ data }) => table.set(id, { ...data, _id: id }),
            update: async ({ data }) => {
              if (!table.has(id)) return { stats: { updated: 0 } }
              table.set(id, { ...table.get(id), ...data })
              return { stats: { updated: 1 } }
            },
            remove: async () => table.delete(id)
          }
        },
        where(filter) {
          const values = [...table.values()].filter(row => Object.entries(filter).every(([k, v]) =>
            v instanceof Set ? v.has(row[k]) : row[k] === v))
          return {
            field: fields => ({ limit: size => ({ get: async () => ({ data: values.slice(0, size).map(row =>
              Object.fromEntries(Object.keys(fields).map(k => [k, row[k]]))) }) }) }),
            orderBy: () => ({ skip: offset => ({ limit: size => ({
              get: async () => ({ data: structuredClone(values.slice(offset, offset + size)) })
            }) }) })
          }
        }
      }
    },
    runTransaction: fn => fn(db)
  }
  const api = {}
  let account
  const sdk = {
    init() {}, openapi: { security },
    database: () => db,
    getWXContext: () => ({ APPID: 'wx3010a5fbe5e2a213', OPENID: account })
  }
  vm.runInNewContext(fs.readFileSync(require.resolve('../cloudfunctions/shiguangData'), 'utf8'), {
    exports: api, require: name => name === 'crypto' ? crypto : name === './profile' ? require('../cloudfunctions/shiguangData/profile') : sdk, console, Buffer
  })
  return async (user, action, ...args) => {
    account = user
    const id = crypto.createHash('sha256').update('wx3010a5fbe5e2a213:' + user).digest('hex')
    if (user && !tables.get('users')?.has(id)) await db.collection('users').doc(id).set({ data: {} })
    return api.main({ action, args })
  }
}

const event = { id: 'group', title: '出发', startAt: 10, endAt: 20 }
test('不同微信身份的邀请、个人心情、内容归属、移除与旧邀请失效', async () => {
  const call = setup()
  const owner = await call('甲', 'upsertEvent', event)
  const guest = await call('乙', 'snapshot')
  assert.notEqual(owner.state.user.id, guest.state.user.id)
  assert.equal(guest.state.events.length, 0)
  const invite = await call('甲', 'invite', event.id)
  assert.equal((await call('乙', 'join', invite.code)).state.events.length, 1)
  assert.equal((await call('乙', 'join', invite.code)).state.events[0].memberIds.length, 2)
  await call('甲', 'saveDailyMood', event.id, '2026-12-14', '开心')
  assert.equal((await call('乙', 'snapshot')).state.moods.length, 0)
  const published = await call('乙', 'addMoment', event.id, {text:'出发了', images:[]})
  const momentId = published.state.events[0].moments[0].id
  assert.equal((await call('甲', 'snapshot')).state.events[0].moments[0].text, '出发了')
  assert.equal((await call('甲', 'deleteMoment', event.id, momentId)).ok, false)
  assert.equal((await call('甲', 'removeEventMember', event.id, guest.state.user.id)).ok, true)
  assert.equal((await call('乙', 'snapshot')).state.events.length, 0)
  assert.equal((await call('乙', 'join', invite.code)).ok, false)
})
test('最多八名成员，重复加入不占名额', async () => {
  const call = setup()
  await call('甲', 'upsertEvent', event)
  const invite = await call('甲', 'invite', event.id)
  for (let i=1;i<=7;i++) {
    const result = await call('成员'+i,'join',invite.code)
    assert.equal(result.state.events[0].memberIds.length, i+1)
  }
  assert.equal((await call('成员8','join',invite.code)).ok, false)
  assert.equal((await call('成员7','join',invite.code)).state.events[0].memberIds.length, 8)
})
test('较旧的微信选图接口返回统一的照片路径', () => {
  const actions = require('../utils/moment-actions')
  global.wx = { chooseImage: options => options.success({ tempFilePaths: ['wxfile://a.jpg'] }) }
  let paths
  actions.choosePhotos({ count: 1, success: r => { paths = r.tempFiles } })
  assert.equal(paths[0].tempFilePath, 'wxfile://a.jpg')
})
test('云端编辑和重新读取时保留区域及地点分类', async () => {
  const call = setup()
  const stops = [{ name: '杭州市', type: '区域' }, { name: '西湖' }]
  const saved = (await call('甲', 'upsertEvent', { ...event, stops })).state.events[0]
  assert.equal((await call('甲', 'upsertEvent', saved)).ok, true)
  const read = (await call('甲', 'snapshot')).state.events[0].stops
  assert.equal(read[0].type, '区域')
  assert.equal(read[1].type, '地点')
  assert.equal(read[0].id, saved.stops[0].id)
})
test('邀请被撤销、满员和删除时提示明确，老成员可反复直达', async () => {
  const call = setup()
  await call('甲','upsertEvent',event)
  const {code} = await call('甲','invite',event.id)
  const first = await call('乙','join',code)
  assert.equal(first.eventId,event.id)
  for (let i=0;i<6;i++) await call('成员'+i,'join',code)
  assert.match((await call('丙','join',code)).error,/人数已满/)
  assert.equal((await call('乙','join',code)).eventId,event.id)
  await call('甲','removeEventMember',event.id,first.state.user.id)
  assert.match((await call('乙','join',code)).error,/已被移除/)
  assert.match((await call('丙','join',code)).error,/已失效/)
  const fresh = await call('甲','invite',event.id)
  assert.equal((await call('乙','join',fresh.code)).eventId,event.id)
  await call('甲','deleteEvent',event.id)
  assert.match((await call('乙','join',fresh.code)).error,/移除/)
})
test('微信标记风险、建议复核或接口异常时，发布和编辑保留原状态', async () => {
  let verdict = 'pass'
  const call = setup({
    msgSecCheck: async () => verdict === 'error' ? Promise.reject(new Error('timeout')) : { errCode: 0, result: { suggest: verdict } },
    imgSecCheck: async () => { throw Object.assign(new Error('rejected'), { errCode: 87014 }) }
  })
  await call('甲', 'upsertEvent', event)
  const published = await call('甲', 'addMoment',event.id,{text:'原文'})
  const id = published.state.events[0].moments[0].id
  for (verdict of ['risky','review','error',undefined]) {
    assert.equal((await call('甲','updateMoment',event.id,id,{text:'修改'})).ok,false)
    assert.equal((await call('甲','addMomentComment',event.id,id,null,'测试评论')).ok,false)
    assert.equal((await call('甲','upsertEvent',{...event,title:'修改'})).ok,false)
  }
  const snap = (await call('甲','snapshot')).state.events[0]
  assert.equal(snap.title,event.title)
  assert.equal(snap.moments[0].text,'原文')
  assert.equal(snap.moments[0].comments.length,0)
  assert.equal((await call('甲','upload',event.id,'/9j/AQ==')).ok,false)
})

test('昵称长度、组合表情、空白字符与兼容计数', () => {
  const { nickname } = require('../utils/nickname')
  const source = fs.readFileSync(require.resolve('../utils/nickname'), 'utf8')
  assert.equal(source, fs.readFileSync(require.resolve('../cloudfunctions/shiguangData/nickname'), 'utf8'))
  const fallback = { module: {}, Intl: {} }
  vm.runInNewContext(source, fallback)
  for (const fn of [nickname, fallback.module.exports.nickname]) {
    for (const val of ['', '  ', '\u200b', '昵称\n', '一二三四五六七八九', 42]) assert.ok(fn(val).error)
    for (const val of ['好', '👨‍👩‍👧‍👦', '👍🏽', 'e\u0301', '🇨🇳']) assert.equal(fn(val).length, 1)
    assert.equal(fn(' 一二三四五六七🌅 ').length, 8)
    assert.equal(fn('  小 满  ').name, '小 满')
  }
})

test('仅更新当前微信账号，昵称审核失败、刷新和他人访问不会覆盖旧值', async () => {
  const call = setup({ msgSecCheck: async ({ content }) => ({ errCode: 0, result: { suggest: content === '拒绝' ? 'review' : 'pass' } }) })
  const name = '一二三四五六七🌅'
  assert.equal((await call('甲', 'saveProfile', 'name', name)).name, name)
  for (const bad of ['拒绝', ' ', name + '九', undefined]) assert.equal((await call('甲', 'saveProfile', 'name', bad)).ok, false)
  assert.equal((await call('乙', 'saveProfile', 'name', '改名', '甲')).ok, false)
  assert.equal((await call('', 'saveProfile', 'name', '改名')).ok, false)
  assert.notEqual((await call('乙', 'snapshot')).state.user.name, name)
  assert.equal((await call('甲', 'upsertEvent', event)).state.user.name, name)
})

test('头像与昵称独立更新，图片审核失败不覆盖，按本人及版本读取，可恢复默认', async () => {
  let reject = false
  const call = setup({
    msgSecCheck: async () => ({ errCode: 0, result: { suggest: 'pass' } }),
    imgSecCheck: async () => ({ errCode: reject ? 87014 : 0 })
  })
  // 仅模拟 JPEG 标记，图片解码与取景另在模拟器实测。
  const data = Buffer.from('ffd8ffc0000b080200020001011100ffda0008010100003f0011ffd9', 'hex').toString('base64')
  for (const invalid of ['invalid', data.slice(0, -4), 'a'.repeat(700000)]) assert.equal((await call('甲', 'saveProfile', 'avatar', invalid)).ok, false)
  const saved = await call('甲', 'saveProfile', 'avatar', data)
  assert.ok(saved.avatarVersion)
  await call('甲', 'saveProfile', 'name', '小满')
  reject = true
  assert.equal((await call('甲', 'saveProfile', 'avatar', data)).ok, false)
  const profile = (await call('甲', 'snapshot')).state.user
  assert.equal(profile.name, '小满')
  assert.equal(profile.avatarVersion, saved.avatarVersion)
  assert.equal(profile.avatarContent, undefined)
  assert.equal((await call('甲', 'avatar', saved.avatarVersion)).content, data)
  assert.equal((await call('乙', 'avatar', saved.avatarVersion)).ok, false)
  assert.equal((await call('甲', 'saveProfile', 'avatar', '')).avatarVersion, '')
  assert.equal((await call('甲', 'avatar', saved.avatarVersion)).ok, false)
  assert.equal((await call('甲', 'snapshot')).state.user.name, '小满')
})
