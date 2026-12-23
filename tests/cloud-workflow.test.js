const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const crypto = require('node:crypto')

const { setup } = require('./helpers/cloud-fixture')

const event = { id: 'group', title: '出发', startAt: 10, endAt: Date.now() + 86400000 }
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
  await call('甲', 'saveDailyMood', require('../utils/date').businessDay(Date.now()), '开心', -480)
  assert.equal((await call('乙', 'snapshot')).state.moods.length, 0)
  const published = await call('乙', 'addMoment', event.id, {text:'出发了', images:[]})
  const momentId = published.state.events[0].moments[0].id
  assert.equal((await call('甲', 'snapshot')).state.events[0].moments[0].text, '出发了')
  assert.equal((await call('甲', 'deleteMoment', event.id, momentId)).ok, false)
  assert.equal((await call('甲', 'removeEventMember', event.id, guest.state.user.id)).ok, true)
  assert.equal((await call('乙', 'snapshot')).state.events.length, 0)
  assert.equal((await call('乙', 'join', invite.code)).ok, false)
})
test('今日个人心情按设备本地日期记录，并展示给所有共同事件成员', async () => {
  const call = setup()
  const { businessDay } = require('../utils/date')
  const now = Date.now()
  const today = businessDay(now)
  const timezoneOffset = -480
  const trip = { ...event, startAt: now + 3 * 86400000, endAt: now + 4 * 86400000 }
  const another = { ...trip, id: 'another-trip' }
  const owner = (await call('甲', 'upsertEvent', trip)).state.user
  await call('甲', 'upsertEvent', another)
  const { code } = await call('甲', 'invite', trip.id)
  const guest = (await call('乙', 'join', code)).state.user

  await call('甲', 'setMemberStatus', trip.id, '准备出发')
  const first = await call('甲', 'saveDailyMood', today, '期待', timezoneOffset)
  assert.equal(first.state.dailyMoodPromptDate, today)
  assert.equal(first.state.user.dailyMood, '期待')
  assert.equal(first.state.user.dailyMoodDate, today)
  assert.equal(first.state.user.dailyMoodShared, true)
  const retry = await call('甲', 'saveDailyMood', today, '期待', timezoneOffset)
  const firstTrip = first.state.events.find(item => item.id === trip.id)
  assert.equal(retry.state.events.find(item => item.id === trip.id).anticipationCount, firstTrip.anticipationCount)
  assert.equal((await call('丙', 'saveDailyMood', today, '开心', timezoneOffset)).ok, true)

  let read = (await call('乙', 'snapshot')).state
  assert.equal(read.dailyMoodPromptDate, '')
  assert.equal(read.moods.length, 0)
  assert.equal(read.events[0].dailyMoods.find(item => item.userId === owner.id).mood, '期待')
  assert.equal(read.events[0].memberStatuses.find(item => item.userId === owner.id).status, '准备出发')
  assert.equal((await call('丙', 'snapshot')).state.events.length, 0)
  assert.equal(first.state.events.find(item => item.id === another.id).dailyMoods[0].mood, '期待')

  const privateMood = await call('甲', 'saveDailyMood', today, '低落', timezoneOffset, false)
  assert.equal(privateMood.state.user.dailyMoodShared, false)
  read = (await call('乙', 'snapshot')).state
  assert.equal(read.events[0].dailyMoods.some(item => item.userId === owner.id), false)
  const privateProfileId = crypto.createHash('sha256').update('wx3010a5fbe5e2a213:甲').digest('hex')
  delete call.tables.get('users').get(privateProfileId).dailyMoodShared
  read = (await call('乙', 'snapshot')).state
  assert.equal(read.events[0].dailyMoods.find(item => item.userId === owner.id).mood, '低落')
  const visibleMood = await call('甲', 'saveDailyMood', today, '期待', timezoneOffset, true)
  assert.equal(visibleMood.state.user.dailyMoodShared, true)

  const skipped = await call('乙', 'completeDailyMoodPrompt', today, timezoneOffset)
  assert.equal(skipped.state.dailyMoodPromptDate, today)
  assert.equal(skipped.state.moods.length, 0)
  const chosen = await call('乙', 'saveDailyMood', today, '开心', timezoneOffset)
  assert.equal(chosen.state.events[0].dailyMoods.length, 2)
  const cleared = await call('甲', 'removeDailyMood', today, timezoneOffset)
  assert.equal(cleared.state.dailyMoodPromptDate, today)
  assert.equal(cleared.state.user.dailyMood, '')
  assert.equal(cleared.state.user.dailyMoodDate, today)
  assert.equal(cleared.state.events.find(item => item.id === trip.id).dailyMoods[0].userId, guest.id)
  const legacySaved = await call('甲', 'saveDailyMood', trip.id, today, '忙碌', 'entry')
  assert.equal(legacySaved.state.user.dailyMood, '忙碌')
  assert.equal((await call('甲', 'completeDailyMoodPrompt', today)).state.dailyMoodPromptDate, today)
  assert.equal((await call('甲', 'removeDailyMood', trip.id, today, 'entry')).state.user.dailyMood, '')
  assert.equal((await call('甲', 'removeDailyMood', today, timezoneOffset)).ok, true)
  await call('甲', 'removeEventMember', trip.id, guest.id)
  read = (await call('甲', 'snapshot')).state
  assert.equal(read.events.find(item => item.id === trip.id).dailyMoods.length, 0)
  assert.equal((await call('乙', 'snapshot')).state.events.length, 0)

  call.advance(86400000)
  assert.equal((await call('乙', 'completeDailyMoodPrompt', today, timezoneOffset)).ok, false)
  assert.equal((await call('甲', 'saveDailyMood', today, '忙碌', timezoneOffset)).ok, false)
  const tomorrow = businessDay(now + 86400000)
  assert.equal((await call('乙', 'completeDailyMoodPrompt', tomorrow, timezoneOffset)).state.dailyMoodPromptDate, tomorrow)
  const staleUtcDay = new Date(now).toISOString().slice(0, 10)
  assert.equal((await call('甲', 'saveDailyMood', staleUtcDay, '忙碌', 0)).ok, false)
  assert.equal((await call('甲', 'saveDailyMood', today, '忙碌', 841)).ok, false)
  assert.equal((await call('甲', 'saveDailyMood', today, '不开心', timezoneOffset)).ok, false)
  const noEventState = await call('丙', 'snapshot')
  assert.equal(noEventState.state.events.length, 0)
  assert.equal((await call('丙', 'saveDailyMood', tomorrow, '平静', timezoneOffset)).ok, true)
  for (const mood of ['疲惫', '低落', '烦躁']) {
    assert.equal((await call('丙', 'saveDailyMood', tomorrow, mood, timezoneOffset)).state.user.dailyMood, mood)
  }
  assert.equal((await call('丙', 'saveDailyMood', tomorrow, '其他', timezoneOffset)).ok, false)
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
test('期待值按每次有效行为累计，同一请求重试不重复计分', async () => {
  const call = setup()
  await call('甲', 'upsertEvent', event)
  const invite = await call('甲', 'invite', event.id)
  const joined = await call('乙', 'join', invite.code)
  const colors = joined.state.events[0].memberColors
  assert.ok(colors[joined.state.user.id])
  assert.ok(colors[joined.state.events[0].creatorId])
  assert.notEqual(colors[joined.state.user.id], colors[joined.state.events[0].creatorId])
  const baseline = (await call('甲', 'snapshot')).state.events[0].anticipationCount
  const today = require('../utils/date').businessDay(Date.now())
  assert.equal((await call('甲', 'saveDailyMood', today, '开心', -480)).state.events[0].anticipationCount, baseline)
  assert.equal((await call('甲', 'saveDailyMood', today, '期待', -480)).state.events[0].anticipationCount, baseline)
  assert.equal((await call('甲', 'setMemberStatus', event.id, '甲', '今天在期待', 'status-1')).state.events[0].anticipationCount, baseline + 1)
  assert.equal((await call('甲', 'setMemberStatus', event.id, '甲', '准备出发', 'status-2')).state.events[0].anticipationCount, baseline + 2)
  assert.equal((await call('甲', 'setMemberStatus', event.id, '甲', '今天在期待', 'status-1')).state.events[0].memberStatuses[0].status, '准备出发')
  assert.equal((await call('甲', 'snapshot')).state.events[0].anticipationCount, baseline + 2)
  assert.equal((await call('甲', 'setMemberStatus', event.id, '甲', '准备出发', 'status-same')).state.events[0].anticipationCount, baseline + 2)
  assert.equal((await call('甲', 'setMemberStatus', event.id, '甲', '', 'status-clear')).state.events[0].anticipationCount, baseline + 2)
  const posted = await call('甲', 'addMoment', event.id, { text: '出发了', images: [] })
  const momentId = posted.state.events[0].moments[0].id
  assert.equal(posted.state.events[0].anticipationCount, baseline + 4)
  assert.equal((await call('乙', 'toggleMomentLike', event.id, momentId)).state.events[0].anticipationCount, baseline + 5)
  assert.equal((await call('乙', 'toggleMomentLike', event.id, momentId)).state.events[0].anticipationCount, baseline + 5)
  assert.equal((await call('乙', 'toggleMomentLike', event.id, momentId)).state.events[0].anticipationCount, baseline + 6)
  assert.equal((await call('乙', 'addMomentComment', event.id, momentId, null, '期待见面')).state.events[0].anticipationCount, baseline + 7)
})

test('新增站点、准备事项、完成状态和点赞按操作累计并在请求重放时幂等', async () => {
  const call = setup()
  const withStops = { ...event, stops: [{ id: 'one', name: '第一站' }, { id: 'two', name: '第二站' }] }
  let result = await call('甲', 'upsertEvent', withStops, true, 'create-with-stops')
  assert.equal(result.state.events[0].anticipationCount, 4)
  const savedStops = result.state.events[0].stops
  result = await call('甲', 'upsertEvent', withStops, true, 'create-with-stops')
  assert.equal(result.state.events[0].anticipationCount, 4)
  const addedStop = { ...withStops, stops: [...savedStops, { id: 'three', name: '第三站' }] }
  result = await call('甲', 'upsertEvent', addedStop, false, 'add-stop-request')
  assert.equal(result.state.events[0].anticipationCount, 6)
  result = await call('甲', 'upsertEvent', addedStop, false, 'add-stop-request')
  assert.equal(result.state.events[0].anticipationCount, 6)

  const eventId = withStops.id
  result = await call('甲', 'savePreparation', eventId, '', '买车票', 'prep-create-1')
  assert.equal(result.state.events[0].anticipationCount, 7)
  result = await call('甲', 'togglePreparation', eventId, result.state.events[0].prepItems[0].id, 'prep-complete-1')
  assert.equal(result.state.events[0].anticipationCount, 8)
  result = await call('甲', 'togglePreparation', eventId, result.state.events[0].prepItems[0].id, 'prep-complete-1')
  assert.equal(result.state.events[0].prepItems[0].completed, true)
  assert.equal(result.state.events[0].anticipationCount, 8)
  result = await call('甲', 'togglePreparation', eventId, result.state.events[0].prepItems[0].id, 'prep-uncomplete-1')
  assert.equal(result.state.events[0].anticipationCount, 8)
  result = await call('甲', 'togglePreparation', eventId, result.state.events[0].prepItems[0].id, 'prep-complete-2')
  assert.equal(result.state.events[0].anticipationCount, 9)

  const invite = await call('甲', 'invite', eventId)
  await call('乙', 'join', invite.code)
  const { file } = await call('甲', 'upload', eventId, '/9j/abc', 'photo-post')
  const moment = await call('甲', 'addMoment', eventId, { id: 'photo-post', text: '照片记录', images: [file] })
  assert.equal(moment.state.events[0].anticipationCount, 12)
  const hearts = moment.state.events[0].anticipationHearts
  assert.equal(hearts.length, 7)
  assert.equal(hearts.at(-1).color, moment.state.events[0].memberColors[moment.state.user.id])
  const momentId = moment.state.events[0].moments[0].id
  result = await call('乙', 'setMomentLike', eventId, momentId, true, 'like-1')
  assert.equal(result.state.events[0].anticipationCount, 13)
  result = await call('乙', 'setMomentLike', eventId, momentId, false, 'unlike-1')
  assert.equal(result.state.events[0].anticipationCount, 13)
  result = await call('乙', 'setMomentLike', eventId, momentId, true, 'like-2')
  assert.equal(result.state.events[0].anticipationCount, 14)
  assert.equal(result.state.events[0].anticipationHearts.length, 9)
})

test('历史分数保留，批量站点逐个落心，并发触顶只落一颗', async () => {
  const call = setup()
  const { state } = await call('甲', 'upsertEvent', event)
  const owner = state.user.id
  const { code } = await call('甲', 'invite', event.id)
  await call('乙', 'join', code)
  const stored = call.tables.get('events').get(event.id)
  stored.anticipationCount = 97
  const stops = [{ name: '第一站' }, { name: '第二站' }, { name: '第三站' }]
  let result = await call('甲', 'upsertEvent', { ...event, stops }, false, 'batch-stops')
  let updated = result.state.events[0]
  assert.equal(updated.anticipationCount, 100)
  assert.equal(updated.anticipationLegacyHearts, 16)
  assert.equal(updated.stops.length, 3)
  assert.deepEqual(Array.from(updated.anticipationHearts, heart => heart.sequence), [1, 2])
  assert.ok(updated.anticipationHearts.every(heart => heart.userId === owner && heart.color === updated.memberColors[owner]))
  result = await call('甲', 'upsertEvent', { ...event, stops }, false, 'batch-stops')
  assert.equal(result.state.events[0].anticipationHearts.length, 2)
  result = await call('甲', 'addMoment', event.id, { id: 'after-full', text: '满分后仍可发' })
  assert.equal(result.state.events[0].moments.length, 1)
  assert.equal(result.state.events[0].anticipationHearts.length, 2)

  const concurrent = { ...event, id: 'concurrent-group' }
  await call('甲', 'upsertEvent', concurrent)
  const secondInvite = await call('甲', 'invite', concurrent.id)
  const joined = await call('乙', 'join', secondInvite.code)
  call.tables.get('events').get(concurrent.id).anticipationCount = 99
  const writes = await Promise.all([
    call('甲', 'setMemberStatus', concurrent.id, '甲', '准备好了', 'ready-owner'),
    call('乙', 'setMemberStatus', concurrent.id, '乙', '快出发了', 'ready-member')
  ])
  assert.ok(writes.every(write => write.ok))
  result = await call('甲', 'snapshot')
  updated = result.state.events.find(item => item.id === concurrent.id)
  assert.equal(updated.anticipationCount, 100)
  assert.equal(updated.anticipationHearts.length, 1)
  const [heart] = updated.anticipationHearts
  assert.equal(heart.color, updated.memberColors[heart.userId])
  result = await call('甲', 'removeEventMember', concurrent.id, joined.state.user.id)
  const retained = result.state.events.find(item => item.id === concurrent.id).anticipationHearts[0]
  assert.deepEqual(retained, heart)
})
test('较旧的微信选图接口返回统一的照片路径', async () => {
  const actions = require('../utils/moment-actions')
  global.wx = { chooseImage: options => options.success({ tempFilePaths: ['wxfile://a.jpg'] }) }
  let paths
  actions.choosePhotos({ count: 1, success: r => { paths = r.tempFiles } })
  await Promise.resolve()
  assert.equal(paths[0].tempFilePath, 'wxfile://a.jpg')
})

test('体验版默认在微信审核返回 45009 时降级放行，关闭开关后恢复严格拦截', async () => {
  let msgReview = () => { throw Object.assign(new Error('api freq out of limit'), { errCode: 45009 }) }
  let imgReview = () => ({ errcode: 45009 })
  const degraded = setup({ msgSecCheck: async () => msgReview(), imgSecCheck: async () => imgReview() })
  await degraded('甲', 'upsertEvent', event)
  const renamed = await degraded('甲', 'saveProfile', 'name', '星星大王✨')
  assert.equal(renamed.ok, true)
  assert.equal(renamed.name, '星星大王✨')
  const uploaded = await degraded('甲', 'upload', event.id, '/9j/AQ==')
  assert.equal(uploaded.ok, true)
  msgReview = () => ({ errcode: 45009 })
  const posted = await degraded('甲', 'addMoment', event.id, { text: '降级发布的动态', images: [uploaded.file] })
  assert.equal(posted.ok, true)
  const momentId = posted.state.events[0].moments[0].id
  assert.equal((await degraded('甲', 'addMomentComment', event.id, momentId, null, '降级回应')).ok, true)
  // 真实违规内容即使开启降级仍必须拦截
  msgReview = () => ({ errCode: 0, result: { suggest: 'risky' } })
  assert.equal((await degraded('甲', 'saveProfile', 'name', '违规昵称')).ok, false)
  imgReview = () => { throw Object.assign(new Error('rejected'), { errCode: 87014 }) }
  assert.equal((await degraded('甲', 'upload', event.id, '/9j/AQ==')).ok, false)

  // 关闭降级开关（提审/正式版模式）时，45009 返回额度提示并在恢复后可重试
  let strictReview = () => ({ errCode: 0, result: { suggest: 'pass' } })
  const strict = setup({ msgSecCheck: async () => strictReview() }, { SECURITY_QUOTA_FALLBACK: 'false' })
  await strict('甲', 'upsertEvent', event)
  const strictPosted = await strict('甲', 'addMoment', event.id, { text: '已发布的动态' })
  const strictMomentId = strictPosted.state.events[0].moments[0].id

  strictReview = () => { throw Object.assign(new Error('api freq out of limit'), { errCode: 45009 }) }
  const blockedPost = await strict('甲', 'addMoment', event.id, { text: '新动态' })
  assert.equal(blockedPost.ok, false)
  assert.match(blockedPost.error, /额度暂不可用/)
  strictReview = () => ({ errcode: 45009 })
  const blockedComment = await strict('甲', 'addMomentComment', event.id, strictMomentId, null, '新回应')
  assert.equal(blockedComment.ok, false)
  assert.match(blockedComment.error, /额度暂不可用/)
  const beforeRetry = (await strict('甲', 'snapshot')).state.events[0].moments
  assert.equal(beforeRetry.length, 1)
  assert.equal(beforeRetry[0].comments.length, 0)

  strictReview = () => ({ errCode: 0, result: { suggest: 'pass' } })
  assert.equal((await strict('甲', 'addMoment', event.id, { text: '新动态' })).ok, true)
  assert.equal((await strict('甲', 'addMomentComment', event.id, strictMomentId, null, '新回应')).ok, true)
})
test('微信审核接口短时限频后仅重试一次并成功保存', async () => {
  let attempts = 0
  const call = setup({ msgSecCheck: async () => {
    attempts += 1
    if (attempts === 1) return { errCode: 45009 }
    return { errCode: 0, result: { suggest: 'pass' } }
  } })
  await call('甲', 'upsertEvent', event)
  attempts = 0
  const result = await call('甲', 'addMoment', event.id, { text: '限频后重试' })
  assert.equal(result.ok, true)
  assert.equal(attempts, 2)
  assert.equal(result.state.events[0].moments.length, 1)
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
  assert.equal(remaining.filter(item => !item.deletedAt).length, 2)
  assert.equal(remaining.find(item => item.id === root).text, '')
  assert.ok(remaining.some(item => item.id === child))
})

test('创建、发动态、评论和目标点赞重试不重复写入或计分', async () => {
  let allowed = true
  const call = setup({ msgSecCheck: async () => ({ errCode: 0, result: { suggest: allowed ? 'pass' : 'risky' } }) })
  await call('甲', 'upsertEvent', event, true)
  const draft = { id: 'draft-post-1', text: '发了一条动态' }
  const posted = await call('甲', 'addMoment', event.id, draft)
  const momentId = posted.momentId
  assert.ok(momentId)
  assert.equal(posted.phaseAtCreation, 'during')
  const commentArgs = [event.id, momentId, null, '写了一条评论', '', 'draft-comment-1']
  const comment = await call('甲', 'addMomentComment', ...commentArgs)
  allowed = false
  assert.equal((await call('甲', 'upsertEvent', { ...event, title: '重复请求' }, true)).state.events[0].title, event.title)
  assert.equal((await call('甲', 'addMoment', event.id, draft)).momentId, momentId)
  assert.equal((await call('甲', 'addMomentComment', ...commentArgs)).commentId, comment.commentId)
  await call('甲', 'setMomentLike', event.id, momentId, true)
  const saved = (await call('甲', 'setMomentLike', event.id, momentId, true)).state.events[0]
  assert.equal(saved.moments.length, 1)
  assert.equal(saved.moments[0].comments.length, 1)
  assert.equal(saved.moments[0].likedBy.length, 1)
  assert.equal(saved.anticipationCount, 4)
})

test('结束后旧成员仍可进详情和发回味，新成员不可用旧邀请加入', async () => {
  const call = setup()
  const held = { ...event, endAt: Date.now() + 10000 }
  await call('甲', 'upsertEvent', held)
  const { code, expiresAt } = await call('甲', 'invite', held.id)
  assert.equal(expiresAt, held.endAt)
  await call('乙', 'join', code)
  call.advance(20000)
  assert.match((await call('甲', 'invite', held.id)).error, /已结束/)
  assert.match((await call('丙', 'join', code)).error, /已结束/)
  assert.equal((await call('乙', 'join', code)).eventId, held.id)
  assert.equal((await call('乙', 'addMoment', held.id, { text: '回味' })).phaseAtCreation, 'after')
})

test('移除成员保留发表时的署名，编辑文字保留已删除地点和发布阶段', async () => {
  const call = setup()
  const created = await call('甲', 'upsertEvent', { ...event, stops: [{ name: '旧地点' }] })
  const stopId = created.state.events[0].stops[0].id
  const { code } = await call('甲', 'invite', event.id)
  const peer = (await call('乙', 'join', code)).state.user.id
  await call('乙', 'saveProfile', 'name', '原昵称')
  const { momentId } = await call('乙', 'addMoment', event.id, { text: '原文字', stopId })
  await call('甲', 'upsertEvent', { ...event, endAt: 20, stops: [] })
  const edited = await call('乙', 'updateMoment', event.id, momentId, { text: '改文字', stopId })
  assert.equal(edited.phaseAtCreation, 'during')
  assert.equal(edited.state.events[0].moments[0].locationName, '旧地点')
  await call('乙', 'saveProfile', 'name', '新昵称')
  const removed = await call('甲', 'removeEventMember', event.id, peer)
  assert.equal(removed.state.events[0].moments[0].authorName, '原昵称')
  assert.equal(removed.state.events[0].moments[0].authorRemoved, true)
  assert.equal((await call('乙', 'snapshot')).state.events.length, 0)
})

test('媒体上传重试复用记录，清理任务按引用和留存期分批删除', async () => {
  const call = setup()
  const image = '/9j/AAAA'
  await call('甲', 'upsertEvent', event)
  const { file } = await call('甲', 'upload', event.id, image, 'draft-post-1')
  assert.equal((await call('甲', 'upload', event.id, image, 'draft-post-1')).file, file)
  const { file: orphan } = await call('甲', 'upload', event.id, image, 'abandoned-draft')
  const { momentId } = await call('甲', 'addMoment', event.id, { id: 'draft-post-1', text: '带照片', images: [file] })
  await call('甲', 'addMomentComment', event.id, momentId, null, '评论')
  call.advance(25 * 60 * 60 * 1000)
  assert.equal((await call.cleanup()).ok, true)
  assert.equal(call.tables.get('moment_media').has(orphan), false)
  assert.equal(call.tables.get('moment_media').has(file), true)
  await call('甲', 'deleteMoment', event.id, momentId)
  assert.equal((await call('甲', 'photo', event.id, file)).ok, false)
  assert.equal((await call.cleanup()).ok, true)
  assert.equal(call.tables.get('moment_media').has(file), true)
  call.advance(31 * 86400000)
  for (let i = 0; i < 3; i++) assert.equal((await call.cleanup()).ok, true)
  assert.equal(call.tables.get('moment_media').has(file), false)
  assert.equal(call.tables.get('moment_comments').size, 0)
  assert.equal(call.tables.get('moments').get(momentId).text, '')
  assert.ok(call.tables.get('moments').get(momentId).purgedAt)
  const retry = await call('甲', 'addMoment', event.id, { id: 'draft-post-1', text: '原发布', images: [file] })
  assert.equal(retry.momentId, momentId)
  assert.equal(retry.state.events[0].moments.length, 0)
})

test('单条动态的评论回读与相聚快照一致，并重新校验成员和动态归属', async () => {
  const call = setup()
  const created = await call('甲', 'upsertEvent', event)
  const ownerId = created.state.user.id
  const invite = await call('甲', 'invite', event.id)
  const member = await call('乙', 'join', invite.code)
  const { momentId } = await call('甲', 'addMoment', event.id, { text: '照片随记' })
  const { commentId } = await call('甲', 'addMomentComment', event.id, momentId, null, '约好了', '', 'main-comment')
  const reply = await call('乙', 'addMomentComment', event.id, momentId, null, '收到', commentId, 'reply-comment')
  await call('乙', 'setCommentLike', event.id, momentId, commentId, true)
  await call('甲', 'deleteMomentComment', event.id, momentId, commentId)
  const full = await call('甲', 'snapshot')
  const scoped = await call('甲', 'commentThread', event.id, momentId)
  assert.equal(scoped.actorId, ownerId)
  assert.equal(scoped.thread.anticipationCount, full.state.events[0].anticipationCount)
  assert.deepEqual(scoped.thread.comments, full.state.events[0].moments[0].comments)
  assert.equal(scoped.thread.comments.find(item => item.id === commentId).text, '')
  assert.equal(scoped.thread.comments.find(item => item.id === reply.commentId).parentId, commentId)

  await call('甲', 'upsertEvent', { ...event, id: 'other-group' })
  assert.equal((await call('甲', 'commentThread', 'other-group', momentId)).ok, false)
  assert.equal((await call('陌生人', 'commentThread', event.id, momentId)).ok, false)
  await call('甲', 'removeEventMember', event.id, member.state.user.id)
  assert.equal((await call('乙', 'commentThread', event.id, momentId)).ok, false)
  await call('甲', 'deleteMoment', event.id, momentId)
  assert.equal((await call('甲', 'commentThread', event.id, momentId)).ok, false)
})

test('统一评论组件通过客户端和云函数完成发布、回复、点赞、编辑及删除', async () => {
  const call = setup()
  const created = await call('甲', 'upsertEvent', event)
  const { momentId } = await call('甲', 'addMoment', event.id, { text: '联调动态' })
  const { code } = await call('甲', 'invite', event.id)
  await call('乙', 'join', code)
  const root = await call('乙', 'addMomentComment', event.id, momentId, null, '原评论')

  const store = require('../utils/store')
  store.useCloud()
  let definition
  global.Component = value => { definition = value }
  require('../components/moment-comments/index')
  const changes = []
  const panel = {
    ...definition.methods, data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch) },
    triggerEvent(name) { changes.push(name) }
  }
  const page = {}
  let confirm
  global.getCurrentPages = () => [page]
  global.getApp = () => ({ loginToCloud: async () => created.state.user.id })
  global.wx = {
    showToast() {},
    showModal(options) { confirm = options },
    cloud: { callFunction: async ({ data }) => ({ result: await call('甲', data.action, ...data.args) }) }
  }
  assert.equal(await store.refresh(), true)
  panel.open(event.id, momentId)
  assert.equal(panel.data.visibleCommentCount, 1)

  const enter = value => panel.onCommentInput({ detail: { value } })
  const target = (id, mode) => ({ currentTarget: { dataset: { id, mode } } })
  panel.chooseCommentTarget(target(root.commentId, 'reply'))
  enter('同意')
  await panel.submitComment()
  const reply = panel.data.comments.find(item => item.mine)
  assert.equal(reply.parentId, root.commentId)
  assert.equal(panel.data.visibleCommentCount, 2)
  await panel.likeComment(target(root.commentId))
  assert.equal(panel.data.comments.find(item => item.id === root.commentId).liked, true)
  panel.chooseCommentTarget(target(reply.id, 'edit'))
  enter('同意，周末见')
  await panel.submitComment()
  assert.equal(panel.data.comments.find(item => item.id === reply.id).text, '同意，周末见')
  panel.deleteComment(target(reply.id))
  await confirm.success({ confirm: true })
  confirm.complete()
  assert.equal(panel.data.visibleCommentCount, 1)
  assert.equal(store.getMemberEvent(event.id).moments[0].comments.length, 1)
  assert.equal(changes.filter(name => name === 'change').length, 3)
})

