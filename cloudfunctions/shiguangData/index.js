const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const { publicProfile, profileAction } = require('./profile')
const { cleanup } = require('./cleanup')
const { memoryActions } = require('./memories')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const hash = value => crypto.createHash('sha256').update(value).digest('hex')
const key = (...parts) => hash(JSON.stringify(parts)).slice(0, 32)
const randomId = () => crypto.randomBytes(16).toString('hex')
const label = id => '搭子' + id.slice(0, 4)
const MEMBER_COLORS = ['#D83B68', '#833AB4', '#F77737', '#FCAF45', '#5B6CFF', '#3A8DDE', '#A05A7A', '#6F6F9B']
function check(ok, message = '操作无效或已无权限') {
  if (!ok) throw Object.assign(new Error(message), { publicMessage: message })
}
function text(value, max, optional = false) {
  check(typeof value === 'string' && value.length <= max && (optional || value.trim()))
  return value.trim()
}
function unicodeText(value, max, optional = false, message = '内容格式无效') {
  check(typeof value === 'string', message)
  const trimmed = value.trim()
  check(optional || trimmed, message)
  check(Array.from(trimmed).length <= max, message)
  return trimmed
}
function validId(id) {
  check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id))
  return id
}
function validActionId(id) {
  check(typeof id === 'string' && id.length > 0 && id.length <= 160, '动作标识无效')
  return id
}
function dateKey(value) {
  const date = new Date(value + 8 * 60 * 60 * 1000)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}
function localDateKey(value, timezoneOffset) {
  check(Number.isInteger(timezoneOffset) && timezoneOffset >= -840 && timezoneOffset <= 840, '设备时区无效')
  const date = new Date(value - timezoneOffset * 60 * 1000)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}
function memberColor(eventId, userId, used) {
  const start = parseInt(hash(`${eventId}:${userId}`).slice(0, 8), 16) % MEMBER_COLORS.length
  for (let offset = 0; offset < MEMBER_COLORS.length; offset += 1) {
    const color = MEMBER_COLORS[(start + offset) % MEMBER_COLORS.length]
    if (!used.has(color)) return color
  }
  return MEMBER_COLORS[start]
}
function anticipationState(event) {
  const anticipationCount = Math.max(0, Math.min(100, Number(event.anticipationCount) || 0))
  return {
    anticipationCount,
    anticipationLegacyHearts: event.anticipationLegacyHearts ?? Math.round(anticipationCount * 17 / 100),
    anticipationHearts: event.anticipationHearts || []
  }
}
async function awardAnticipation(tx, event, userId, actionType, actionId, points, now, stopIds = null) {
  const scoreId = key(event._id, userId, actionType, validActionId(actionId))
  if (await read(tx, 'anticipation_scores', scoreId)) return false
  const value = Number.isInteger(points) && points >= 0 ? points : 1
  const state = anticipationState(event)
  const appliedPoints = Math.min(100 - state.anticipationCount, value)
  await put(tx, 'anticipation_scores', scoreId, {
    eventId: event._id, userId, actionType, actionId, points: value, appliedPoints, createdAt: now
  })
  if (!appliedPoints) return true
  const member = await read(tx, 'event_members', key(event._id, userId))
  const color = member?.memberColor || memberColor(event._id, userId, new Set())
  const behaviorIds = stopIds
    ? stopIds.slice(0, Math.ceil(appliedPoints / 2)).map(stopId => key(scoreId, stopId))
    : [scoreId]
  state.anticipationHearts = [...state.anticipationHearts]
  for (const id of behaviorIds) {
    state.anticipationHearts.push({ id, userId, color, sequence: state.anticipationHearts.length + 1 })
  }
  state.anticipationCount += appliedPoints
  await change(tx, 'events', event._id, { ...state, anticipationHearts: db.command.set(state.anticipationHearts) })
  Object.assign(event, state)
  return true
}
async function read(tx, collection, id) {
  try {
    return (await tx.collection(collection).doc(validId(id)).get()).data || null
  } catch (error) {
    if (/document.*(not exist|not found)|文档不存在/i.test(error.message)) return null
    throw error
  }
}
function put(tx, table, id, fields) {
  return tx.collection(table).doc(validId(id)).set({ data: fields })
}
function change(tx, table, id, fields) {
  return tx.collection(table).doc(validId(id)).update({ data: fields })
}
async function rows(table, filter) {
  const result = []
  for (;;) {
    const { data } = await db.collection(table).where(filter).orderBy('_id', 'asc').skip(result.length).limit(100).get()
    result.push(...data)
    if (data.length < 100) return result
  }
}
async function byEvents(table, ids, field = 'eventId', filter = {}) {
  const result = []
  for (let i = 0; i < ids.length; i += 20) {
    result.push(...await rows(table, { ...filter, [field]: db.command.in(ids.slice(i, i + 20)) }))
  }
  return result
}
function asItem(row) {
  const { _id, ...fields } = row
  return { ...fields, id: _id }
}
function authorFor(event, members, nameOf) {
  const removedNames = new Map(members.filter(member => member.status === 'removed')
    .map(member => [member.userId, member.historyName]))
  return row => {
    const authorRemoved = !event.memberIds.includes(row.authorId)
    return {
      authorRemoved,
      authorName: authorRemoved
        ? row.authorNameAtCreation || removedNames.get(row.authorId) || label(row.authorId)
        : nameOf(row.authorId)
    }
  }
}

function publicComments(thread, displayAuthor) {
  const referenced = new Set(thread.filter(comment => !comment.deletedAt)
    .flatMap(comment => [comment.parentId, comment.replyToId]).filter(Boolean))
  return thread.filter(comment => !comment.deletedAt || referenced.has(comment._id)).map(comment => comment.deletedAt
    ? { id: comment._id, deletedAt: comment.deletedAt, createdAt: comment.createdAt, parentId: comment.parentId || '', text: '', authorName: '已删除的评论' }
    : { ...asItem(comment), ...displayAuthor(comment) })
}

