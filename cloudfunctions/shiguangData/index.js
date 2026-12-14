const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const { publicProfile, profileAction } = require('./profile')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const hash = value => crypto.createHash('sha256').update(value).digest('hex')
const key = (...parts) => hash(JSON.stringify(parts)).slice(0, 32)
const randomId = () => crypto.randomBytes(16).toString('hex')
const label = id => '搭子' + id.slice(0, 4)
function check(ok, message = '操作无效或已无权限') {
  if (!ok) throw Object.assign(new Error(message), { publicMessage: message })
}
function text(value, max, optional = false) {
  check(typeof value === 'string' && value.length <= max && (optional || value.trim()))
  return value.trim()
}
function validId(id) {
  check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id))
  return id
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
async function byEvents(table, ids, field = 'eventId') {
  const result = []
  for (let i = 0; i < ids.length; i += 20) {
    result.push(...await rows(table, { [field]: db.command.in(ids.slice(i, i + 20)) }))
  }
  return result
}
function asItem(row) {
  const { _id, ...fields } = row
  return { ...fields, id: _id }
}
async function snapshot(uid) {
  const [profiles, mine, links] = await Promise.all([
    db.collection('users').where({ _id: uid }).field({ displayName: true, avatarVersion: true }).limit(1).get(),
    rows('event_members', { userId: uid, status: 'active' }),
    rows('companion_links', { ownerId: uid })
  ])
  const entries = await byEvents('events', mine.map(item => item.eventId), '_id')
  const events = entries.filter(e => !e.deletedAt && e.memberIds.includes(uid)).map(asItem)
  const ids = events.map(e => e.id)
  const [members, stops, prep, moments, comments, likes, moods] = await Promise.all([
    ...['event_members','event_stops','preparations','moments','moment_comments','moment_likes'].map(t => byEvents(t, ids)),
    rows('daily_moods', { userId: uid })
  ])
  const companions = links.map(link => ({ id: link.peerId, name: link.nickname, removedAt: link.removedAt || 0 }))
  const names = new Map(companions.map(item => [item.id, item.name]))
  const nameOf = id => names.get(id) || label(id)
  const grouped = (list, field) => {
    const groups = new Map()
    for (const row of list) {
      const id = row[field]
      if (!groups.has(id)) groups.set(id, [])
      groups.get(id).push(row)
    }
    return id => groups.get(id) || []
  }
  const statusFor = grouped(members.filter(m => m.status === 'active' && m.statusText), 'eventId')
  const stopsFor = grouped(stops.sort((a,b) => a.order - b.order), 'eventId')
  const prepFor = grouped(prep.sort((a,b) => a.order - b.order), 'eventId')
  const commentsFor = grouped(comments.sort((a,b) => a.createdAt - b.createdAt), 'momentId')
  const likesFor = grouped(likes, 'momentId')
  const momentsFor = grouped(moments.filter(m => !m.deletedAt).sort((a,b) => b.createdAt - a.createdAt), 'eventId')
  for (const event of events) {
    event.stops = stopsFor(event.id).map(asItem)
    event.location = event.stops[0] || null
    event.prepItems = prepFor(event.id).map(asItem)
    event.memberStatuses = statusFor(event.id).map(m => ({ userId: m.userId, status: m.statusText }))
    event.moments = momentsFor(event.id).map(row => ({
      ...asItem(row), authorName: nameOf(row.authorId),
      likedBy: likesFor(row._id).map(like => like.userId),
      comments: commentsFor(row._id).map(c => ({ ...asItem(c), authorName: nameOf(c.authorId) }))
    }))
    for (const id of event.memberIds) {
      if (id !== uid && !names.has(id)) {
        const name = label(id)
        companions.push({ id, name })
        names.set(id, name)
      }
    }
  }
  return { user: publicProfile(uid, profiles.data[0], label), companions, events: events.sort((a,b) => b.createdAt - a.createdAt),
    moods: moods.filter(m => ids.includes(m.eventId)) }
}