test('详情页确认删除后返回首页，创建者重试不改写删除时间', async () => {
  const call = setup()
  const created = await call('甲', 'upsertEvent', event)
  const { code } = await call('甲', 'invite', event.id)
  assert.equal((await call('乙', 'join', code)).ok, true)
  assert.equal((await call('乙', 'deleteEvent', event.id)).ok, false)

  const store = require('../utils/store')
  store.useCloud()
  let definition
  global.Page = value => { definition = value }
  require('../pages/event/index')
  const page = {
    ...definition, eventId: event.id, data: { ...definition.data },
    setData(patch) { Object.assign(this.data, patch) }
  }
  let dialog
  let destination
  global.getApp = () => ({ loginToCloud: async () => created.state.user.id })
  global.wx = {
    showModal(options) { dialog = options },
    switchTab({ url, success }) { destination = url; success() },
    showToast() {},
    cloud: { callFunction: async ({ data }) => ({ result: await call('甲', data.action, ...data.args) }) }
  }

  assert.equal(await store.refresh(), true)
  page.deleteEvent()
  await dialog.success({ confirm: false })
  assert.ok(store.getMemberEvent(event.id))
  page.deleteEvent()
  await dialog.success({ confirm: true })
  assert.equal(destination, '/pages/home/index')
  assert.equal(store.getMemberEvent(event.id), null)
  assert.equal((await call('乙', 'snapshot')).state.events.length, 0)

  const deletedAt = call.tables.get('events').get(event.id).deletedAt
  assert.ok(deletedAt)
  call.advance(1000)
  assert.equal((await call('甲', 'deleteEvent', event.id)).ok, true)
  assert.equal(call.tables.get('events').get(event.id).deletedAt, deletedAt)
  assert.equal((await call('乙', 'deleteEvent', event.id)).ok, false)
})