async function snapshot(uid, requesterTimezoneOffset = -480) {
  check(Number.isInteger(requesterTimezoneOffset) && requesterTimezoneOffset >= -840 && requesterTimezoneOffset <= 840, '设备时区无效')
  const now = Date.now()
  const [mine, links] = await Promise.all([
    rows('event_members', { userId: uid, status: 'active' }),
    rows('companion_links', { ownerId: uid })
  ])
  const entries = await byEvents('events', mine.map(item => item.eventId), '_id')
  const events = entries.filter(e => !e.deletedAt && e.memberIds.includes(uid)).map(asItem)
  const ids = events.map(e => e.id)
  const memberIds = [...new Set([uid, ...events.flatMap(event => event.memberIds)])]
  const [members, stops, prep, moments, comments, likes, moods, todaysMoods, profiles] = await Promise.all([
    ...['event_members','event_stops','preparations','moments','moment_comments','moment_likes'].map(t => byEvents(t, ids)),
    rows('daily_moods', { userId: uid }),
    byEvents('daily_moods', ids, 'eventId'),
    memberProfiles(memberIds)
  ])
  const user = publicProfile(uid, profiles.get(uid), label)
  const companions = new Map(links.map(link => [link.peerId, {
    id: link.peerId, name: link.nickname, removedAt: link.removedAt || 0
  }]))
  for (const id of memberIds) {
    if (id === uid) continue
    const profile = publicProfile(id, profiles.get(id), label)
    const companion = companions.get(id)
    const alias = companion?.name === label(id) ? '' : companion?.name
    companions.set(id, { ...companion, ...profile, name: alias || profile.name })
  }
  const nameOf = id => id === uid ? user.name : profiles.get(id)?.displayName || companions.get(id)?.name || label(id)
  const grouped = (list, field) => {
    const groups = new Map()
    for (const row of list) {
      const id = row[field]
      if (!groups.has(id)) groups.set(id, [])
      groups.get(id).push(row)
    }
    return id => groups.get(id) || []
  }
  const statusFor = grouped(members.filter(m => m.status === 'active' && m.statusText?.trim()), 'eventId')
  const legacyMoodByUser = new Map()
  for (const mood of todaysMoods.sort((first, second) => (second.updatedAt || 0) - (first.updatedAt || 0))) {
    const profile = profiles.get(mood.userId)
    const timezoneOffset = mood.userId === uid ? requesterTimezoneOffset :
      (Number.isInteger(profile?.dailyMoodTimezoneOffset) ? profile.dailyMoodTimezoneOffset : -480)
    const memberToday = localDateKey(now, timezoneOffset)
    if (mood.date !== memberToday) continue
    if (!legacyMoodByUser.has(mood.userId)) legacyMoodByUser.set(mood.userId, mood)
  }
  const dailyMoodOf = userId => {
    const profile = profiles.get(userId)
    const timezoneOffset = userId === uid ? requesterTimezoneOffset :
      (Number.isInteger(profile?.dailyMoodTimezoneOffset) ? profile.dailyMoodTimezoneOffset : -480)
    const memberToday = localDateKey(now, timezoneOffset)
    if (profile?.dailyMoodDate === memberToday) return profile.dailyMood || ''
    return legacyMoodByUser.get(userId)?.mood || ''
  }
  const dailyMoodSharedOf = userId => {
    const profile = profiles.get(userId)
    const timezoneOffset = userId === uid ? requesterTimezoneOffset :
      (Number.isInteger(profile?.dailyMoodTimezoneOffset) ? profile.dailyMoodTimezoneOffset : -480)
    const memberToday = localDateKey(now, timezoneOffset)
    if (profile?.dailyMoodDate === memberToday) return profile.dailyMoodShared !== false
    return legacyMoodByUser.get(userId)?.shared !== false
  }
  const stopsFor = grouped(stops.sort((a,b) => a.order - b.order), 'eventId')
  const prepFor = grouped(prep.sort((a,b) => a.order - b.order), 'eventId')
  const commentsFor = grouped(comments.sort((a,b) => a.createdAt - b.createdAt), 'momentId')
  const likesFor = grouped(likes, 'momentId')
  const momentsFor = grouped(moments.filter(m => !m.deletedAt).sort((a,b) => b.createdAt - a.createdAt), 'eventId')
  for (const event of events) {
    delete event.customCoverContent
    const eventRows = members.filter(member => member.eventId === event.id && member.status === 'active')
    const assignedColors = new Set()
    const colorByUser = {}
    for (const memberId of event.memberIds) {
      const row = eventRows.find(member => member.userId === memberId)
      if (!row) continue
      const color = row.memberColor && !assignedColors.has(row.memberColor)
        ? row.memberColor
        : memberColor(event.id, memberId, assignedColors)
      assignedColors.add(color)
      colorByUser[memberId] = color
      if (row.memberColor !== color) {
        row.memberColor = color
        await change(db, 'event_members', row._id, { memberColor: color })
      }
    }
    event.memberColors = colorByUser
    Object.assign(event, anticipationState(event))
    event.stops = stopsFor(event.id).map(asItem)
    event.location = event.stops[0] || null
    event.prepItems = prepFor(event.id).map(asItem)
    event.memberStatuses = statusFor(event.id).map(m => ({ userId: m.userId, status: m.statusText.trim(), memberColor: colorByUser[m.userId] }))
    event.dailyMoods = eventRows.filter(member => event.memberIds.includes(member.userId))
      .map(member => {
        const profile = profiles.get(member.userId)
        const offset = member.userId === uid ? requesterTimezoneOffset :
          (Number.isInteger(profile?.dailyMoodTimezoneOffset) ? profile.dailyMoodTimezoneOffset : -480)
        return { userId: member.userId, date: localDateKey(now, offset), mood: dailyMoodOf(member.userId), shared: dailyMoodSharedOf(member.userId) }
      })
      .filter(mood => mood.mood && mood.shared)
    const displayAuthor = authorFor(event, members.filter(member => member.eventId === event.id), nameOf)
    event.moments = momentsFor(event.id).map(row => ({
      ...asItem(row), ...displayAuthor(row),
      likedBy: likesFor(row._id).map(like => like.userId),
      comments: publicComments(commentsFor(row._id), displayAuthor)
    }))
  }
  user.dailyMood = dailyMoodOf(uid)
  user.dailyMoodShared = dailyMoodSharedOf(uid)
  const ownTimezoneOffset = requesterTimezoneOffset
  user.dailyMoodDate = profiles.get(uid)?.dailyMoodDate === localDateKey(now, ownTimezoneOffset) ||
    legacyMoodByUser.has(uid) ? localDateKey(now, ownTimezoneOffset) : ''
  user.dailyMoodTimezoneOffset = ownTimezoneOffset
  return { user, companions: [...companions.values()], events: events.sort((a,b) => b.createdAt - a.createdAt),
    moods: moods.filter(m => ids.includes(m.eventId)), dailyMoodPromptDate: profiles.get(uid)?.dailyMoodPromptDate || '' }
}

async function memberProfiles(ids) {
  const batches = []
  for (let i = 0; i < ids.length; i += 20) {
    batches.push(db.collection('users').where({ _id: db.command.in(ids.slice(i, i + 20)) })
      .field({ _id: true, displayName: true, avatarVersion: true, dailyMoodPromptDate: true, dailyMood: true, dailyMoodDate: true, dailyMoodTimezoneOffset: true, dailyMoodShared: true }).limit(20).get())
  }
  const results = await Promise.all(batches)
  return new Map(results.flatMap(({ data }) => data.map(row => [row._id, row])))
}

async function memberEvent(tx, eventId, uid) {
  const event = await read(tx, 'events', eventId)
  check(event && !event.deletedAt && event.memberIds.includes(uid))
  return event
}
function validCoverCrop(crop) {
  return crop && Number.isFinite(crop.zoom) && crop.zoom >= 1 && crop.zoom <= 2.5 &&
    Number.isFinite(crop.x) && crop.x >= 0 && crop.x <= 100 &&
    Number.isFinite(crop.y) && crop.y >= 0 && crop.y <= 100
}