async function memberEvent(tx, eventId, uid) {
  const event = await read(tx, 'events', eventId)
  check(event && !event.deletedAt && event.memberIds.includes(uid))
  return event
}
async function saveEvent(tx, uid, input, now) {
  const id = validId(input.id)
  const current = await read(tx, 'events', id)
  check(!current || (current.creatorId === uid && !current.deletedAt))
  const { startAt, endAt, stops = [] } = input
  check(Number.isSafeInteger(startAt) && Number.isSafeInteger(endAt) && startAt <= endAt && Math.abs(startAt) < 8640000000000000 && Math.abs(endAt) < 8640000000000000)
  check(Array.isArray(stops) && stops.length <= 30, '最多保存 30 个地点')
  const stopIds = []
  for (const [order, stop] of stops.entries()) {
    const stopId = current && current.stopIds.includes(stop.id) ? stop.id : randomId()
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
    await put(tx, 'event_members', key(id, uid), { eventId: id, userId: uid, role: 'owner', status: 'active', joinedAt: now })
  }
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
  if (invite.version !== event.inviteVersion) {
    const member = await read(tx, 'event_members', key(eventId, uid))
    check(false, member?.status === 'removed' ? '你已被移除，请联系创建者重新邀请' : '邀请已失效，请向创建者索取新邀请')
  }
  check(invite.expiresAt > now, '邀请已过期，请向创建者索取新邀请')
  check(event.memberIds.length < 8, '人数已满，最多 8 人')
  check(invite.usesRemaining > 0, '邀请已失效，请向创建者索取新邀请')
  await change(tx, 'events', eventId, { memberIds: event.memberIds.concat(uid), updatedAt: now })
  await put(tx, 'event_members', key(eventId, uid), { eventId, userId: uid, role: 'member', status: 'active', joinedAt: now })
  await change(tx, 'invites', invite._id, { usesRemaining: invite.usesRemaining - 1 })
  return { eventId }
}
async function mutate(tx, uid, request, legacyPhotos) {
  const { action, args } = request
  const [eventId, id, third, fourth, fifth] = args
  const now = Date.now()
  if (action === 'upsertEvent') return saveEvent(tx, uid, eventId, now)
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
  const event = await memberEvent(tx, eventId, uid)
  const owner = event.creatorId === uid
  if (action === 'invite') {
    check(owner && event.memberIds.length < 8)
    const code = randomId()
    await put(tx, 'invites', hash(code), { eventId, tokenHash: hash(code), creatorId: uid,
      expiresAt: now + 86400000, usesRemaining: 8 - event.memberIds.length, version: event.inviteVersion, createdAt: now })
    return { code, version: event.inviteVersion, expiresAt: now + 86400000 }
  }
  if (action === 'removeEventMember') {
    check(owner && id !== uid && event.memberIds.includes(id))
    await change(tx, 'events', eventId, { memberIds: event.memberIds.filter(user => user !== id), inviteVersion: event.inviteVersion + 1 })
    await change(tx, 'event_members', key(eventId, id), { status: 'removed' })
  } else if (action === 'deleteEvent') {
    check(owner)
    await change(tx, 'events', eventId, { deletedAt: now })
    for (const user of event.memberIds) await change(tx, 'event_members', key(eventId, user), { status: 'removed' })
  } else if (action === 'setMemberStatus') {
    await change(tx, 'event_members', key(eventId, uid), { statusText: text(third, 60, true), updatedAt: now })
  } else if (action === 'increaseAnticipation') {
    await change(tx, 'events', eventId, { anticipationCount: Math.min(100, event.anticipationCount + 1) })
  } else if (action === 'saveDailyMood' || action === 'removeDailyMood') {
    check(typeof id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(id))
    const moodId = key(uid, eventId, id)
    if (action === 'removeDailyMood') await tx.collection('daily_moods').doc(moodId).remove()
    else {
      check(['开心','期待','着急','忙碌'].includes(third))
      await put(tx, 'daily_moods', moodId, { eventId, userId: uid, date: id, mood: third, updatedAt: now })
    }
  } else if (['savePreparation','deletePreparation','togglePreparation'].includes(action)) {
    if (id) {
      const prep = await read(tx, 'preparations', id)
      check(prep && prep.eventId === eventId)
      if (action === 'deletePreparation') await tx.collection('preparations').doc(id).remove()
      else await change(tx, 'preparations', id, action === 'savePreparation' ? { title: text(third, 60) } : { completed: !prep.completed })
    } else {
      check(action === 'savePreparation')
      await put(tx, 'preparations', randomId(), { eventId, title: text(third, 60), order: now, completed: false })
    }
  } else if (action === 'upload') {
    check(typeof id === 'string' && id.length < 850000 && /^(\/9j\/|iVBORw0KGgo)[A-Za-z0-9+/=]+$/.test(id), '请选择较小的 JPG 或 PNG 照片')
    const file = randomId()
    await put(tx, 'moment_media', file, { eventId, ownerId: uid, createdAt: now, securityVersion: 1, content: id })
    return { file }
  } else if (action === 'photo') {
    const photo = await read(tx, 'moment_media', id)
    check(photo && photo.eventId === eventId && photo.momentId)
    const moment = await read(tx, 'moments', photo.momentId)
    check(moment && !moment.deletedAt && moment.images.includes(id))
    return { content: photo.content }
  } else {
    const creating = action === 'addMoment'
    const momentId = creating ? randomId() : validId(id)
    const moment = creating ? null : await read(tx, 'moments', momentId)
    check(creating || (moment && !moment.deletedAt && moment.eventId === eventId))
    if (creating || action === 'updateMoment') {
      check(creating || moment.authorId === uid)
      const input = creating ? id : third
      const { images = [], stopId = '' } = input
      check(Array.isArray(images) && images.length <= 9 && new Set(images).size === images.length)
      const content = text(input.text, 500, true)
      check(content || images.length)
      check(!stopId || event.stopIds.includes(stopId) || moment?.stopId === stopId)
      for (const [sortOrder, file] of images.entries()) {
        const media = await read(tx, 'moment_media', file)
        check(media && media.ownerId === uid && media.eventId === eventId && (!media.momentId || media.momentId === momentId))
        check(media.securityVersion === 1 || legacyPhotos.get(file) === hash(media.content), '照片需要重新审核')
        await change(tx, 'moment_media', file, { momentId, sortOrder, securityVersion: 1 })
      }
      const fields = { eventId, authorId: uid, text: content, images, stopId,
        locationName: text(input.locationName || '', 200, true), mood: text(input.mood || '', 32, true), updatedAt: now }
      if (creating) {
        const phaseAtCreation = now < event.startAt ? 'before' : now < event.endAt ? 'during' : 'after'
        await put(tx, 'moments', momentId, { ...fields, createdAt: now, phaseAtCreation })
      } else await change(tx, 'moments', momentId, fields)
    } else if (action === 'deleteMoment') {
      check(moment.authorId === uid)
      await change(tx, 'moments', momentId, { deletedAt: now })
    } else if (action === 'toggleMomentLike') {
      const likeId = key(momentId, uid)
      if (await read(tx, 'moment_likes', likeId)) await tx.collection('moment_likes').doc(likeId).remove()
      else await put(tx, 'moment_likes', likeId, { eventId, momentId, userId: uid, createdAt: now })
    } else if (action === 'addMomentComment') {
      await put(tx, 'moment_comments', randomId(), { eventId, momentId, authorId: uid, text: text(fourth, 500), createdAt: now })
    } else {
      check(action === 'updateMomentComment' || action === 'deleteMomentComment')
      const comment = await read(tx, 'moment_comments', third)
      check(comment && comment.momentId === momentId && comment.authorId === uid)
      if (action === 'deleteMomentComment') await tx.collection('moment_comments').doc(third).remove()
      else await change(tx, 'moment_comments', third, { text: text(fifth, 500), updatedAt: now })
    }
  }
  return {}
}