test('相聚成员可上传封面和调整构图，共享新封面并恢复默认', async () => {
  const call = setup()
  const created = await call('甲', 'upsertEvent', event)
  const image = Buffer.from('ffd8ffc0000b080200020001011100ffda0008010100003f0011ffd9', 'hex').toString('base64')
  const crop = { zoom: 1.6, x: 35, y: 62 }
  const uploaded = await call('甲', 'saveEventCover', event.id, 'image', image, crop, '')
  assert.ok(uploaded.coverVersion)
  assert.equal(uploaded.state.events[0].customCoverVersion, uploaded.coverVersion)
  assert.equal(uploaded.state.events[0].customCoverCrop.zoom, 1.6)
  assert.equal(uploaded.state.events[0].customCoverContent, undefined)
  assert.equal((await call('甲', 'eventCover', event.id, uploaded.coverVersion)).content, image)

  const { code } = await call('甲', 'invite', event.id)
  const joined = await call('乙', 'join', code)
  assert.equal((await call('乙', 'eventCover', event.id, uploaded.coverVersion)).content, image)

  const adjusted = await call('甲', 'saveEventCover', event.id, 'crop', '', { zoom: 2.2, x: 70, y: 25 }, uploaded.coverVersion)
  assert.notEqual(adjusted.coverVersion, uploaded.coverVersion)
  assert.equal(adjusted.coverRevision, adjusted.coverVersion)
  assert.equal(adjusted.state.events[0].customCoverCrop.zoom, 2.2)
  assert.equal((await call('乙', 'eventCover', event.id, adjusted.coverVersion)).crop.y, 25)
  assert.equal((await call('丙', 'eventCover', event.id, adjusted.coverVersion)).ok, false)
  assert.equal((await call('丙', 'saveEventCover', event.id, 'restore', '', null, adjusted.coverVersion)).ok, false)
  for (const mode of ['image', 'crop', 'restore']) {
    const stale = await call('乙', 'saveEventCover', event.id, mode, image, crop, uploaded.coverVersion, uploaded.coverRevision)
    assert.equal(stale.code, 'COVER_CONFLICT')
  }
  assert.equal((await call('甲', 'saveEventCover', event.id, 'crop', '', crop, 'stale-version')).ok, false)
  assert.equal((await call('甲', 'saveEventCover', event.id, 'crop', '', { zoom: 9, x: 50, y: 50 }, adjusted.coverVersion)).ok, false)

  const memberUpdated = await call('乙', 'saveEventCover', event.id, 'image', image, { zoom: 1, x: 50, y: 50 }, adjusted.coverVersion)
  assert.ok(memberUpdated.coverVersion)
  assert.equal((await call('甲', 'eventCover', event.id, memberUpdated.coverVersion)).content, image)
  const restored = await call('乙', 'saveEventCover', event.id, 'restore', '', null, memberUpdated.coverVersion)
  assert.equal(restored.state.events[0].customCoverVersion, '')
  assert.equal(restored.state.events[0].coverRevision, restored.coverRevision)
  const staleDefault = await call('甲', 'saveEventCover', event.id, 'image', image, crop, '', '')
  assert.equal(staleDefault.code, 'COVER_CONFLICT')
  assert.equal(restored.state.events[0].customCoverContent, undefined)
  assert.equal((await call('甲', 'eventCover', event.id, uploaded.coverVersion)).ok, false)
  assert.notEqual(created.state.user.id, joined.state.user.id)
})