async function saveEventCover(tx, uid, args, now) {
  const [eventId, mode, content, crop, version, expectedRevision] = args
  const event = await memberEvent(tx, validId(eventId), uid)
  const covers = event.customCovers || []
  check(covers.length <= 1, '请更新小程序后管理多张封面')
  if (covers.length) {
    const first = covers[0]
    if (mode === 'crop') {
      return saveEventCovers(tx, uid, [eventId, [{ id: first.id, crop }], expectedRevision ?? version], now)
    }
    check(mode === 'image' || mode === 'restore')
  }
  const currentVersion = event.customCoverVersion || ''
  const currentRevision = event.coverRevision || currentVersion
  if ((expectedRevision !== undefined && expectedRevision !== currentRevision) ||
      (expectedRevision === undefined && version !== currentVersion)) {
    throw Object.assign(new Error('封面已被其他成员更新'), {
      publicMessage: '封面已被其他成员更新', code: 'COVER_CONFLICT'
    })
  }
  if (covers.length) await tx.collection('moment_media').doc(covers[0].id).remove()
  const coverRevision = randomId()
  if (mode === 'restore') {
    await change(tx, 'events', eventId, {
      customCovers: [], customCoverContent: '', customCoverVersion: '', customCoverCrop: null, coverRevision, updatedAt: now
    })
    return { coverVersion: '', coverRevision, crop: null }
  }
  check(mode === 'image' || mode === 'crop', '封面操作无效')
  check(validCoverCrop(crop), '封面构图参数无效')
  if (mode === 'crop') check(event.customCoverContent, '当前没有可调整的自定义封面')
  else check(typeof content === 'string' && content.length > 0, '请先选择封面照片')
  await change(tx, 'events', eventId, {
    ...(mode === 'image' ? { customCoverContent: content } : {}),
    customCovers: [], customCoverVersion: coverRevision, customCoverCrop: db.command.set(crop), coverRevision, updatedAt: now
  })
  return { coverVersion: coverRevision, coverRevision, crop }
}

// Cover records share the private media collection but never have a momentId.
async function saveEventCovers(tx, uid, args, now) {
  const [eventId, items, expected] = args
  const event = await memberEvent(tx, validId(eventId), uid)
  if (expected !== (event.coverRevision || event.customCoverVersion || '')) {
    throw Object.assign(new Error('封面版本冲突'), { code: 'COVER_CONFLICT', publicMessage: '封面已被其他成员更新' })
  }
  check(Array.isArray(items) && items.length <= 6, '最多添加 6 张封面')
  check(items.every(item => item && validCoverCrop(item.crop)), '封面构图参数无效')
  check(new Set(items.map(item => validId(item.id))).size === items.length, '请勿重复添加同一张封面')
  const previous = new Set((event.customCovers || []).map(item => item.id))
  const seen = new Set(items.map(item => item.id))
  const customCovers = []
  for (const item of items) {
    const { zoom, x, y } = item.crop
    let id = item.id
    if (id === 'legacy') {
      check(event.customCoverContent && !previous.size, '原封面已变更')
      id = randomId()
      await put(tx, 'moment_media', id, { kind: 'cover', eventId, bound: true,
        createdAt: now, securityVersion: 1, content: event.customCoverContent })
    } else if (!previous.has(id)) {
      const media = await read(tx, 'moment_media', id)
      check(media?.kind === 'cover' && media.eventId === eventId && !media.bound &&
        media.ownerId === uid && media.securityVersion === 1, '封面不可用，请重新选择照片')
      await change(tx, 'moment_media', id, { bound: true })
    }
    customCovers.push({ id, crop: { zoom, x, y } })
  }
  for (const id of previous) {
    if (!seen.has(id)) await tx.collection('moment_media').doc(id).remove()
  }
  const coverRevision = randomId()
  const coverVersion = items.length ? coverRevision : ''
  const crop = customCovers[0]?.crop || null
  await change(tx, 'events', eventId, { customCovers, customCoverContent: '', customCoverCrop: db.command.set(crop),
    customCoverVersion: coverVersion, coverRevision, updatedAt: now })
  return { customCovers, coverRevision, coverVersion, crop }
}

async function readEventCover(uid, eventId, version, imageId) {
  const event = await memberEvent(db, validId(eventId), uid)
  check(version && event.customCoverVersion === version, '相聚封面已更新')
  const list = event.customCovers || []
  if (!list.length) {
    check(event.customCoverContent && (!imageId || imageId === 'legacy'))
    return { actorId: uid, eventId, version, imageId: 'legacy', content: event.customCoverContent,
      crop: event.customCoverCrop || { zoom: 1, x: 50, y: 50 } }
  }
  const item = imageId ? list.find(entry => entry.id === imageId) : list[0]
  check(item)
  const media = await read(db, 'moment_media', item.id)
  check(media?.kind === 'cover' && media.bound && media.eventId === eventId)
  return { actorId: uid, eventId, version, imageId: item.id, crop: item.crop, content: media.content }
}

async function readCommentThread(uid, eventId, momentId) {
  const event = await memberEvent(db, eventId, uid)
  const moment = await read(db, 'moments', momentId)
  check(moment && !moment.deletedAt && moment.eventId === eventId, '这条动态已无法查看')
  const [thread, members, profiles] = await Promise.all([
    rows('moment_comments', { eventId, momentId }),
    rows('event_members', { eventId }),
    memberProfiles(event.memberIds)
  ])
  const missingNames = event.memberIds.filter(id => id !== uid && !profiles.get(id)?.displayName)
  const aliases = await Promise.all(missingNames.map(id => read(db, 'companion_links', key(uid, id))))
  const aliasNames = new Map(missingNames.map((id, index) => [id, aliases[index]?.nickname]))
  // A member can be removed or the moment deleted while the thread is being read.
  const currentEvent = await memberEvent(db, eventId, uid)
  const currentMoment = await read(db, 'moments', momentId)
  check(currentMoment && !currentMoment.deletedAt, '这条动态已无法查看')
  check(currentEvent.memberIds.length === event.memberIds.length &&
    currentEvent.memberIds.every(id => event.memberIds.includes(id)), '相聚成员已变化，请重试')
  const displayAuthor = authorFor(currentEvent, members, id => profiles.get(id)?.displayName || aliasNames.get(id) || label(id))
  return {
    eventId, momentId,
    ...anticipationState(currentEvent),
    comments: publicComments(thread.sort((left, right) => left.createdAt - right.createdAt), displayAuthor)
  }
}

