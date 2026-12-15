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
test('已发布动态和回应读取当前昵称，共同成员才能读取对方的头像', async () => {
  const call = setup()
  const { state } = await call('甲', 'upsertEvent', event)
  const ownerId = state.user.id
  const posted = await call('甲', 'addMoment', event.id, { text: '旧动态' })
  const momentId = posted.state.events[0].moments[0].id
  await call('甲', 'addMomentComment', event.id, momentId, null, '旧回应')
  const data = Buffer.from('ffd8ffc0000b080200020001011100ffda0008010100003f0011ffd9', 'hex').toString('base64')
  const { avatarVersion } = await call('甲', 'saveProfile', 'avatar', data)
  await call('甲', 'saveProfile', 'name', '新昵称')
  const { code } = await call('甲', 'invite', event.id)
  const joined = await call('乙', 'join', code)
  await call('乙', 'saveCompanion', ownerId, '我的备注')
  for (const viewer of ['甲', '乙']) {
    const { state } = await call(viewer, 'snapshot')
    const [moment] = state.events[0].moments
    assert.equal(moment.authorName, '新昵称')
    assert.equal(moment.comments[0].authorName, '新昵称')
    const profile = viewer === '甲' ? state.user : state.companions.find(member => member.id === ownerId)
    assert.equal(profile.name, viewer === '甲' ? '新昵称' : '我的备注')
    assert.equal(profile.avatarVersion, avatarVersion)
    assert.equal(profile.avatarContent, undefined)
  }
  assert.equal((await call('乙', 'avatar', avatarVersion, ownerId, event.id)).content, data)
  assert.equal((await call('乙', 'avatar', 'invalid-version', ownerId, event.id)).ok, false)
  assert.equal((await call('丙', 'avatar', avatarVersion, ownerId, event.id)).ok, false)
  await call('甲', 'removeEventMember', event.id, joined.state.user.id)
  assert.equal((await call('乙', 'avatar', avatarVersion, ownerId, event.id)).ok, false)
})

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
test('成员状态按 Unicode 最多 8 个字符，清除置空且快照不返回空状态', async () => {
  const call = setup()
  await call('甲', 'upsertEvent', event)
  assert.equal((await call('甲', 'setMemberStatus', event.id, '今天在期待')).ok, true)
  assert.equal((await call('甲', 'snapshot')).state.events[0].memberStatuses[0].status, '今天在期待')
  assert.equal((await call('甲', 'setMemberStatus', event.id, '👨‍👩‍👧‍👦')).ok, true)
  assert.equal((await call('甲', 'setMemberStatus', event.id, '一二三四五六七八九')).ok, false)
  assert.equal((await call('甲', 'setMemberStatus', event.id, '')).ok, true)
  assert.equal((await call('甲', 'snapshot')).state.events[0].memberStatuses.length, 0)
})
test('期待值按成员动作首次发生计分，重复、取消和修改不重复计分', async () => {
  const call = setup()
  await call('甲', 'upsertEvent', event)
  const invite = await call('甲', 'invite', event.id)
  const joined = await call('乙', 'join', invite.code)
  const colors = joined.state.events[0].memberColors
  assert.ok(colors[joined.state.user.id])
  assert.ok(colors[joined.state.events[0].creatorId])
  assert.notEqual(colors[joined.state.user.id], colors[joined.state.events[0].creatorId])
  assert.equal((await call('甲', 'saveDailyMood', event.id, '2026-12-15', '开心')).state.events[0].anticipationCount, 1)
  assert.equal((await call('甲', 'saveDailyMood', event.id, '2026-12-15', '期待')).state.events[0].anticipationCount, 1)
  assert.equal((await call('甲', 'setMemberStatus', event.id, '今天在期待')).state.events[0].anticipationCount, 2)
  assert.equal((await call('甲', 'setMemberStatus', event.id, '准备出发')).state.events[0].anticipationCount, 2)
  const posted = await call('甲', 'addMoment', event.id, { text: '出发了', images: [] })
  const momentId = posted.state.events[0].moments[0].id
  assert.equal(posted.state.events[0].anticipationCount, 3)
  assert.equal((await call('乙', 'toggleMomentLike', event.id, momentId)).state.events[0].anticipationCount, 4)
  assert.equal((await call('乙', 'toggleMomentLike', event.id, momentId)).state.events[0].anticipationCount, 4)
  assert.equal((await call('乙', 'toggleMomentLike', event.id, momentId)).state.events[0].anticipationCount, 4)
  assert.equal((await call('乙', 'addMomentComment', event.id, momentId, null, '期待见面')).state.events[0].anticipationCount, 5)
})
test('较旧的微信选图接口返回统一的照片路径', () => {
  const actions = require('../utils/moment-actions')
  global.wx = { chooseImage: options => options.success({ tempFilePaths: ['wxfile://a.jpg'] }) }
  let paths
  actions.choosePhotos({ count: 1, success: r => { paths = r.tempFiles } })
  assert.equal(paths[0].tempFilePath, 'wxfile://a.jpg')
})