test('account deletion blocks owned active events and anonymizes shared posts while removing personal links', async () => {
  const call = setup()
  const owned = await call('甲', 'upsertEvent', event)
  const ownerId = owned.state.user.id
  assert.equal((await call('甲', 'accountDeletionStatus')).createdEvents.length, 1)
  assert.equal((await call('甲', 'deleteAccount')).ok, false)
  await call('甲', 'deleteEvent', event.id)
  const shared = await call('乙', 'upsertEvent', { ...event, id: 'shared' })
  const { code } = await call('乙', 'invite', 'shared')
  const joined = await call('甲', 'join', code)
  const memberId = joined.state.user.id
  const posted = await call('甲', 'addMoment', 'shared', { id: 'authored', text: '共同回忆', images: [] })
  const momentId = posted.state.events[0].moments[0].id
  await call('甲', 'addMomentComment', 'shared', momentId, null, '一起记得')
  await call('甲', 'toggleMomentLike', 'shared', momentId)
  assert.equal((await call('甲', 'deleteAccount')).deleted, true)
  const snapshot = await call('乙', 'snapshot')
  assert.deepEqual(snapshot.state.events[0].memberIds, [shared.state.user.id])
  const moment = snapshot.state.events[0].moments.find(item => item.id === momentId)
  assert.equal(moment.authorId, '')
  assert.equal(moment.authorName, '已注销用户')
  assert.equal(moment.comments[0].authorName, '已注销用户')
  assert.equal(call.tables.get('users').has(ownerId), false)
})