async function saveEvent(tx, uid, input, now, creatingOnly, requestId = '') {
  const id = validId(input.id)
  const current = await read(tx, 'events', id)
  check(!current || (current.creatorId === uid && (creatingOnly || !current.deletedAt)))
  if (current && creatingOnly) return { eventId: id }
  if (requestId) {
    const scoreId = key(id, uid, 'event_save_request', validActionId(requestId))
    if (await read(tx, 'anticipation_scores', scoreId)) return { eventId: id }
  }
  const { startAt, endAt, stops = [] } = input
  check(Number.isSafeInteger(startAt) && Number.isSafeInteger(endAt) && startAt <= endAt && Math.abs(startAt) < 8640000000000000 && Math.abs(endAt) < 8640000000000000)
  check(Array.isArray(stops) && stops.length <= 30, '最多保存 30 个地点')
  const stopIds = []
  for (const [order, stop] of stops.entries()) {
    const preservedStopId = current && current.stopIds.includes(stop.id) ? stop.id : ''
    const stopId = preservedStopId || (requestId
      ? key(id, uid, 'stop', requestId, String(order))
      : randomId())
    check(!stopIds.includes(stopId))
    stopIds.push(stopId)
    check(stop.type == null || ['区域', '地点'].includes(stop.type), '地点类型无效')
    const place = { eventId: id, order, type: stop.type || '地点', name: text(stop.name, 200), address: text(stop.address || '', 512, true) }
    if (stop.latitude != null || stop.longitude != null) {
      check(Number.isFinite(stop.latitude) && Math.abs(stop.latitude) <= 90 && Number.isFinite(stop.longitude) && Math.abs(stop.longitude) <= 180)
      Object.assign(place, { latitude: stop.latitude, longitude: stop.longitude })
    }
    await put(tx, 'event_stops', stopId, place)
  }
  for (const previous of current?.stopIds || []) {
    if (!stopIds.includes(previous)) await tx.collection('event_stops').doc(previous).remove()
  }
  const fields = { title: text(input.title, 100), subtitle: text(input.subtitle || input.title, 100),
    startAt, endAt, stopIds, visibility: 'members', updatedAt: now,
    coverImage: /^\/assets\/(travel|destinations)\/[\w-]+\.jpg$/.test(input.coverImage) ? input.coverImage : '/assets/travel/travel-hero.jpg' }
  if (current) {
    await change(tx, 'events', id, fields)
  } else {
    await put(tx, 'events', id, { ...fields, memberIds: [uid], creatorId: uid, createdAt: now, anticipationCount: 0, inviteVersion: 0 })
    await put(tx, 'event_members', key(id, uid), { eventId: id, userId: uid, role: 'owner', status: 'active', memberColor: memberColor(id, uid, new Set()), joinedAt: now })
  }
  const addedStopIds = stopIds.filter(stopId => !current?.stopIds?.includes(stopId))
  const points = addedStopIds.length * 2
  const operationId = requestId || randomId()
  if (points) await awardAnticipation(tx, { ...current, _id: id, anticipationCount: current?.anticipationCount || 0 }, uid,
    'stop_add', operationId, points, now, addedStopIds)
  if (requestId) await put(tx, 'anticipation_scores', key(id, uid, 'event_save_request', validActionId(requestId)), {
    eventId: id, userId: uid, actionType: 'event_save_request', actionId: requestId, points: 0, createdAt: now
  })
  return { eventId: id }
}
async function join(tx, uid, code, now) {
  check(typeof code === 'string' && /^[a-f0-9]{32}$/.test(code), '邀请码无效')
  const invite = await read(tx, 'invites', hash(code))
  check(invite, '邀请码无效')
  const eventId = invite.eventId
  const event = await read(tx, 'events', eventId)
  check(event && !event.deletedAt, '活动已结束或移除')
  if (event.memberIds.includes(uid)) return { eventId }
  check(now < event.endAt, '相聚已结束，无法加入')
  if (invite.version !== event.inviteVersion) {
    const member = await read(tx, 'event_members', key(eventId, uid))
    check(false, member?.status === 'removed' ? '你已被移除，请联系创建者重新邀请' : '邀请已失效，请向创建者索取新邀请')
  }
  check(invite.expiresAt > now, '邀请已过期，请向创建者索取新邀请')
  check(event.memberIds.length < 8, '人数已满，最多 8 人')
  check(invite.usesRemaining > 0, '邀请已失效，请向创建者索取新邀请')
  await change(tx, 'events', eventId, { memberIds: event.memberIds.concat(uid), updatedAt: now })
  const usedColors = new Set()
  for (const memberId of event.memberIds) {
    const member = await read(tx, 'event_members', key(eventId, memberId))
    if (member?.memberColor) usedColors.add(member.memberColor)
  }
  await put(tx, 'event_members', key(eventId, uid), { eventId, userId: uid, role: 'member', status: 'active', memberColor: memberColor(eventId, uid, usedColors), joinedAt: now })
  await change(tx, 'invites', invite._id, { usesRemaining: invite.usesRemaining - 1 })
  return { eventId }
}
async function markDailyMoodPrompt(tx, uid, day) {
  const profile = await read(tx, 'users', uid)
  check(profile, '账号尚未就绪，请重试')
  if (profile.dailyMoodPromptDate !== day) await change(tx, 'users', uid, { dailyMoodPromptDate: day })
}