async function securityCheck(method, payload) {
  let result
  try {
    result = await cloud.openapi.security[method](payload)
  } catch (error) {
    const code = error.errCode ?? error.errcode
    console.warn('content security', method, code)
    check(false, Number(code) === 87014 ? '内容未通过微信安全审核' : '微信内容审核暂不可用，请稍后重试')
  }
  check(result?.errCode === 0 || result?.errcode === 0, '微信内容审核未通过')
  if (method === 'msgSecCheck') check(result.result?.suggest === 'pass', '文字未通过微信安全审核')
}

async function checkImage(content) {
  check(typeof content === 'string' && content.length < 850000 && /^(\/9j\/|iVBORw0KGgo)[A-Za-z0-9+/=]+$/.test(content), '请选择较小的 JPG 或 PNG 照片')
  await securityCheck('imgSecCheck', { media: {
    contentType: content.startsWith('/9j/') ? 'image/jpeg' : 'image/png',
    value: Buffer.from(content, 'base64')
  } })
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
        check(media && media.eventId === args[0] && media.ownerId === uid)
        if (media.securityVersion !== 1) {
          await checkImage(media.content)
          legacyPhotos.set(id, hash(media.content))
        }
      }
      break
    }
    case 'saveCompanion': fields = [args[1]]; scene = 1; break
    case 'setMemberStatus':
    case 'saveDailyMood':
    case 'savePreparation': fields = [args[2]]; break
    case 'addMomentComment': fields = [args[3]]; scene = 2; break
    case 'updateMomentComment': fields = [args[4]]; scene = 2; break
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

exports.main = async request => {
  const { APPID, OPENID } = cloud.getWXContext()
  try {
    check(APPID === 'wx3010a5fbe5e2a213' && OPENID, '请重新登录微信')
    const uid = hash(APPID + ':' + OPENID)
    check(Array.isArray(request.args))
    if (request.action === 'saveProfile' || request.action === 'avatar') {
      const result = await profileAction({ db, uid, openid: OPENID, action: request.action, args: request.args,
        check, label, securityCheck, checkImage, randomId })
      return { ok: true, ...result }
    }
    const legacyPhotos = await moderate(request, uid, OPENID)
    const result = request.action === 'snapshot' ? {} : await db.runTransaction(tx => mutate(tx, uid, request, legacyPhotos))
    if (['invite', 'upload', 'photo'].includes(request.action)) return { ok: true, ...result }
    try {
      return { ok: true, ...result, state: await snapshot(uid) }
    } catch (error) {
      if (request.action === 'snapshot') throw error
      console.error('refresh', error.message)
      return { ok: true, ...result, refreshRequired: true }
    }
  } catch (error) {
    if (!error.publicMessage) console.error(request.action, error.message)
    return { ok: false, error: error.publicMessage || '云端暂时不可用，请重试' }
  }
}