test('invite QR generation validates the active creator invitation and returns the mini-program code image', async () => {
  const call = setup()
  await call('甲', 'upsertEvent', event)
  const { code } = await call('甲', 'invite', event.id)
  const qr = await call('甲', 'inviteQRCode', event.id, code, 'trial')
  assert.equal(qr.qrBase64, Buffer.from('png').toString('base64'))
  assert.equal((await call('乙', 'inviteQRCode', event.id, code, 'trial')).ok, false)
})

test('六张封面共享、独立排序、旧版首图、隔离动态、冲突和草稿清理', async () => {
  const call = setup()
  await call('甲', 'upsertEvent', event)
  const { code } = await call('甲', 'invite', event.id)
  await call('乙', 'join', code)
  const crop = { zoom: 1, x: 50, y: 50 }
  const list = []
  for (let i=0; i<7; i++) {
    const item = await call('甲','uploadEventCover',event.id,'/9j/abc' + i)
    assert.ok(item.file)
    list.push({ id:item.file, crop })
  }
  const save = (who, items, rev='') => call(who,'saveEventCovers',event.id,items,rev)
  assert.equal((await save('甲',list)).ok,false)
  assert.equal((await save('乙',[list[0]])).ok,false)
  assert.equal((await save('丙',[])).ok,false)
  assert.equal((await call('甲','addMoment',event.id,{text:'动态',images:[list[0].id]})).ok,false)
  const { file } = await call('甲','upload',event.id,'/9j/zzz0')
  assert.equal((await save('甲',[{id:file,crop}])).ok,false)
  const saved = await save('甲',list.slice(0,6))
  assert.equal(saved.customCovers.length,6)
  assert.ok(!JSON.stringify(saved).includes('/9j/'))
  const version = saved.coverVersion
  assert.equal((await call('乙','eventCover',event.id,version)).content,'/9j/abc0')
  assert.equal((await call('乙','eventCover',event.id,version,list[4].id)).content,'/9j/abc4')
  assert.equal((await call('乙','eventCover',event.id,version,list[6].id)).ok,false)
  assert.equal((await call('丙','eventCover',event.id,version)).ok,false)
  assert.equal((await call('甲','saveEventCover',event.id,'restore','',null,version)).ok,false)
  assert.equal((await save('乙',[])).code,'COVER_CONFLICT')
  const next=await save('乙',[{...list[2],crop:{...crop,zoom:2}},list[1]],version)
  assert.equal(next.crop.zoom,2)
  assert.equal((await call('甲','eventCover',event.id,next.coverVersion)).content,'/9j/abc2')
  assert.equal(call.tables.get('moment_media').has(list[0].id), false)
  call.advance(86400001)
  await call.cleanup()
  assert.equal(call.tables.get('moment_media').size,2)
  assert.equal((await save('甲',[],next.coverRevision)).ok,true)
  assert.equal(call.tables.get('moment_media').size,0)
})