async function mutate(tx, uid, request, legacyPhotos) {
  const { action, args } = request
  const [eventId, id, third, fourth, fifth] = args
  const now = Date.now()
  if (action === 'upsertEvent') return saveEvent(tx, uid, eventId, now, id === true, typeof third === 'string' ? third : '')
  if (action === 'saveEventCovers') return saveEventCovers(tx, uid, args, now)
  if (action === 'uploadEventCover') {
    await memberEvent(tx, validId(eventId), uid)
    const file = randomId()
    await put(tx, 'moment_media', file, { kind: 'cover', eventId, ownerId: uid, createdAt: now, securityVersion: 1, content: id })
    return { file, actorId: uid }
  }
  if (action === 'saveEventCover') return saveEventCover(tx, uid, args, now)
  if (action === 'join') return join(tx, uid, eventId, now)
  if (action === 'saveCompanion' || action === 'removeCompanion') {
    const peerId = eventId ? validId(eventId) : 'contact-' + randomId()
    const linkId = key(uid, peerId)
    const previous = await read(tx, 'companion_links', linkId)
    const nickname = action === 'saveCompanion' ? text(id, 24) : previous?.nickname || label(peerId)
    await put(tx, 'companion_links', linkId, { ownerId: uid, peerId, nickname, updatedAt: now,
      removedAt: action === 'removeCompanion' ? now : 0 })
    return {}
  }
  if (action === 'completeDailyMoodPrompt') {
    check(args.length === 1 || args.length === 2, '心情日期无效')
    const [day, requestedTimezoneOffset] = args
    const timezoneOffset = args.length === 1 ? -480 : requestedTimezoneOffset
    const today = args.length === 1 ? dateKey(now) : localDateKey(now, timezoneOffset)
    check(day === today, '日期已更新，请重新选择')
    await markDailyMoodPrompt(tx, uid, today)
    await change(tx, 'users', uid, { dailyMoodTimezoneOffset: timezoneOffset })
    return { dailyMoodPromptDate: today, dailyMoodPromptTimezoneOffset: timezoneOffset }
  }
  if (action === 'saveDailyMood' || action === 'removeDailyMood') {
    const isLegacyCall = action === 'saveDailyMood' ? !/^\d{4}-\d{2}-\d{2}$/.test(args[0]) && args.length === 4 : args.length === 3
    const hasSharedArgument = action === 'saveDailyMood' && args.length === 4 && !isLegacyCall
    check(isLegacyCall || args.length === (action === 'saveDailyMood' ? (hasSharedArgument ? 4 : 3) : 2), '心情日期无效')
    const legacyEventId = isLegacyCall ? args[0] : ''
    const day = isLegacyCall ? args[1] : args[0]
    const mood = action === 'saveDailyMood' ? (isLegacyCall ? args[2] : args[1]) : ''
    const timezoneOffset = isLegacyCall ? -480 : (action === 'saveDailyMood' ? args[2] : args[1])
    const shared = hasSharedArgument ? args[3] : true
    check(typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day))
    if (isLegacyCall) await memberEvent(tx, validId(legacyEventId), uid)
    const today = isLegacyCall ? dateKey(now) : localDateKey(now, timezoneOffset)
    check(day === today, '日期已更新，请重新选择')
    const profile = await read(tx, 'users', uid)
    check(profile, '账号尚未就绪，请重试')
    if (action === 'removeDailyMood') {
      await change(tx, 'users', uid, { dailyMood: '', dailyMoodDate: day, dailyMoodTimezoneOffset: timezoneOffset, dailyMoodShared: true, dailyMoodPromptDate: day, updatedAt: now })
      return { dailyMoodChange: { date: day, mood: '', updatedAt: now }, dailyMoodPromptDate: day, dailyMoodPromptTimezoneOffset: timezoneOffset }
    }
    check(['开心', '期待', '平静', '疲惫', '低落', '烦躁', '着急', '忙碌'].includes(mood), '心情选项无效')
    check(typeof shared === 'boolean', '心情可见范围无效')
    await change(tx, 'users', uid, { dailyMood: mood, dailyMoodDate: day, dailyMoodTimezoneOffset: timezoneOffset, dailyMoodShared: shared, dailyMoodPromptDate: day, updatedAt: now })
    return { dailyMoodChange: { date: day, mood, shared, updatedAt: now }, dailyMoodPromptDate: day, dailyMoodPromptTimezoneOffset: timezoneOffset }
  }
  if (action === 'deleteEvent') {
    const event = await read(tx, 'events', eventId)
    check(event?.creatorId === uid)
    if (event.deletedAt) return {}
    check(event.memberIds.includes(uid))
    await change(tx, 'events', eventId, { deletedAt: now })
    for (const user of event.memberIds) {
      await change(tx, 'event_members', key(eventId, user), { status: 'removed' })
    }
    return {}
  }
  const event = await memberEvent(tx, eventId, uid)
  const owner = event.creatorId === uid
  if (action === 'invite') {
    check(owner && event.memberIds.length < 8)
    check(now < event.endAt, '相聚已结束，无法邀请新成员')
    const code = randomId()
    const expiresAt = Math.min(now + 86400000, event.endAt)
    await put(tx, 'invites', hash(code), { eventId, tokenHash: hash(code), creatorId: uid,
      expiresAt, usesRemaining: 8 - event.memberIds.length, version: event.inviteVersion, createdAt: now })
    return { code, version: event.inviteVersion, expiresAt }
  }
  if (action === 'removeEventMember') {
    check(owner && id !== uid && event.memberIds.includes(id))
    await change(tx, 'events', eventId, { memberIds: event.memberIds.filter(user => user !== id), inviteVersion: event.inviteVersion + 1 })
    const profile = await read(tx, 'users', id)
    await change(tx, 'event_members', key(eventId, id), { status: 'removed', historyName: profile?.displayName || label(id) })
  } else if (action === 'setMemberStatus') {
    // 旧客户端传入 eventId, userId, status；新参数只需 eventId, status。
    const status = unicodeText(typeof third === 'string' ? third : id, 8, true, '状态最多 8 个字符')
    const member = await read(tx, 'event_members', key(eventId, uid))
    check(member?.status === 'active', '你已不是该事件成员')
    const requestId = typeof fourth === 'string' && fourth && fourth !== uid ? fourth : randomId()
    if (typeof fourth === 'string' && fourth !== uid &&
        await read(tx, 'anticipation_scores', key(eventId, uid, 'status', requestId))) return {}
    const previousStatus = member.statusText?.trim() || ''
    // 保留 statusText 字段以兼容历史记录；清除时置空，读取端会过滤空状态。
    await change(tx, 'event_members', key(eventId, uid), { statusText: status, updatedAt: now })
    await awardAnticipation(tx, event, uid, 'status', requestId,
      status && status !== previousStatus ? 1 : 0, now)
  } else if (action === 'increaseAnticipation') {
    const step = Number.isInteger(id) && id >= 1 && id <= 10 ? id : 1
    await awardAnticipation(tx, event, uid, 'legacy_manual', randomId(), step, now)
  } else if (['savePreparation','deletePreparation','togglePreparation'].includes(action)) {
    const requestId = action === 'togglePreparation'
      ? (typeof third === 'string' && third && third !== uid ? third : randomId())
      : action === 'savePreparation'
        ? (typeof fourth === 'string' && fourth && fourth !== uid ? fourth : randomId())
        : randomId()
    if (action === 'togglePreparation' && typeof third === 'string' && third !== uid &&
        await read(tx, 'anticipation_scores', key(eventId, uid, 'preparation_complete', requestId))) return {}
    if (id) {
      const prep = await read(tx, 'preparations', id)
      check(prep && prep.eventId === eventId)
      if (action === 'deletePreparation') await tx.collection('preparations').doc(id).remove()
      else if (action === 'savePreparation') await change(tx, 'preparations', id, { title: text(third, 60) })
      else {
        await change(tx, 'preparations', id, { completed: !prep.completed })
        await awardAnticipation(tx, event, uid, 'preparation_complete', requestId, prep.completed ? 0 : 1, now)
      }
    } else {
      check(action === 'savePreparation')
      const preparationId = requestId ? key(eventId, uid, 'preparation', requestId) : randomId()
      if (await read(tx, 'anticipation_scores', key(eventId, uid, 'preparation_add', validActionId(requestId)))) return {}
      if (!await read(tx, 'preparations', preparationId)) {
        await put(tx, 'preparations', preparationId, { eventId, title: text(third, 60), order: now, completed: false })
        await awardAnticipation(tx, event, uid, 'preparation_add', requestId, 1, now)
      }
    }
  } else if (action === 'upload') {
    check(typeof id === 'string' && id.length < 850000 && /^(\/9j\/|iVBORw0KGgo)[A-Za-z0-9+/=]+$/.test(id), '请选择较小的 JPG 或 PNG 照片')
    const file = third ? key(uid, eventId, validId(third), hash(id)) : randomId()
    const previous = await read(tx, 'moment_media', file)
    if (!previous) {
      await put(tx, 'moment_media', file, { eventId, ownerId: uid, createdAt: now, securityVersion: 1, content: id })
    } else {
      check(previous.content === id, '照片已变更，请重新选择')
    }
    return { file }
  } else if (action === 'photo') {
    const photo = await read(tx, 'moment_media', id)
    check(photo && !photo.kind && photo.eventId === eventId && photo.momentId)
    const moment = await read(tx, 'moments', photo.momentId)
    check(moment && !moment.deletedAt && moment.images.includes(id))
    return { content: photo.content }
  } else {
    const creating = action === 'addMoment'
    const momentId = creating ? (id.id ? key(eventId, uid, validId(id.id)) : randomId()) : validId(id)
    const moment = await read(tx, 'moments', momentId)
    if (creating && moment) return { momentId, phaseAtCreation: moment.phaseAtCreation }
    check(creating || (moment && moment.eventId === eventId && (!moment.deletedAt || (action === 'deleteMoment' && moment.authorId === uid))))
    if (creating || action === 'updateMoment') {
      check(creating || moment.authorId === uid)
      const input = creating ? id : third
      const { images = [] } = input
      const keepLocation = !creating && (input.stopId === undefined || input.stopId === moment.stopId)
      const stopId = keepLocation ? moment.stopId || '' : input.stopId || ''
      const stop = !keepLocation && stopId ? await read(tx, 'event_stops', stopId) : null
      check(keepLocation || !stopId || (stop?.eventId === eventId && event.stopIds.includes(stopId)), '地点已变更，请重新选择')
      check(Array.isArray(images) && images.length <= 9 && new Set(images).size === images.length)
      const content = text(input.text, 500, true)
      check(content || images.length)
      for (const [sortOrder, file] of images.entries()) {
        const media = await read(tx, 'moment_media', file)
        check(media && !media.kind && media.ownerId === uid && media.eventId === eventId && (!media.momentId || media.momentId === momentId))
        check(media.securityVersion === 1 || legacyPhotos.get(file) === hash(media.content), '照片需要重新审核')
        await change(tx, 'moment_media', file, { momentId, sortOrder, securityVersion: 1 })
      }
      const fields = { eventId, authorId: uid, text: content, images, stopId,
        locationName: keepLocation ? moment.locationName || '' : stop?.name || '', mood: text(input.mood || '', 32, true), updatedAt: now }
      if (creating) {
        const phaseAtCreation = now < event.startAt ? 'before' : now < event.endAt ? 'during' : 'after'
        const profile = await read(tx, 'users', uid)
        await put(tx, 'moments', momentId, { ...fields, authorNameAtCreation: profile?.displayName || label(uid), createdAt: now, phaseAtCreation })
        const points = 2 + (images.length ? 1 : 0)
        await awardAnticipation(tx, event, uid, 'moment', momentId, points, now)
        return { momentId, phaseAtCreation }
      }
      await change(tx, 'moments', momentId, fields)
      for (const file of moment.images || []) {
        if (!images.includes(file)) {
          const media = await read(tx, 'moment_media', file)
          if (media?.momentId === momentId) await tx.collection('moment_media').doc(file).remove()
        }
      }
      return { momentId, phaseAtCreation: moment.phaseAtCreation }
    } else if (action === 'deleteMoment') {
      check(moment.authorId === uid)
      if (!moment.deletedAt) await change(tx, 'moments', momentId, { deletedAt: now })
    } else if (action === 'toggleMomentLike' || action === 'setMomentLike') {
      const likeId = key(momentId, uid)
      const previous = await read(tx, 'moment_likes', likeId)
      check(action === 'toggleMomentLike' || typeof third === 'boolean')
      const liked = action === 'toggleMomentLike' ? !previous : third
      const requestId = typeof fourth === 'string' && fourth ? fourth : randomId()
      if (typeof fourth === 'string' && fourth &&
          await read(tx, 'anticipation_scores', key(eventId, uid, 'like', validActionId(requestId)))) return {}
      if (!liked && previous) await tx.collection('moment_likes').doc(likeId).remove()
      if (liked && !previous) {
        await put(tx, 'moment_likes', likeId, { eventId, momentId, userId: uid, createdAt: now })
        await awardAnticipation(tx, event, uid, 'like', requestId, 1, now)
      } else if (action === 'setMomentLike') {
        await awardAnticipation(tx, event, uid, 'like', requestId, 0, now)
      } else if (!liked && previous) {
        await awardAnticipation(tx, event, uid, 'like', requestId, 0, now)
      }
    } else if (action === 'setCommentLike') {
      const comment = await read(tx, 'moment_comments', third)
      check(comment && !comment.deletedAt && comment.eventId === eventId && comment.momentId === momentId && typeof fourth === 'boolean')
      const likedBy = new Set(comment.likedBy || [])
      if (fourth) likedBy.add(uid)
      else likedBy.delete(uid)
      await change(tx, 'moment_comments', third, { likedBy: [...likedBy] })
    } else if (action === 'addMomentComment') {
      const token = args[5]
      const commentId = token ? key(eventId, momentId, uid, validId(token)) : randomId()
      if (token && await read(tx, 'moment_comments', commentId)) return { commentId }
      const profile = await read(tx, 'users', uid)
      const fields = { eventId, momentId, authorId: uid, authorNameAtCreation: profile?.displayName || label(uid), text: text(fourth, 500), createdAt: now }
      if (fifth) {
        const target = await read(tx, 'moment_comments', fifth)
        check(target && !target.deletedAt && target.eventId === eventId && target.momentId === momentId, '原评论已无法回复')
        fields.parentId = target.parentId || target._id
        fields.replyToId = target._id
      }
      await put(tx, 'moment_comments', commentId, fields)
      await awardAnticipation(tx, event, uid, 'comment', commentId, 1, now)
      return { commentId }
    } else {
      check(action === 'updateMomentComment' || action === 'deleteMomentComment')
      const comment = await read(tx, 'moment_comments', third)
      check(comment && comment.eventId === eventId && comment.momentId === momentId && comment.authorId === uid)
      if (action === 'deleteMomentComment') {
        if (!comment.deletedAt) await change(tx, 'moment_comments', third, { deletedAt: now, text: '', likedBy: [], authorNameAtCreation: '' })
      } else {
        check(!comment.deletedAt)
        await change(tx, 'moment_comments', third, { text: text(fifth, 500), updatedAt: now })
      }
    }
  }
  return {}
}