test('微信审核额度用完时返回具体原因，动态和回应可在额度恢复后重试', async () => {
  let review = () => ({ errCode: 0, result: { suggest: 'pass' } })
  const call = setup({ msgSecCheck: async () => review() })
  await call('甲', 'upsertEvent', event)
  const posted = await call('甲', 'addMoment', event.id, { text: '已发布的动态' })
  const momentId = posted.state.events[0].moments[0].id

  review = () => { throw Object.assign(new Error('api freq out of limit'), { errCode: 45009 }) }
  const blockedPost = await call('甲', 'addMoment', event.id, { text: '新动态' })
  assert.equal(blockedPost.ok, false)
  assert.match(blockedPost.error, /额度已用完/)
  review = () => ({ errcode: 45009 })
  const blockedComment = await call('甲', 'addMomentComment', event.id, momentId, null, '新回应')
  assert.equal(blockedComment.ok, false)
  assert.match(blockedComment.error, /额度已用完/)
  const beforeRetry = (await call('甲', 'snapshot')).state.events[0].moments
  assert.equal(beforeRetry.length, 1)
  assert.equal(beforeRetry[0].comments.length, 0)

  review = () => ({ errCode: 0, result: { suggest: 'pass' } })
  assert.equal((await call('甲', 'addMoment', event.id, { text: '新动态' })).ok, true)
  assert.equal((await call('甲', 'addMomentComment', event.id, momentId, null, '新回应')).ok, true)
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

test('旧版评论、同线程回复与评论点赞兼容，跨动态拒绝，删除主评后保留回复', async () => {
  const call = setup()
  await call('甲', 'upsertEvent', event)
  const posted = await call('甲', 'addMoment', event.id, { text: '相聚' })
  const moment = posted.state.events[0].moments[0].id
  const comments = result => result.state.events[0].moments.find(item => item.id === moment).comments
  const legacy = await call('甲', 'addMomentComment', event.id, moment, null, '旧版评论')
  const root = comments(legacy)[0].id
  const { code } = await call('甲', 'invite', event.id)
  await call('乙', 'join', code)
  const reply = await call('乙', 'addMomentComment', event.id, moment, null, '回复', root)
  assert.equal(comments(reply)[1].parentId, root)
  const child = comments(reply)[1].id
  const nested = await call('甲', 'addMomentComment', event.id, moment, null, '二级回复', child)
  assert.equal(comments(nested)[2].parentId, root)
  assert.equal(comments(nested)[2].replyToId, child)
  for (let i = 0; i < 2; i++) {
    const liked = await call('乙', 'setCommentLike', event.id, moment, root, true)
    assert.equal(comments(liked)[0].likedBy.length, 1)
  }
  assert.equal(comments(await call('乙', 'setCommentLike', event.id, moment, root, false))[0].likedBy.length, 0)
  assert.equal((await call('丙', 'setCommentLike', event.id, moment, root, true)).ok, false)
  const other = await call('甲', 'addMoment', event.id, {text:'另一条'})
  const otherId = other.state.events[0].moments.find(item => item.id !== moment).id
  assert.equal((await call('甲', 'addMomentComment', event.id, otherId, null, '回复', root)).ok, false)
  assert.equal((await call('乙', 'deleteMomentComment', event.id, moment, root)).ok, false)
  const remaining = comments(await call('甲', 'deleteMomentComment', event.id, moment, root))
  assert.equal(remaining.length, 2)
  assert.ok(remaining.some(item => item.id === child))
})
