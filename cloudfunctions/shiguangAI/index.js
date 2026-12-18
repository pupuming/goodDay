const crypto = require('crypto')
const minimax = require('./minimax')
const prompts = require('./prompts')

const APP_ID = 'wx3010a5fbe5e2a213'
const DAILY_TEXT_LIMIT = 30
const DAILY_VOICE_LIMIT = 6
const DAILY_IMAGE_LIMIT = 8

const hash = value => crypto.createHash('sha256').update(String(value)).digest('hex')
const cacheId = (...parts) => hash(JSON.stringify(parts)).slice(0, 32)
const fallbackLabel = id => '搭子' + String(id || '').slice(0, 4)

function check(ok, message = '操作无效或已无权限') {
  if (!ok) throw Object.assign(new Error(message), { publicMessage: message })
}

function validId(id) {
  check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id), '参数标识无效')
  return id
}

function localDateKey(now, timezoneOffset = -480) {
  const offset = Number.isInteger(timezoneOffset) && timezoneOffset >= -840 && timezoneOffset <= 840 ? timezoneOffset : -480
  const d = new Date(now - offset * 60 * 1000)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

function timeSlotLabel(now, timezoneOffset = -480) {
  const offset = Number.isInteger(timezoneOffset) && timezoneOffset >= -840 && timezoneOffset <= 840 ? timezoneOffset : -480
  const hour = new Date(now - offset * 60 * 1000).getUTCHours()
  if (hour >= 5 && hour < 10) return '清晨'
  if (hour >= 10 && hour < 14) return '午间'
  if (hour >= 14 && hour < 18) return '午后'
  if (hour >= 18 && hour < 22) return '傍晚'
  return '深夜'
}

function isMissingDocError(error) {
  return /document.*(not exist|not found)|文档不存在/i.test(error?.message || '')
}

function isMissingCollectionError(error) {
  return /collection.*(not exist|not found)|DATABASE_COLLECTION_NOT_EXIST|-502005|集合不存在/i.test(error?.message || '')
}

function phaseForEvent(event, now) {
  if (!event) return 'before'
  if (Number.isFinite(event.startAt) && now < event.startAt) return 'before'
  if (Number.isFinite(event.endAt) && now > event.endAt) return 'after'
  return 'during'
}

function daysUntilEvent(event, now) {
  if (!event || !Number.isFinite(event.startAt)) return null
  if (now >= event.startAt) return 0
  return Math.max(1, Math.ceil((event.startAt - now) / 86400000))
}

function placeSummary(event) {
  if (!event) return ''
  const stops = Array.isArray(event.stops) ? event.stops.map(s => s?.name).filter(Boolean) : []
  if (stops.length) return stops.slice(0, 4).join(' → ')
  if (event.place?.name) return event.place.name
  if (event.region?.name) return event.region.name
  return ''
}

function formatDateRange(event) {
  if (!event) return ''
  if (event.startDate && event.endDate) {
    return event.startDate === event.endDate ? event.startDate : `${event.startDate} 至 ${event.endDate}`
  }
  return event.startDate || ''
}

function createHandler(deps = {}) {
  let cloudInstance = deps.cloud || null
  let dbInstance = deps.db || null
  const ai = deps.minimax || minimax
  const nowFn = deps.now || (() => Date.now())
  const ensuredCollections = new Set()

  function getCloud() {
    if (!cloudInstance) {
      cloudInstance = require('wx-server-sdk')
      cloudInstance.init({ env: cloudInstance.DYNAMIC_CURRENT_ENV })
    }
    return cloudInstance
  }

  function getDb() {
    if (!dbInstance) dbInstance = getCloud().database()
    return dbInstance
  }

  async function ensureCollection(name) {
    if (ensuredCollections.has(name)) return
    const db = getDb()
    if (typeof db.createCollection === 'function') {
      try {
        await db.createCollection(name)
      } catch (_) {}
    }
    ensuredCollections.add(name)
  }

  async function safeRead(collection, id) {
    try {
      const res = await getDb().collection(collection).doc(id).get()
      return res?.data || null
    } catch (error) {
      if (isMissingDocError(error) || isMissingCollectionError(error)) return null
      throw error
    }
  }

  async function safePut(collection, id, data) {
    try {
      await getDb().collection(collection).doc(id).set({ data })
      return true
    } catch (error) {
      if (isMissingCollectionError(error)) {
        await ensureCollection(collection)
        try {
          await getDb().collection(collection).doc(id).set({ data })
          return true
        } catch (_) {
          return false
        }
      }
      return false
    }
  }

  async function safeQuery(collection, filter, limit = 50) {
    try {
      const { data } = await getDb().collection(collection).where(filter).limit(limit).get()
      return Array.isArray(data) ? data : []
    } catch (error) {
      if (isMissingCollectionError(error)) return []
      throw error
    }
  }

  async function requireMemberEvent(eventId, uid) {
    const id = validId(eventId)
    const event = await safeRead('events', id)
    check(event && Array.isArray(event.memberIds) && event.memberIds.includes(uid), '你不在该相聚成员中，无法使用此功能')
    return { ...event, id: event._id || id }
  }

  async function loadMemberProfiles(event, uid) {
    const ids = Array.isArray(event?.memberIds) ? event.memberIds : []
    const links = uid ? await safeQuery('companion_links', { ownerId: uid }, 50) : []
    const remarkMap = new Map()
    for (const link of links) {
      if (link?.peerId && link?.nickname) {
        const clean = String(link.nickname).trim()
        if (clean && clean !== fallbackLabel(link.peerId)) {
          remarkMap.set(link.peerId, clean)
        }
      }
    }
    const profiles = await Promise.all(ids.map(async id => {
      const user = await safeRead('users', id)
      const nickname = String(user?.displayName || user?.name || '').trim()
      const remark = id === uid ? '' : (remarkMap.get(id) || '')
      return {
        id,
        isSelf: id === uid,
        name: remark || nickname || fallbackLabel(id),
        dailyMood: user?.dailyMood || '',
        dailyMoodDate: user?.dailyMoodDate || '',
        dailyMoodShared: user?.dailyMoodShared !== false,
        status: event?.memberStatuses?.[id]?.text || ''
      }
    }))
    return profiles
  }

  async function checkAndBumpQuota(uid, day, kind = 'text') {
    const limit = kind === 'voice' ? DAILY_VOICE_LIMIT : kind === 'image' ? DAILY_IMAGE_LIMIT : DAILY_TEXT_LIMIT
    const docId = cacheId('usage', uid, day, kind)
    const record = await safeRead('ai_usage', docId)
    const count = Number(record?.count) || 0
    check(count < limit, kind === 'voice'
      ? `今天的有声明信片合成次数已达上限（${limit} 次），明天再来试试吧`
      : kind === 'image'
        ? `今天的专属插画绘制次数已达上限（${limit} 次），明天再来画吧`
        : `今天的 AI 灵感额度已用完（${limit} 次），明天再来吧`)
    await safePut('ai_usage', docId, {
      userId: uid,
      day,
      kind,
      count: count + 1,
      updatedAt: nowFn()
    })
  }

  async function nextUserNoteNo(uid, day) {
    const counterId = cacheId('note_counter', uid)
    const counter = await safeRead('ai_usage', counterId)
    if (counter?.lastDay === day && Number.isFinite(counter.count)) {
      return counter.count
    }
    const next = (Number(counter?.count) || 0) + 1
    await safePut('ai_usage', counterId, { userId: uid, kind: 'note_counter', count: next, lastDay: day, updatedAt: nowFn() })
    return next
  }

  async function handleMoodNote(uid, params, now, day, tzOffset) {
    const mood = String(params.mood || '').trim().slice(0, 12)
    check(mood, '请先选择今日心情')
    const event = params.eventId ? await requireMemberEvent(params.eventId, uid) : null
    const profiles = event ? await loadMemberProfiles(event, uid) : []
    const partners = profiles.filter(p => !p.isSelf)
    const partnerMoodsToday = partners.filter(p => p.dailyMood && p.dailyMoodDate === day && p.dailyMoodShared)
    const chemistryAvailable = Boolean(event && partnerMoodsToday.length > 0 && params.shared !== false)

    const timeSlot = timeSlotLabel(now, tzOffset)
    const keyId = cacheId('moodNote', uid, day, mood, event?.id || 'none')
    const cached = await safeRead('ai_cache', keyId)
    if (cached?.payload?.text) {
      return {
        ...cached.payload,
        cached: true,
        chemistryAvailable,
        partnerCount: partners.length,
        primaryPartner: partners[0] ? { id: partners[0].id, name: partners[0].name } : null
      }
    }

    await checkAndBumpQuota(uid, day, 'text')
    const phase = phaseForEvent(event, now)
    const daysLeft = daysUntilEvent(event, now)
    const placeName = placeSummary(event)
    const prompt = prompts.moodNotePrompt({
      mood,
      timeSlot,
      eventTitle: event?.title || '',
      placeName,
      daysLeft,
      phase,
      partnerNames: partners.map(p => p.name)
    })
    const res = await ai.callText({ ...prompt, maxTokens: 220, temperature: 0.85 })
    const parsed = ai.extractJson(res.text)
    const noteText = (parsed?.text || res.text || '').replace(/^[“"「『]+|[”"」』]+$/g, '').trim().slice(0, 60)
    const keyword = (parsed?.keyword || mood).trim().slice(0, 8)
    const noteNo = await nextUserNoteNo(uid, day)

    const payload = {
      noteNo,
      noteCode: `NO.${String(noteNo).padStart(3, '0')}`,
      day,
      timeSlot,
      mood,
      text: noteText,
      keyword,
      eventId: event?.id || '',
      eventTitle: event?.title || '',
      daysLeft,
      createdAt: now
    }
    await safePut('ai_cache', keyId, { type: 'moodNote', userId: uid, day, payload, createdAt: now })
    return {
      ...payload,
      cached: false,
      chemistryAvailable,
      partnerCount: partners.length,
      primaryPartner: partners[0] ? { id: partners[0].id, name: partners[0].name } : null
    }
  }

  async function handleSendMoodNote(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const noteText = String(params.text || '').trim().slice(0, 80)
    const mood = String(params.mood || '').trim().slice(0, 12)
    check(noteText, '签文内容为空')
    const profiles = await loadMemberProfiles(event, uid)
    const self = profiles.find(p => p.isSelf)
    const targetId = params.toUserId ? validId(params.toUserId) : (profiles.find(p => !p.isSelf)?.id || '')
    check(targetId && event.memberIds.includes(targetId) && targetId !== uid, '请选择同行搭子')

    const docId = cacheId('inboxNote', event.id, targetId, day)
    const record = {
      type: 'inboxNote',
      eventId: event.id,
      fromUserId: uid,
      fromName: self?.name || fallbackLabel(uid),
      toUserId: targetId,
      day,
      mood,
      noteCode: String(params.noteCode || '').slice(0, 16),
      text: noteText,
      createdAt: now
    }
    await safePut('ai_cache', docId, record)
    const target = profiles.find(p => p.id === targetId)
    return { delivered: true, toName: target?.name || '搭子' }
  }

  async function handleCheckInboxNote(uid, params, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const profiles = await loadMemberProfiles(event, uid)
    const docId = cacheId('inboxNote', event.id, uid, day)
    const inbox = await safeRead('ai_cache', docId)
    const self = profiles.find(p => p.isSelf)
    const sharedToday = profiles.filter(p => p.dailyMood && p.dailyMoodDate === day && (p.isSelf ? p.dailyMoodShared : p.dailyMoodShared))
    const chemistryAvailable = Boolean(self?.dailyMood && self.dailyMoodDate === day && self.dailyMoodShared && sharedToday.length >= 2)
    const senderProfile = inbox?.fromUserId ? profiles.find(p => p.id === inbox.fromUserId) : null
    return {
      inboxNote: inbox?.text ? {
        fromUserId: inbox.fromUserId || '',
        fromName: senderProfile?.name || inbox.fromName || '搭子',
        mood: inbox.mood || '',
        noteCode: inbox.noteCode || '',
        text: inbox.text,
        day: inbox.day
      } : null,
      chemistryAvailable
    }
  }

  async function handleChemistryNote(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const profiles = await loadMemberProfiles(event, uid)
    const moodsToday = profiles
      .filter(p => p.dailyMood && p.dailyMoodDate === day && p.dailyMoodShared)
      .map(p => ({ id: p.id, name: p.name, mood: p.dailyMood }))
    if (params.selfMood && !moodsToday.some(m => m.id === uid)) {
      const self = profiles.find(p => p.isSelf)
      moodsToday.unshift({ id: uid, name: self?.name || fallbackLabel(uid), mood: String(params.selfMood).trim().slice(0, 12) })
    }
    check(moodsToday.length >= 2, '等搭子今天也记录心情后，即可解锁双人化学反应签')

    const signature = moodsToday.map(m => `${m.id}:${m.mood}`).sort().join('|')
    const keyId = cacheId('chemistry', event.id, day, signature)
    const cached = await safeRead('ai_cache', keyId)
    if (cached?.payload?.text) {
      return { ...cached.payload, cached: true }
    }

    await checkAndBumpQuota(uid, day, 'text')
    const prompt = prompts.chemistryNotePrompt({
      moodsList: moodsToday,
      eventTitle: event.title,
      placeName: placeSummary(event),
      daysLeft: daysUntilEvent(event, now),
      phase: phaseForEvent(event, now)
    })
    const res = await ai.callText({ ...prompt, maxTokens: 240, temperature: 0.85 })
    const parsed = ai.extractJson(res.text)
    const payload = {
      day,
      eventId: event.id,
      title: (parsed?.title || '今日默契化学反应').trim().slice(0, 14),
      text: (parsed?.text || res.text || '').replace(/^[“"「『]+|[”"」』]+$/g, '').trim().slice(0, 72),
      moods: moodsToday.map(m => ({ name: m.name, mood: m.mood })),
      createdAt: now
    }
    await safePut('ai_cache', keyId, { type: 'chemistry', eventId: event.id, day, payload, createdAt: now })
    return { ...payload, cached: false }
  }

  async function handlePatEchoes(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const placeName = placeSummary(event)
    const phase = phaseForEvent(event, now)
    const keyId = cacheId('patEchoes', event.id, event.title || '', placeName, phase)
    const cached = await safeRead('ai_cache', keyId)
    if (Array.isArray(cached?.payload?.echoes) && cached.payload.echoes.length >= 4) {
      return { echoes: cached.payload.echoes, cached: true }
    }

    await checkAndBumpQuota(uid, day, 'text')
    const profiles = await loadMemberProfiles(event, uid)
    const prompt = prompts.patEchoesPrompt({
      eventTitle: event.title,
      placeName,
      phase,
      partnerNames: profiles.map(p => p.name)
    })
    const res = await ai.callText({ ...prompt, maxTokens: 380, temperature: 0.9 })
    const parsed = ai.extractJson(res.text)
    const echoes = (Array.isArray(parsed) ? parsed : [])
      .map(s => String(s || '').trim())
      .filter(s => s.length >= 4 && s.length <= 36)
      .map(s => (s.includes('{name}') ? s : `轻轻拍了拍 {name} · ${s}`))
      .slice(0, 8)
    check(echoes.length > 0, '回声生成失败，请稍后重试')

    await safePut('ai_cache', keyId, { type: 'patEchoes', eventId: event.id, payload: { echoes }, createdAt: now })
    return { echoes, cached: false }
  }

  async function hydrateBottleUrls(cards) {
    const list = Array.isArray(cards) ? cards : []
    const fileList = [...new Set(list.map(c => c?.imageFileID).filter(Boolean))]
    if (!fileList.length) return list
    const urlMap = new Map()
    try {
      const res = await getCloud().getTempFileURL({ fileList })
      ;(res?.fileList || []).forEach(item => {
        if (item?.fileID && item?.tempFileURL) urlMap.set(item.fileID, item.tempFileURL)
      })
    } catch (_) {}
    return list.map(card => (
      card?.imageFileID && urlMap.has(card.imageFileID)
        ? { ...card, imageUrl: urlMap.get(card.imageFileID) }
        : card
    ))
  }

  async function handleBottleCard(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const albumId = cacheId('bottleAlbum', event.id)
    const albumDoc = await safeRead('ai_cache', albumId)
    const cards = Array.isArray(albumDoc?.cards) ? albumDoc.cards : []

    if (!params.forceNew && cards.length > 0) {
      const latest = cards[0]
      if (latest.day === day) {
        const hydrated = await hydrateBottleUrls(cards)
        return { card: hydrated[0], album: hydrated, cached: true }
      }
    }

    await checkAndBumpQuota(uid, day, 'text')
    const profiles = await loadMemberProfiles(event, uid)
    const bottleNo = cards.length + 1
    const moodsSummary = profiles.filter(p => p.dailyMood).map(p => `${p.name}:${p.dailyMood}`).join('、')
    const statusesSummary = profiles.filter(p => p.status).map(p => `${p.name}:${p.status}`).join('、')
    const prompt = prompts.bottleCardPrompt({
      eventTitle: event.title,
      placeName: placeSummary(event),
      bottleNo,
      memberNames: profiles.map(p => p.name),
      moodsSummary,
      statusesSummary
    })
    const res = await ai.callText({ ...prompt, maxTokens: 260, temperature: 0.85 })
    const parsed = ai.extractJson(res.text)
    const card = {
      id: cacheId('bottle', event.id, bottleNo, now),
      bottleNo,
      bottleCode: `BOTTLE NO.${String(bottleNo).padStart(2, '0')}`,
      day,
      eventId: event.id,
      eventTitle: event.title || '',
      title: (parsed?.title || '满瓶风月').trim().slice(0, 14),
      text: (parsed?.text || res.text || '').replace(/^[“"「『]+|[”"」』]+$/g, '').trim().slice(0, 72),
      tag: (parsed?.tag || '满瓶心意').trim().slice(0, 8),
      createdAt: now
    }
    const nextAlbum = [card, ...cards].slice(0, 30)
    await safePut('ai_cache', albumId, { type: 'bottleAlbum', eventId: event.id, cards: nextAlbum, updatedAt: now })
    const hydrated = await hydrateBottleUrls(nextAlbum)
    return { card: hydrated[0], album: hydrated, cached: false }
  }

  async function handleBottleAlbum(uid, params) {
    const event = await requireMemberEvent(params.eventId, uid)
    const albumId = cacheId('bottleAlbum', event.id)
    const albumDoc = await safeRead('ai_cache', albumId)
    const hydrated = await hydrateBottleUrls(Array.isArray(albumDoc?.cards) ? albumDoc.cards : [])
    return { album: hydrated }
  }

  async function handleBottleArt(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const albumId = cacheId('bottleAlbum', event.id)
    const albumDoc = await safeRead('ai_cache', albumId)
    const cards = Array.isArray(albumDoc?.cards) ? albumDoc.cards : []
    const index = params.cardId ? cards.findIndex(c => c.id === params.cardId) : 0
    check(index >= 0 && cards[index], '请先生成一张瓶中纪念签')
    const target = cards[index]

    if (!params.forceRefresh && target.imageFileID) {
      const hydrated = await hydrateBottleUrls(cards)
      return { card: hydrated[index], album: hydrated, imageUrl: hydrated[index].imageUrl || '', cached: true }
    }

    await checkAndBumpQuota(uid, day, 'image')
    const artPrompt = prompts.bottleArtPrompt({
      eventTitle: event.title,
      placeName: placeSummary(event),
      text: target.text,
      title: target.title,
      day: target.day,
      bottleNo: target.bottleNo
    })
    const art = await ai.callImage({ prompt: artPrompt, aspectRatio: '4:3' })
    const cloudPath = `ai-bottle-art/${event.id}/${target.id}-${now}.jpg`
    let imageFileID = ''
    let imageUrl = ''
    try {
      const uploaded = await getCloud().uploadFile({ cloudPath, fileContent: art.buffer })
      imageFileID = uploaded?.fileID || ''
      if (imageFileID) {
        const res = await getCloud().getTempFileURL({ fileList: [imageFileID] })
        imageUrl = res?.fileList?.[0]?.tempFileURL || ''
      }
    } catch (_) {}

    const updatedCard = {
      ...target,
      ...(imageFileID ? { imageFileID } : {}),
      artModel: art.model,
      artUpdatedAt: now
    }
    const nextCards = cards.slice()
    nextCards[index] = updatedCard
    if (imageFileID) {
      await safePut('ai_cache', albumId, { type: 'bottleAlbum', eventId: event.id, cards: nextCards, updatedAt: now })
    }
    const hydrated = await hydrateBottleUrls(nextCards)
    const finalCard = imageUrl ? { ...hydrated[index], imageUrl } : hydrated[index]
    return {
      card: finalCard,
      album: hydrated.map((c, i) => (i === index ? finalCard : c)),
      imageUrl: imageUrl || (imageFileID ? '' : `data:image/jpeg;base64,${art.buffer.toString('base64')}`),
      cached: false
    }
  }

  async function handlePrepSuggest(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const prepRows = await safeQuery('prep_items', { eventId: event.id }, 100)
    const existingItems = prepRows.filter(r => !r.deletedAt).map(r => r.title).filter(Boolean)
    const placeName = placeSummary(event)
    const dateRange = formatDateRange(event)
    const sig = hash(JSON.stringify([event.title || '', placeName, dateRange, event.memberIds.length, existingItems.slice().sort()])).slice(0, 16)
    const keyId = cacheId('prepSuggest', event.id, sig)
    if (!params.forceRefresh) {
      const cached = await safeRead('ai_cache', keyId)
      if (cached?.payload?.items) {
        return { ...cached.payload, cached: true }
      }
    }

    await checkAndBumpQuota(uid, day, 'text')
    const prompt = prompts.prepSuggestPrompt({
      eventTitle: event.title,
      placeName,
      dateRange,
      memberCount: event.memberIds.length,
      existingItems
    })
    const res = await ai.callText({ ...prompt, maxTokens: 520, temperature: 0.8 })
    const parsed = ai.extractJson(res.text)
    const existingSet = new Set(existingItems.map(t => t.trim()))
    const items = (Array.isArray(parsed?.items) ? parsed.items : [])
      .map(s => String(s || '').trim().slice(0, 32))
      .filter(s => s && !existingSet.has(s))
      .slice(0, 6)
    const challenges = (Array.isArray(parsed?.challenges) ? parsed.challenges : [])
      .map((c, idx) => ({
        id: cacheId('challenge', event.id, sig, idx),
        title: String(c?.title || '').trim().slice(0, 18),
        detail: String(c?.detail || '').trim().slice(0, 50)
      }))
      .filter(c => c.title && c.detail)
      .slice(0, 3)

    check(items.length > 0 || challenges.length > 0, '暂时没想出合适的建议，再试一次吧')
    const payload = { eventId: event.id, items, challenges, createdAt: now }
    await safePut('ai_cache', keyId, { type: 'prepSuggest', eventId: event.id, payload, createdAt: now })
    return { ...payload, cached: false }
  }

  async function handleEventRecap(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const tone = prompts.RECAP_TONES[params.tone] ? params.tone : 'editorial'
    const momentRows = await safeQuery('moments', { eventId: event.id }, 100)
    const activeMoments = momentRows.filter(m => !m.deletedAt).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    const profiles = await loadMemberProfiles(event, uid)
    const nameMap = new Map(profiles.map(p => [p.id, p.name]))
    const momentsText = activeMoments
      .slice(0, 20)
      .map(m => {
        const author = nameMap.get(m.authorId) || m.authorNameAtCreation || '成员'
        const meta = [m.mood, m.locationName].filter(Boolean).join('·')
        const body = String(m.text || '').trim().slice(0, 80)
        return body ? `- ${author}${meta ? `（${meta}）` : ''}：${body}` : (meta ? `- ${author}打卡了${meta}` : '')
      })
      .filter(Boolean)
      .join('\n')

    const contentSig = hash(JSON.stringify([event.title || '', placeSummary(event), momentsText, tone])).slice(0, 16)
    const keyId = cacheId('eventRecap', event.id, tone, contentSig)
    if (!params.forceRefresh) {
      const cached = await safeRead('ai_cache', keyId)
      if (cached?.payload?.text) {
        return { ...cached.payload, cached: true }
      }
    }

    await checkAndBumpQuota(uid, day, 'text')
    const prompt = prompts.eventRecapPrompt({
      eventTitle: event.title,
      placeName: placeSummary(event),
      dateRange: formatDateRange(event),
      memberNames: profiles.map(p => p.name),
      momentsText,
      tone
    })
    const res = await ai.callText({ ...prompt, maxTokens: 360, temperature: 0.85 })
    const parsed = ai.extractJson(res.text)
    const payload = {
      eventId: event.id,
      tone,
      toneLabel: prompts.RECAP_TONES[tone].label,
      title: (parsed?.title || event.title || 'gooddays 手记').trim().slice(0, 18),
      text: (parsed?.text || res.text || '').replace(/^[“"「『]+|[”"」』]+$/g, '').trim().slice(0, 200),
      createdAt: now
    }
    await safePut('ai_cache', keyId, { type: 'eventRecap', eventId: event.id, tone, payload, createdAt: now })
    return { ...payload, cached: false }
  }

  async function handleCaptionIdeas(uid, params, now, day) {
    const event = params.eventId ? await requireMemberEvent(params.eventId, uid) : null
    const seedText = String(params.seedText || '').trim().slice(0, 80)
    const mood = String(params.mood || '').trim().slice(0, 12)
    const placeName = String(params.placeName || '').trim().slice(0, 40) || placeSummary(event)

    await checkAndBumpQuota(uid, day, 'text')
    const prompt = prompts.captionIdeasPrompt({
      eventTitle: event?.title || '',
      placeName,
      mood,
      seedText,
      phase: phaseForEvent(event, now)
    })
    const res = await ai.callText({ ...prompt, maxTokens: 320, temperature: 0.9 })
    const parsed = ai.extractJson(res.text)
    const ideas = (Array.isArray(parsed) ? parsed : [])
      .map(item => ({
        style: String(item?.style || '灵感').trim().slice(0, 10),
        text: String(item?.text || '').replace(/^[“"「『]+|[”"」』]+$/g, '').trim().slice(0, 60)
      }))
      .filter(item => item.text)
      .slice(0, 3)
    check(ideas.length > 0, '暂时没找到合适文案，再试一次吧')
    return { ideas }
  }

  async function handleRecapVoice(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const text = String(params.text || '').trim().slice(0, 260)
    check(text.length >= 4, '先生成或写下至少 4 个字的回忆文字吧')
    const voiceKey = minimax.VOICE_PRESETS[params.voiceKey] ? params.voiceKey : 'warm_female'
    const textSig = hash(`${voiceKey}:${text}`).slice(0, 20)
    const keyId = cacheId('recapVoice', event.id, textSig)

    const cached = await safeRead('ai_cache', keyId)
    if (cached?.payload?.fileID) {
      let tempUrl = ''
      try {
        const res = await getCloud().getTempFileURL({ fileList: [cached.payload.fileID] })
        tempUrl = res?.fileList?.[0]?.tempFileURL || ''
      } catch (_) {}
      return {
        ...cached.payload,
        tempUrl,
        cached: true
      }
    }

    await checkAndBumpQuota(uid, day, 'voice')
    const speech = await ai.callSpeech({ text, voiceKey })
    const cloudPath = `ai-voice/${event.id}/${textSig}.mp3`
    let fileID = ''
    let tempUrl = ''
    try {
      const uploaded = await getCloud().uploadFile({ cloudPath, fileContent: speech.buffer })
      fileID = uploaded?.fileID || ''
      if (fileID) {
        const res = await getCloud().getTempFileURL({ fileList: [fileID] })
        tempUrl = res?.fileList?.[0]?.tempFileURL || ''
      }
    } catch (_) {}

    const payload = {
      eventId: event.id,
      voiceKey: speech.voiceKey,
      voiceLabel: speech.voiceLabel,
      durationMs: speech.audioLengthMs,
      audioSize: speech.audioSize,
      fileID,
      createdAt: now
    }
    if (fileID) {
      await safePut('ai_cache', keyId, { type: 'recapVoice', eventId: event.id, payload, createdAt: now })
    }
    return {
      ...payload,
      tempUrl,
      ...(fileID ? {} : { audioBase64: speech.buffer.toString('base64') }),
      cached: false
    }
  }

  return async function main(request = {}) {
    const { APPID, OPENID } = getCloud().getWXContext()
    try {
      check(APPID === APP_ID && OPENID, '请重新登录微信')
      const uid = hash(`${APPID}:${OPENID}`)
      const now = nowFn()
      const tzOffset = Number.isInteger(request.timezoneOffset) ? request.timezoneOffset : -480
      const day = localDateKey(now, tzOffset)
      const action = String(request.action || '')
      const params = request.params && typeof request.params === 'object' ? request.params : {}

      let data
      switch (action) {
        case 'moodNote': data = await handleMoodNote(uid, params, now, day, tzOffset); break
        case 'sendMoodNote': data = await handleSendMoodNote(uid, params, now, day); break
        case 'checkInboxNote': data = await handleCheckInboxNote(uid, params, day); break
        case 'chemistryNote': data = await handleChemistryNote(uid, params, now, day); break
        case 'patEchoes': data = await handlePatEchoes(uid, params, now, day); break
        case 'bottleCard': data = await handleBottleCard(uid, params, now, day); break
        case 'bottleAlbum': data = await handleBottleAlbum(uid, params); break
        case 'bottleArt': data = await handleBottleArt(uid, params, now, day); break
        case 'prepSuggest': data = await handlePrepSuggest(uid, params, now, day); break
        case 'eventRecap': data = await handleEventRecap(uid, params, now, day); break
        case 'captionIdeas': data = await handleCaptionIdeas(uid, params, now, day); break
        case 'recapVoice': data = await handleRecapVoice(uid, params, now, day); break
        default: check(false, '未知的 AI 操作')
      }
      return { ok: true, data }
    } catch (error) {
      if (!error.publicMessage) console.error('shiguangAI', request.action, error.message)
      return {
        ok: false,
        code: error.code || 'AI_ERROR',
        error: error.publicMessage || 'AI 灵感暂时不可用，请稍后重试'
      }
    }
  }
}

exports.createHandler = createHandler
exports.main = createHandler()