// 体验版应急开关：微信内容审核返回 45009（当日额度耗尽）时降级放行；
// 提交微信审核或发布正式版前请将默认值改为 false，或在云函数环境变量设置 SECURITY_QUOTA_FALLBACK=false。
function allowQuotaFallback() {
  const flag = typeof process === 'undefined' ? '' : String(process.env.SECURITY_QUOTA_FALLBACK ?? '').trim().toLowerCase()
  if (['0', 'false', 'off'].includes(flag)) return false
  if (['1', 'true', 'on'].includes(flag)) return true
  return true
}

async function securityCheck(method, payload, quotaFallback = true) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let result
    try {
      result = await cloud.openapi.security[method](payload)
    } catch (error) {
      const code = Number(error.errCode ?? error.errcode)
      if (code === 45009 && attempt === 0) {
        console.warn('content security retry', method, code)
        await new Promise(resolve => setTimeout(resolve, 500))
        continue
      }
      if (code === 45009 && quotaFallback && allowQuotaFallback()) return
      console.warn('content security', method, code)
      check(false, securityErrorMessage(code))
    }
    const code = Number(result?.errCode ?? result?.errcode)
    if (code === 45009 && attempt === 0) {
      console.warn('content security retry', method, code)
      await new Promise(resolve => setTimeout(resolve, 500))
      continue
    }
    if (code === 45009 && quotaFallback && allowQuotaFallback()) return
    check(code === 0, securityErrorMessage(code))
    if (method === 'msgSecCheck') check(result.result?.suggest === 'pass', '文字未通过微信安全审核')
    return
  }
}