test('旧单图首次保存迁移，旧客户端仍可调整单张构图并恢复',async()=>{
  const call=setup()
  await call('甲','upsertEvent',event)
  const crop={zoom:1.2,x:30,y:40}
  const old=await call('甲','saveEventCover',event.id,'image','/9j/1234',crop,'')
  const next=await call('甲','saveEventCovers',event.id,[{id:'legacy',crop}],old.coverRevision)
  assert.equal((await call('甲','eventCover',event.id,next.coverVersion)).content,'/9j/1234')
  const changed=await call('甲','saveEventCover',event.id,'crop','',{...crop,x:20},next.coverVersion)
  assert.equal(changed.crop.x,20)
  assert.equal((await call('甲','saveEventCover',event.id,'restore','',null,changed.coverVersion)).ok,true)
  assert.equal(call.tables.get('moment_media').size,0)
})

test('拍一拍期待值支持 step 步进（上限 100 且非法步幅回退为 1）', async () => {
  const call = setup()
  const created = await call('甲', 'upsertEvent', { ...event, id: 'pat-trip' })
  assert.equal(created.state.events[0].anticipationCount, 0)
  const stepped = await call('甲', 'increaseAnticipation', 'pat-trip', 5)
  assert.equal(stepped.state.events[0].anticipationCount, 5)
  const fallbackStep = await call('甲', 'increaseAnticipation', 'pat-trip', 99)
  assert.equal(fallbackStep.state.events[0].anticipationCount, 6)
  let latest
  for (let i = 0; i < 10; i += 1) {
    latest = await call('甲', 'increaseAnticipation', 'pat-trip', 10)
  }
  assert.equal(latest.state.events[0].anticipationCount, 100)
})

test('恢复系统封面后可以重新保存并读回构图', async () => {
  const call = setup()
  await call('甲', 'upsertEvent', event)
  const crop = { zoom: 1, x: 50, y: 50 }
  const reset = await call('甲', 'saveEventCovers', event.id, [], '')
  const { file } = await call('甲', 'uploadEventCover', event.id, '/9j/abc0')
  const saved = await call('甲', 'saveEventCovers', event.id, [{ id: file, crop }], reset.coverRevision)
  assert.equal(saved.ok, true)
  const loaded = await call('甲', 'eventCover', event.id, saved.coverVersion, file)
  assert.equal(loaded.crop.x, 50)
})