function securityErrorMessage(code) {
  if (code === 87014) return '内容未通过微信安全审核'
  if (code === 45009) return '微信内容审核请求频率受限或额度暂不可用，请稍后重试，草稿会保留'
  return '微信内容审核暂不可用，请稍后重试'
}

async function checkImage(content, quotaFallback = true) {
  check(typeof content === 'string' && content.length < 850000 && /^(\/9j\/|iVBORw0KGgo)[A-Za-z0-9+/=]+$/.test(content), '请选择较小的 JPG 或 PNG 照片')
  await securityCheck('imgSecCheck', { media: {
    contentType: content.startsWith('/9j/') ? 'image/jpeg' : 'image/png',
    value: Buffer.from(content, 'base64')
  } }, quotaFallback)
}

async function moderate(request, uid, openid) {
  const { action, args } = request
  let fields
  let scene = 3
  const legacyPhotos = new Map()
  switch (action) {
    case 'upsertEvent': {
      const event = args[0]
      const previous = await read(db, 'events', event.id)
      check(!previous || (previous.creatorId === uid && !previous.deletedAt))
      const stops = event.stops || []
      check(Array.isArray(stops) && stops.length <= 30)
      fields = [event.title, event.subtitle, ...stops.flatMap(stop => [stop.name, stop.address])]
      break
    }
    case 'uploadEventCover':
    case 'upload':
      await memberEvent(db, args[0], uid)
      await checkImage(args[1])
      return legacyPhotos
    case 'addMoment':
    case 'updateMoment': {
      await memberEvent(db, args[0], uid)
      const input = action === 'addMoment' ? args[1] : args[2]
      fields = [input.text, input.locationName, input.mood]
      const images = input.images || []
      check(Array.isArray(images) && images.length <= 9)
      for (const id of images) {
        const media = await read(db, 'moment_media', id)
        check(media && !media.kind && media.eventId === args[0] && media.ownerId === uid)
        if (media.securityVersion !== 1) {
          await checkImage(media.content)
          legacyPhotos.set(id, hash(media.content))
        }
      }
      break
    }
    case 'saveCompanion': fields = [args[1]]; scene = 1; break
    case 'setMemberStatus':
      await memberEvent(db, args[0], uid)
      unicodeText(typeof args[2] === 'string' ? args[2] : args[1], 8, true, '状态最多 8 个字符')
      return legacyPhotos
    case 'savePreparation': fields = [args[2]]; break
    case 'addMomentComment': fields = [args[3]]; scene = 2; break
    case 'updateMomentComment': fields = [args[4]]; scene = 2; break
    case 'saveEventCover': {
      await memberEvent(db, args[0], uid)
      if (args[1] === 'image') await checkImage(args[2])
      return legacyPhotos
    }
    case 'invite': {
      const event = await memberEvent(db, args[0], uid)
      check(event.creatorId === uid)
      fields = [event.title]
      break
    }
    default: return legacyPhotos
  }
  if (!['upsertEvent','saveCompanion','addMoment','updateMoment','invite'].includes(action)) {
    await memberEvent(db, args[0], uid)
  }
  const parts = [...new Set(fields.filter(v => v != null).map(v => text(v, 512, true)).filter(Boolean))]
  let batch = ''
  for (const part of parts) {
    if (batch.length + part.length + 1 > 2000) {
      await securityCheck('msgSecCheck', { openid, version: 2, scene, content: batch })
      batch = ''
    }
    batch += (batch ? '\n' : '') + part
  }
  if (batch) await securityCheck('msgSecCheck', { openid, version: 2, scene, content: batch })
  return legacyPhotos
}

async function existingCreation(request, uid) {
  const { action, args } = request
  if (action === 'upsertEvent' && args[1] === true) {
    const event = await read(db, 'events', args[0].id)
    if (event?.creatorId === uid) return { eventId: event._id }
  }
  if (action === 'upload' && args[2]) {
    const eventId = args[0]
    await memberEvent(db, eventId, uid)
    if (typeof args[1] !== 'string' || args[1].length >= 850000) return null
    const file = key(uid, eventId, validId(args[2]), hash(args[1]))
    if (await read(db, 'moment_media', file)) return { file }
  }
  if (action === 'addMoment' && args[1]?.id) {
    await memberEvent(db, args[0], uid)
    const moment = await read(db, 'moments', key(args[0], uid, validId(args[1].id)))
    if (moment) return { momentId: moment._id, phaseAtCreation: moment.phaseAtCreation }
  }
  if (action === 'addMomentComment' && args[5]) {
    await memberEvent(db, args[0], uid)
    const comment = await read(db, 'moment_comments', key(args[0], args[1], uid, validId(args[5])))
    if (comment) return { commentId: comment._id }
  }
  return null
}

const anticipationWrites = new Set([
  'upsertEvent', 'setMemberStatus', 'savePreparation', 'togglePreparation',
  'addMoment', 'toggleMomentLike', 'setMomentLike', 'addMomentComment'
])

async function readAnticipationReceipt(request, result, uid) {
  if (!anticipationWrites.has(request.action)) return {}
  const eventId = result.eventId || request.args[0]
  const event = await read(db, 'events', eventId)
  if (!event || event.deletedAt || !event.memberIds.includes(uid)) return {}
  return { anticipation: { eventId, ...anticipationState(event) } }
}

async function accountDeletionStatus(uid) {
  const events = await rows('events', { creatorId: uid, deletedAt: db.command.exists(false) })
  return events.map(({ _id, title }) => ({ id: _id, title: title || '未命名相聚' }))
}

async function deleteAccount(uid) {
  check((await accountDeletionStatus(uid)).length === 0, '请先删除你创建的所有相聚')
  await db.runTransaction(async tx => {
    if (await read(tx, 'users', uid)) await change(tx, 'users', uid, { deletingAccount: true })
  })
  await memories.ensureCollections()
  await memories.deleteOwned(uid)
  const memberships = await rows('event_members', { userId: uid, status: 'active' })
  for (const membership of memberships) {
    const event = await read(db, 'events', membership.eventId)
    if (!event || event.deletedAt || event.creatorId === uid || !event.memberIds?.includes(uid)) continue
    const memberColors = { ...(event.memberColors || {}) }
    delete memberColors[uid]
    await change(db, 'events', event._id, { memberIds: event.memberIds.filter(id => id !== uid), memberColors, inviteVersion: (event.inviteVersion || 0) + 1, updatedAt: Date.now() })
  }
  const moments = await rows('moments', { authorId: uid })
  for (const moment of moments) await change(db, 'moments', moment._id, { authorId: '', authorNameAtCreation: '已注销用户' })
  const comments = await rows('moment_comments', { authorId: uid })
  for (const comment of comments) await change(db, 'moment_comments', comment._id, { authorId: '', authorNameAtCreation: '已注销用户' })
  const likedComments = await rows('moment_comments', { likedBy: db.command.all([uid]) })
  for (const comment of likedComments) await change(db, 'moment_comments', comment._id, { likedBy: (comment.likedBy || []).filter(id => id !== uid) })
  const ownedMedia = await rows('moment_media', { ownerId: uid })
  for (const media of ownedMedia) await change(db, 'moment_media', media._id, { ownerId: 'anonymous' })
  const removable = [
    ['moment_likes', { userId: uid }], ['daily_moods', { userId: uid }], ['anticipation_scores', { userId: uid }],
    ['event_members', { userId: uid }], ['companion_links', { ownerId: uid }], ['companion_links', { peerId: uid }],
    ['invites', { creatorId: uid }]
  ]
  for (const [table, filter] of removable) {
    for (const row of await rows(table, filter)) await db.collection(table).doc(row._id).remove()
  }
  for (const event of await rows('events', { creatorId: uid })) {
    const memberColors = { ...(event.memberColors || {}) }
    delete memberColors[uid]
    await change(db, 'events', event._id, { creatorId: '', memberIds: (event.memberIds || []).filter(id => id !== uid), memberColors })
  }
  await db.collection('users').doc(uid).remove()
}

const memories = memoryActions({ db, read, rows, put, change, check, validId, key, hash, dateKey, checkImage, securityCheck })

exports.main = async request => {
  const { APPID, OPENID } = cloud.getWXContext()
  try {
    if (!OPENID && request.Type === 'Timer' && request.TriggerName === 'shiguangCleanup') {
      await memories.ensureCollections()
      await cleanup(db, Date.now(), read)
      return { ok: true }
    }
    check(APPID === 'wx3010a5fbe5e2a213' && OPENID, '请重新登录微信')
    const uid = hash(APPID + ':' + OPENID)
    check(Array.isArray(request.args))
    if (memories.actions.has(request.action)) {
      const result = await memories.run(request.action, request.args, uid, OPENID, Date.now())
      if (request.action === 'saveMemory') console.info('memory save success')
      return { ok: true, actorId: uid, ...result }
    }
    if (request.action === 'accountDeletionStatus') return { ok: true, createdEvents: await accountDeletionStatus(uid) }
    if (request.action === 'deleteAccount') {
      await deleteAccount(uid)
      return { ok: true, deleted: true }
    }
    if (request.action === 'inviteQRCode') {
      const [eventId, code, envVersion] = request.args
      check(['develop', 'trial', 'release'].includes(envVersion), '小程序版本环境无效')
      const event = await memberEvent(db, validId(eventId), uid)
      check(event.creatorId === uid, '仅创建者可以生成邀请二维码')
      check(Date.now() < event.endAt, '相聚已结束，无法邀请新成员')
      check(event.memberIds.length < 8, '人数已满，最多 8 人')
      check(typeof code === 'string' && /^[a-f0-9]{32}$/.test(code), '邀请码无效')
      const invite = await read(db, 'invites', hash(code))
      check(invite && invite.creatorId === uid && invite.eventId === eventId && invite.version === event.inviteVersion && invite.expiresAt > Date.now() && invite.usesRemaining > 0, '邀请码已过期，请重新生成')
      const result = await cloud.openapi.wxacode.getUnlimited({ scene: code, page: 'pages/invite/index', envVersion, width: 430 })
      const buffer = Buffer.isBuffer(result) ? result : result?.buffer
      check(buffer && buffer.length, '二维码生成失败，请稍后重试')
      return { ok: true, qrBase64: buffer.toString('base64'), expiresAt: invite.expiresAt }
    }
    if (request.action === 'avatar') {
      const [version, peerId, eventId] = request.args
      check(request.args.length === 1 || request.args.length === 3)
      let userId = uid
      if (request.args.length === 3) {
        userId = validId(peerId)
        const event = await memberEvent(db, eventId, uid)
        check(event.memberIds.includes(userId))
      }
      const user = await read(db, 'users', userId)
      check(user?.avatarContent && user.avatarVersion === version, '头像已更新，请刷新')
      return { ok: true, content: user.avatarContent, version: user.avatarVersion, id: userId }
    }
    if (request.action === 'eventCover') {
      const [eventId, version] = request.args
      return { ok: true, ...(await readEventCover(uid, eventId, version, request.args[2])) }
    }
    if (request.action === 'commentThread') {
      const [eventId, momentId] = request.args
      return { ok: true, actorId: uid, thread: await readCommentThread(uid, eventId, momentId) }
    }
    if (request.action === 'saveProfile') {
      const result = await profileAction({ db, uid, openid: OPENID, args: request.args,
        check, securityCheck, checkImage, randomId })
      return { ok: true, ...result }
    }
    let result = await existingCreation(request, uid)
    if (!result) {
      const legacyPhotos = await moderate(request, uid, OPENID)
      result = request.action === 'snapshot' ? {} : await db.runTransaction(tx => mutate(tx, uid, request, legacyPhotos))
    }
    if (['invite', 'upload', 'uploadEventCover', 'photo'].includes(request.action)) return { ok: true, ...result }
    if (request.action === 'saveEventCovers') return { ok: true, ...result, actorId: uid }
    try {
      return { ok: true, ...result, actorId: uid, state: await snapshot(uid, request.timezoneOffset ?? -480) }
    } catch (error) {
      if (request.action === 'snapshot') throw error
      console.error('refresh', error.message)
      const receipt = await readAnticipationReceipt(request, result, uid).catch(() => ({}))
      return { ok: true, ...result, ...receipt, actorId: uid, refreshRequired: true }
    }
  } catch (error) {
    if (memories.actions.has(request.action) && request.action !== 'getMemoryPhoto') {
      const reason = error.code === 'MEMORY_CONFLICT' ? 'conflict' : /审核/.test(error.publicMessage || '') ? 'moderation' : error.publicMessage ? 'rejected' : 'unavailable'
      console.warn('memory action failed', request.action, reason)
    }
    if (!error.publicMessage) console.error(request.action, error.message)
    return { ok: false, error: error.publicMessage || '云端暂时不可用，请重试',
      ...(['COVER_CONFLICT', 'MEMORY_CONFLICT', 'MEMORY_GONE'].includes(error.code) ? { code: error.code } : {}) }
  }
}
