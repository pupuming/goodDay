const crypto = require('crypto')
const minimax = require('./minimax')
const prompts = require('./prompts')

const APP_ID = 'wx3010a5fbe5e2a213'
const DAILY_TEXT_LIMIT = 60
const DAILY_VOICE_LIMIT = 30
const DAILY_IMAGE_LIMIT = 10
const VALID_EGGS = new Set(['fireworks', 'pupu', 'meteor', 'hug'])
const VALID_SKINS = new Set(['default', 'christmas', 'disney', 'birthday'])
const HEART_MEMBER_COLORS = ['#D83B68', '#833AB4', '#F77737', '#FCAF45', '#5B6CFF', '#3A8DDE', '#A05A7A', '#6F6F9B']
const HEART_TASKS = [
  { id: 'mood', title: '记录今日心情', desc: '点顶部「今日心情」选此刻状态', reward: 1, actionLabel: '去记录' },
  { id: 'pat', title: '拍一拍搭子', desc: '轻点搭子头像或拨动弹性连线', reward: 1, actionLabel: '去拍一拍' },
  { id: 'postcard', title: '寄出一张明信片', desc: '写一张纯文字明信片寄给搭子', reward: 1, actionLabel: '去寄出' },
  { id: 'status', title: '更新此刻状态', desc: '点击自己头像上方状态胶囊', reward: 1, actionLabel: '去更新' },
  { id: 'social', title: '留下互动足迹', desc: '发动态、点赞评论或完成盲盒打卡', reward: 1, actionLabel: '去互动' }
]
const VALID_HEART_TASKS = new Set(HEART_TASKS.map(t => t.id))
const SKIN_UNLOCK_CATALOG = [
  { id: 'default', cost: 0 },
  { id: 'birthday', cost: 12 },
  { id: 'christmas', cost: 24 },
  { id: 'disney', cost: 36 }
]
const SKIN_UNLOCK_MAP = Object.fromEntries(SKIN_UNLOCK_CATALOG.map(s => [s.id, s]))
const SKIN_TRIAL_MS = 24 * 60 * 60 * 1000

function previousDayKey(day) {
  const match = String(day || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return ''
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) - 86400000
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

function stableColorIndex(value) {
  let h = 0
  for (const ch of String(value)) h = (h * 31 + ch.codePointAt(0)) >>> 0
  return h % HEART_MEMBER_COLORS.length
}

function resolveEventMemberColors(event) {
  const existing = event?.memberColors && typeof event.memberColors === 'object' ? event.memberColors : {}
  const memberIds = Array.isArray(event?.memberIds) ? event.memberIds : []
  const colors = {}
  const used = new Set()
  for (const uid of memberIds) {
    const cur = existing[uid]
    if (cur && HEART_MEMBER_COLORS.includes(cur) && !used.has(cur)) {
      colors[uid] = cur
      used.add(cur)
      continue
    }
    const start = stableColorIndex(`${event?.id || ''}:${uid}`)
    let chosen = HEART_MEMBER_COLORS[start]
    for (let offset = 0; offset < HEART_MEMBER_COLORS.length; offset += 1) {
      const candidate = HEART_MEMBER_COLORS[(start + offset) % HEART_MEMBER_COLORS.length]
      if (!used.has(candidate)) {
        chosen = candidate
        break
      }
    }
    colors[uid] = chosen
    used.add(chosen)
  }
  return colors
}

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
    const clean = {}
    for (const [k, v] of Object.entries(data || {})) {
      if (k === '_id' || k === '_openid' || v === undefined) continue
      clean[k] = v
    }
    try {
      await getDb().collection(collection).doc(id).set({ data: clean })
      return true
    } catch (error) {
      if (isMissingCollectionError(error)) {
        await ensureCollection(collection)
        try {
          await getDb().collection(collection).doc(id).set({ data: clean })
          return true
        } catch (retryErr) {
          console.warn(`shiguangAI safePut retry failed (${collection}/${id}):`, retryErr?.message || retryErr)
          return false
        }
      }
      console.warn(`shiguangAI safePut failed (${collection}/${id}):`, error?.message || error)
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

  function detectAssistantFallback(userText, profiles, uid) {
    const t = String(userText || '').trim()
    const others = (profiles || []).filter(p => p.id !== uid)
    const matchedTargets = others.filter(p => p.name && t.includes(p.name)).map(p => p.id)

    let eggType = ''
    if (/噗噗|放屁|放个屁|臭屁|pupu/i.test(t)) eggType = 'pupu'

    let skin = ''
    if (/换|切|用|开|变|皮肤|主题|装扮/.test(t)) {
      if (/圣诞|下雪|雪花|noel/i.test(t)) skin = 'christmas'
      else if (/迪士尼|城堡|星光|泡泡|disney/i.test(t)) skin = 'disney'
      else if (/生日|庆生|气球|皇冠|birthday/i.test(t)) skin = 'birthday'
      else if (/默认|经典|原版|恢复|还原/i.test(t)) skin = 'default'
    }

    const drawArt = false
    const groupQuest = /群任务|盲盒任务|今日任务|抽.*盲盒|抽个任务|接力任务|今天干点啥/.test(t)

    return { eggType, skin, drawArt, groupQuest, matchedTargets }
  }

  function resolveEggTargets(profiles, uid, explicitIds, namedTargets) {
    const others = (profiles || []).filter(p => p.id !== uid)
    if (Array.isArray(explicitIds) && explicitIds.length) {
      const valid = explicitIds.filter(id => others.some(p => p.id === id))
      if (valid.length) return { ids: valid, scope: valid.length === others.length ? 'all' : 'targeted' }
    }
    if (Array.isArray(namedTargets) && namedTargets.length) {
      const matched = others.filter(p => namedTargets.some(n => n && p.name && (p.name.includes(n) || n.includes(p.name)))).map(p => p.id)
      if (matched.length) return { ids: matched, scope: matched.length === others.length ? 'all' : 'targeted' }
    }
    return { ids: others.map(p => p.id), scope: 'all' }
  }

  function buildEggCaption(eggType, fromName, scope) {
    const who = fromName || '好友'
    if (eggType === 'fireworks') return scope === 'all' ? `${who} 为大家点亮了一场烟花 ✦` : `${who} 偷偷为你点亮了一场烟花 ✦`
    if (eggType === 'pupu') return scope === 'all' ? `${who} 悄悄向全员发射了满屏噗噗！` : `${who} 悄悄对你放了满屏噗噗！`
    if (eggType === 'meteor') return scope === 'all' ? `${who} 召唤了一场流星雨，快许个愿吧 ✦` : `${who} 送你一场流星雨，快许个愿吧 ✦`
    return scope === 'all' ? `${who} 发起了一次全员贴贴抱抱 ✦` : `${who} 悄悄给了你一个暖暖抱抱 ✦`
  }

  async function dispatchEasterEgg({ eventId, fromUid, fromName, eggType, targetIds, scope, now }) {
    const safeType = VALID_EGGS.has(eggType) ? eggType : 'fireworks'
    const batchId = cacheId('egg', eventId || 'global', fromUid, safeType, now, Math.random())
    const caption = buildEggCaption(safeType, fromName, scope)
    const recipients = [...new Set(targetIds || [])].filter(id => id && id !== fromUid)
    await Promise.all(recipients.map((toUserId, idx) => safePut('ai_easter_eggs', `${batchId}_${idx}`, {
      batchId,
      eventId: eventId || '',
      fromUserId: fromUid,
      fromName: fromName || fallbackLabel(fromUid),
      toUserId,
      eggType: safeType,
      scope: scope || 'all',
      caption,
      createdAt: now,
      consumedAt: 0
    })))
    return {
      batchId,
      eventId: eventId || '',
      fromUserId: fromUid,
      fromName: fromName || fallbackLabel(fromUid),
      eggType: safeType,
      scope: scope || 'all',
      caption,
      deliveredCount: recipients.length
    }
  }

  async function handleSendEasterEgg(uid, params, now) {
    const eggType = String(params.eggType || '').trim()
    check(VALID_EGGS.has(eggType), '不支持的彩蛋类型')
    const event = params.eventId ? await requireMemberEvent(params.eventId, uid) : null
    const profiles = event ? await loadMemberProfiles(event, uid) : []
    const self = profiles.find(p => p.isSelf)
    const { ids, scope } = resolveEggTargets(profiles, uid, params.targetUserIds, params.targetNames)
    const delivered = await dispatchEasterEgg({
      eventId: event?.id || '',
      fromUid: uid,
      fromName: self?.name || fallbackLabel(uid),
      eggType,
      targetIds: ids,
      scope,
      now
    })
    const targetNames = profiles.filter(p => ids.includes(p.id)).map(p => p.name)
    return { ...delivered, targetNames }
  }

  async function handleConsumeEasterEggs(uid, params, now) {
    const rows = await safeQuery('ai_easter_eggs', { toUserId: uid, consumedAt: 0 }, 20)
    const filtered = params.eventId
      ? rows.filter(r => !r.eventId || r.eventId === params.eventId)
      : rows
    if (!filtered.length) return { egg: null, remainingCount: 0 }
    filtered.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    const picked = filtered[0]
    const docId = picked._id
    if (docId) {
      await safePut('ai_easter_eggs', docId, { ...picked, consumedAt: now })
    }
    let fromName = picked.fromName || '搭子'
    if (picked.eventId) {
      try {
        const event = await requireMemberEvent(picked.eventId, uid)
        const profiles = await loadMemberProfiles(event, uid)
        const sender = profiles.find(p => p.id === picked.fromUserId)
        if (sender?.name) fromName = sender.name
      } catch (_) {}
    }
    return {
      egg: {
        id: docId || picked.batchId || String(now),
        eventId: picked.eventId || '',
        fromUserId: picked.fromUserId || '',
        fromName,
        eggType: picked.eggType || 'fireworks',
        scope: picked.scope || 'all',
        caption: buildEggCaption(picked.eggType, fromName, picked.scope),
        createdAt: picked.createdAt || now
      },
      remainingCount: Math.max(0, filtered.length - 1)
    }
  }

  async function handleSubmitMeteorWish(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const wishText = String(params.text || '').trim().slice(0, 60)
    check(wishText, '先写下你的流星心愿吧')
    const profiles = await loadMemberProfiles(event, uid)
    const self = profiles.find(p => p.isSelf)
    const docId = cacheId('meteorWish', event.id, uid, day, now)
    const record = {
      eventId: event.id,
      userId: uid,
      authorName: self?.name || fallbackLabel(uid),
      text: wishText,
      day,
      createdAt: now
    }
    await safePut('ai_meteor_wishes', docId, record)
    const all = await handleGetMeteorWishes(uid, { eventId: event.id })
    return { wish: { id: docId, ...record }, wishes: all.wishes }
  }

  async function handleGetMeteorWishes(uid, params) {
    const event = await requireMemberEvent(params.eventId, uid)
    const profiles = await loadMemberProfiles(event, uid)
    const nameMap = new Map(profiles.map(p => [p.id, p.name]))
    const rows = await safeQuery('ai_meteor_wishes', { eventId: event.id }, 30)
    const wishes = rows
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 20)
      .map(r => ({
        id: r._id || `${r.userId}-${r.createdAt}`,
        userId: r.userId,
        authorName: nameMap.get(r.userId) || r.authorName || '搭子',
        text: r.text || '',
        day: r.day || '',
        createdAt: r.createdAt || 0
      }))
    return { wishes }
  }

  function formatQuestView(record, profiles, uid) {
    if (!record) return null
    const nameMap = new Map((profiles || []).map(p => [p.id, p.name]))
    const completedIds = Array.isArray(record.completedUserIds) ? [...new Set(record.completedUserIds)] : []
    const targetCount = Math.max(1, Number(record.targetCount) || Math.min(3, Math.max(1, (profiles || []).length)))
    return {
      id: record.id || `${record.eventId}:${record.day}`,
      eventId: record.eventId,
      day: record.day,
      title: record.title,
      detail: record.detail,
      rewardText: record.rewardText || '全员打卡达成，心愿瓶能量满满 ✦',
      targetCount,
      completedUserIds: completedIds,
      completedNames: completedIds.map(id => nameMap.get(id) || fallbackLabel(id)),
      completedCount: completedIds.length,
      mineCompleted: completedIds.includes(uid),
      goalReached: completedIds.length >= targetCount,
      createdAt: record.createdAt || 0
    }
  }

  async function handleGetGroupQuest(uid, params, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const profiles = await loadMemberProfiles(event, uid)
    const docId = cacheId('groupQuest', event.id, day)
    const record = await safeRead('ai_group_quests', docId)
    return { quest: formatQuestView(record, profiles, uid) }
  }

  async function handleDrawGroupQuest(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const profiles = await loadMemberProfiles(event, uid)
    const docId = cacheId('groupQuest', event.id, day)
    if (!params.forceRefresh) {
      const existing = await safeRead('ai_group_quests', docId)
      if (existing?.title) {
        return { quest: formatQuestView(existing, profiles, uid), cached: true }
      }
    }
    await checkAndBumpQuota(uid, day, 'text')
    const moodsSummary = profiles
      .filter(p => p.dailyMood && p.dailyMoodShared)
      .map(p => `${p.name}:${p.dailyMood}`)
      .join('、')
    const prompt = prompts.groupQuestPrompt({
      eventTitle: event.title,
      placeName: placeSummary(event),
      phase: phaseForEvent(event, now),
      memberCount: profiles.length,
      moodsSummary
    })
    const res = await ai.callText({ ...prompt, maxTokens: 220, temperature: 0.9 })
    const parsed = ai.extractJson(res.text)
    const targetCount = Math.min(3, Math.max(1, profiles.length))
    const record = {
      id: docId,
      eventId: event.id,
      day,
      title: String(parsed?.title || '拍下此刻眼前的微光').trim().slice(0, 20),
      detail: String(parsed?.detail || '今天每人拍一张当下最喜欢的小风景或美食发到动态，一起点亮今日接力。').trim().slice(0, 70),
      rewardText: String(parsed?.rewardText || '接力满员啦，心愿瓶瞬间元气满满 ✦').trim().slice(0, 32),
      targetCount,
      completedUserIds: [],
      createdAt: now,
      updatedAt: now
    }
    await safePut('ai_group_quests', docId, record)
    return { quest: formatQuestView(record, profiles, uid), cached: false }
  }

  async function handleCompleteGroupQuest(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const profiles = await loadMemberProfiles(event, uid)
    const docId = cacheId('groupQuest', event.id, day)
    const existing = await safeRead('ai_group_quests', docId)
    check(existing?.title, '今天还没抽取群组盲盒任务哦')
    const prevIds = Array.isArray(existing.completedUserIds) ? existing.completedUserIds : []
    const alreadyMine = prevIds.includes(uid)
    const nextIds = alreadyMine ? prevIds : [...prevIds, uid]
    const targetCount = Math.max(1, Number(existing.targetCount) || Math.min(3, profiles.length))
    const justReachedGoal = !alreadyMine && prevIds.length < targetCount && nextIds.length >= targetCount
    const updated = { ...existing, completedUserIds: nextIds, updatedAt: now }
    await safePut('ai_group_quests', docId, updated)
    let heartAward = null
    if (!alreadyMine) {
      try {
        heartAward = await awardEventHeart(uid, event, 'social', day, now, profiles)
      } catch (_) {}
    }
    return {
      quest: formatQuestView(updated, profiles, uid),
      newlyCompleted: !alreadyMine,
      rewardUnlocked: justReachedGoal,
      ...(heartAward ? { heartAward } : {})
    }
  }

  async function handleAssistantDrawArt(uid, params, now, day, eventObj, profilesObj) {
    const event = eventObj || (params.eventId ? await requireMemberEvent(params.eventId, uid) : null)
    const profiles = profilesObj || (event ? await loadMemberProfiles(event, uid) : [])
    const requestText = String(params.prompt || params.text || '').trim().slice(0, 120)
    check(requestText, '告诉我你想画什么画面吧')
    await checkAndBumpQuota(uid, day, 'image')
    const imgPrompt = prompts.assistantArtPrompt({
      userRequest: requestText,
      eventTitle: event?.title || '',
      placeName: placeSummary(event),
      memberCount: Math.max(1, profiles.length)
    })
    const generated = await ai.callImage({ prompt: imgPrompt, aspectRatio: '4:3' })
    const artId = cacheId('assistArt', event?.id || uid, requestText, now)
    const cloudPath = `ai-art/assistant/${event?.id || uid}/${artId}.jpg`
    const uploaded = await getCloud().uploadFile({ cloudPath, fileContent: generated.buffer })
    const fileID = uploaded?.fileID || ''
    check(fileID, '插画保存失败，请稍后重试')
    let imageUrl = ''
    try {
      const tempRes = await getCloud().getTempFileURL({ fileList: [fileID] })
      imageUrl = tempRes?.fileList?.[0]?.tempFileURL || ''
    } catch (_) {}
    return {
      id: artId,
      fileID,
      imageUrl: imageUrl || fileID,
      brief: requestText,
      createdAt: now
    }
  }

  const contextCache = new Map()
  const CONTEXT_TTL_MS = 60 * 1000

  function getCachedContext(uid, eventId, now) {
    if (!uid || !eventId) return null
    const entry = contextCache.get(`${uid}:${eventId}`)
    if (!entry || now - entry.at > CONTEXT_TTL_MS) return null
    return entry.data
  }

  function setCachedContext(uid, eventId, data, now) {
    if (!uid || !eventId) return
    if (contextCache.size > 40) {
      const oldestKey = contextCache.keys().next().value
      if (oldestKey) contextCache.delete(oldestKey)
    }
    contextCache.set(`${uid}:${eventId}`, { at: now, data })
  }

  async function loadAssistantContext(uid, eventId, now, { includeFeed = true } = {}) {
    if (!eventId) return { event: null, profiles: [], prepSummary: '', recentMoments: '' }
    const cached = getCachedContext(uid, eventId, now)
    if (cached && (!includeFeed || cached.feedLoaded)) return cached
    const event = await requireMemberEvent(eventId, uid)
    const tasks = [loadMemberProfiles(event, uid)]
    if (includeFeed) {
      tasks.push(safeQuery('preparations', { eventId: event.id }, 25))
      tasks.push(safeQuery('moments', { eventId: event.id }, 15))
    }
    const [profiles, preps = [], moments = []] = await Promise.all(tasks)
    let prepSummary = ''
    let recentMoments = ''
    if (includeFeed) {
      if (preps.length) {
        const done = preps.filter(p => p.completed).length
        const todo = preps.filter(p => !p.completed).slice(0, 5).map(p => p.title).join('、')
        prepSummary = `已完成 ${done}/${preps.length} 项${todo ? `，待办：${todo}` : '（全部就绪）'}`
      }
      if (moments.length) {
        const nameMap = new Map(profiles.map(p => [p.id, p.name]))
        recentMoments = moments
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
          .slice(0, 6)
          .map(m => `${nameMap.get(m.authorId) || m.authorNameAtCreation || '成员'}：${String(m.text || '[照片]').slice(0, 40)}`)
          .join('\n')
      }
    }
    const ctx = { event, profiles, prepSummary, recentMoments, feedLoaded: includeFeed }
    setCachedContext(uid, eventId, ctx, now)
    return ctx
  }

  async function handleWarmup(uid, params, now) {
    const eventId = params.eventId ? String(params.eventId).trim() : ''
    const tasks = []
    if (typeof ai.preconnect === 'function') tasks.push(ai.preconnect(2500))
    if (eventId) {
      tasks.push(loadAssistantContext(uid, eventId, now, { includeFeed: true }).catch(() => null))
    }
    await Promise.all(tasks)
    return { warm: true, eventId, cached: Boolean(eventId && getCachedContext(uid, eventId, now)) }
  }

  async function handleAssistantTurn(uid, params, now, day) {
    let userText = String(params.text || '').trim().slice(0, 300)

    if (!userText && params.audioBase64) {
      const rawB64 = String(params.audioBase64 || '').replace(/^data:audio\/[^;]+;base64,/, '')
      const audioBuffer = Buffer.from(rawB64, 'base64')
      check(audioBuffer.length >= 16 && audioBuffer.length <= 2 * 1024 * 1024, '语音时长异常，请重新按住说话')
      const asr = await ai.callAsr({
        audioBuffer,
        filename: params.filename || 'voice.mp3',
        contentType: params.contentType || 'audio/mpeg',
        language: 'zh'
      })
      userText = asr.text.slice(0, 300)
    }
    check(userText, '先说点什么或输入一句吧')

    const baseCtx = params.eventId
      ? await loadAssistantContext(uid, params.eventId, now, { includeFeed: false })
      : { event: null, profiles: [], prepSummary: '', recentMoments: '' }
    const { event, profiles } = baseCtx
    const self = profiles.find(p => p.isSelf)
    const fallback = detectAssistantFallback(userText, profiles, uid)

    // Fast-Path 1: Deterministic easter eggs -> skip heavy DB & skip LLM call (~200ms!)
    if (fallback.eggType) {
      const explicitIds = Array.isArray(params.targetUserIds) && params.targetUserIds.length ? params.targetUserIds : fallback.matchedTargets
      const { ids, scope } = resolveEggTargets(profiles, uid, explicitIds, [])
      const delivered = await dispatchEasterEgg({
        eventId: event?.id || '',
        fromUid: uid,
        fromName: self?.name || fallbackLabel(uid),
        eggType: fallback.eggType,
        targetIds: ids,
        scope,
        now
      })
      const targetNames = profiles.filter(p => ids.includes(p.id)).map(p => p.name)
      const targetCopy = targetNames.length ? targetNames.join('、') : '大家'
      const reply = `哈哈已悄悄把满屏噗噗埋给${targetCopy}啦，下次打开屏幕就中招！`
      return {
        transcript: userText,
        reply,
        intent: 'egg',
        fastPath: true,
        voice: null,
        easterEgg: { ...delivered, targetNames },
        uiAction: null,
        artwork: null,
        quest: null
      }
    }

    // Fast-Path 2: Deterministic skin switch -> skip LLM call
    if (fallback.skin) {
      const names = { christmas: '圣诞夜 Noel', disney: '迪士尼星光', birthday: '生日快乐', default: '极简经典' }
      return {
        transcript: userText,
        reply: `已经帮你换上「${names[fallback.skin] || fallback.skin}」主题皮肤啦 ✦`,
        intent: 'setSkin',
        fastPath: true,
        voice: null,
        easterEgg: null,
        uiAction: { type: 'setSkin', skin: fallback.skin },
        artwork: null,
        quest: null
      }
    }

    // Fast-Path 3: Group quest -> route directly without extra wrapper LLM call
    if (fallback.groupQuest && event) {
      try {
        const qRes = await handleDrawGroupQuest(uid, { eventId: event.id, forceRefresh: /换|再抽|重抽/.test(userText) }, now, day)
        const quest = qRes.quest
        return {
          transcript: userText,
          reply: quest ? `今天的群组接力盲盒是「${quest.title}」，快叫上大家一起打卡充能吧 ✦` : '盲盒任务抽好啦 ✦',
          intent: 'groupQuest',
          fastPath: true,
          voice: null,
          easterEgg: null,
          uiAction: null,
          artwork: null,
          quest
        }
      } catch (err) {
        return {
          transcript: userText,
          reply: err.publicMessage || '盲盒任务暂时没抽出来，稍后再试一次吧。',
          intent: 'groupQuest',
          voice: null,
          easterEgg: null,
          uiAction: null,
          artwork: null,
          quest: null
        }
      }
    }

    // Free-form chat: load full context from warm cache (or parallel DB query) + quota in parallel
    const [fullCtx] = await Promise.all([
      params.eventId ? loadAssistantContext(uid, params.eventId, now, { includeFeed: true }) : Promise.resolve(baseCtx),
      checkAndBumpQuota(uid, day, 'text')
    ])

    const prompt = prompts.assistantTurnPrompt({
      userText,
      selfName: self?.name || fallbackLabel(uid),
      members: fullCtx.profiles,
      eventTitle: fullCtx.event?.title || '',
      placeName: placeSummary(fullCtx.event),
      daysLeft: daysUntilEvent(fullCtx.event, now),
      phase: phaseForEvent(fullCtx.event, now),
      prepSummary: fullCtx.prepSummary,
      recentMoments: fullCtx.recentMoments,
      currentSkin: String(params.skin || 'default'),
      history: Array.isArray(params.history) ? params.history.slice(-4) : []
    })

    const res = await ai.callText({ ...prompt, maxTokens: 220, temperature: 0.8 })
    const rawReply = res.text
    const parsed = ai.extractJson(res.text)

    const ACTIVE_ASSISTANT_EGGS = new Set(['pupu'])
    let intent = String(parsed?.intent || 'chat')
    const eggType = ACTIVE_ASSISTANT_EGGS.has(parsed?.eggType) ? parsed.eggType : ''
    const skin = VALID_SKINS.has(parsed?.skin) ? parsed.skin : ''
    if (eggType) intent = 'egg'
    else if (skin) intent = 'setSkin'
    else if (intent === 'drawArt' || intent === 'egg') intent = 'chat'

    let reply = String(parsed?.reply || rawReply || '').replace(/^[“"「]+|[”"」]+$/g, '').trim().slice(0, 140)
    let easterEgg = null
    let uiAction = null
    let artwork = null
    let quest = null

    if (intent === 'egg' && eggType) {
      const explicitIds = Array.isArray(params.targetUserIds) && params.targetUserIds.length ? params.targetUserIds : fallback.matchedTargets
      const { ids, scope } = resolveEggTargets(fullCtx.profiles, uid, explicitIds, parsed?.targetNames)
      const delivered = await dispatchEasterEgg({
        eventId: fullCtx.event?.id || '',
        fromUid: uid,
        fromName: self?.name || fallbackLabel(uid),
        eggType,
        targetIds: ids,
        scope,
        now
      })
      const targetNames = fullCtx.profiles.filter(p => ids.includes(p.id)).map(p => p.name)
      easterEgg = { ...delivered, targetNames }
    } else if (intent === 'setSkin' && skin) {
      uiAction = { type: 'setSkin', skin }
    } else if (intent === 'groupQuest' && fullCtx.event) {
      try {
        const qRes = await handleDrawGroupQuest(uid, { eventId: fullCtx.event.id, forceRefresh: false }, now, day)
        quest = qRes.quest
      } catch (err) {
        reply = err.publicMessage || '盲盒任务暂时没抽出来，稍后再试一次吧。'
      }
    }

    if (!reply) reply = '我在呢，随时可以问我相聚进度，或者让我放烟花、放噗噗、抽今日群任务哦 ✦'

    return {
      transcript: userText,
      reply,
      intent,
      voice: null,
      easterEgg,
      uiAction,
      artwork,
      quest
    }
  }

  async function resolveUserRemarkMap(uid) {
    const links = uid ? await safeQuery('companion_links', { ownerId: uid }, 80) : []
    const map = new Map()
    for (const link of links) {
      if (link?.peerId && link?.nickname) {
        const clean = String(link.nickname).trim()
        if (clean && clean !== fallbackLabel(link.peerId)) map.set(link.peerId, clean)
      }
    }
    return map
  }

  async function resolveDisplayNameForViewer(targetId, viewerId, remarkMap) {
    if (!targetId) return '搭子'
    if (targetId !== viewerId && remarkMap?.has(targetId)) return remarkMap.get(targetId)
    const user = await safeRead('users', targetId)
    const nick = String(user?.displayName || user?.name || '').trim()
    return nick || fallbackLabel(targetId)
  }

  function stripPostcardMedia(card) {
    if (!card || typeof card !== 'object') return card
    const next = { ...card }
    delete next._id
    delete next._openid
    delete next.imageFileID
    delete next.imageUrl
    delete next.artScene
    delete next.artError
    return next
  }

  async function handleDailyGreetingCard(uid, params, now, day) {
    const event = params.eventId ? await requireMemberEvent(params.eventId, uid) : null
    const eventId = event?.id || 'global'
    const skin = VALID_SKINS.has(params.skin) ? params.skin : 'default'
    const docId = cacheId('dailyGreetingCard', uid, eventId, day)

    if (!params.forceRefresh) {
      const existing = await safeRead('ai_daily_cards', docId)
      if (existing?.text) {
        return { card: stripPostcardMedia({ ...existing, id: existing.id || docId }), cached: true }
      }
    }

    const profiles = event ? await loadMemberProfiles(event, uid) : []
    const self = profiles.find(p => p.isSelf)
    const peerNames = profiles.filter(p => !p.isSelf).map(p => p.name)
    await checkAndBumpQuota(uid, day, 'text')

    const textPrompt = prompts.greetingCardPrompt({
      selfName: self?.name || fallbackLabel(uid),
      eventTitle: event?.title || '',
      placeName: placeSummary(event),
      skin,
      day,
      memberNames: peerNames
    })
    let parsed = null
    let rawText = ''
    try {
      const res = await ai.callText({ ...textPrompt, maxTokens: 240, temperature: 0.9 })
      rawText = res.text
      parsed = ai.extractJson(res.text)
    } catch (_) {}

    const title = String(parsed?.title || '今日明信片').trim().slice(0, 14)
    const text = String(parsed?.text || rawText || '把今天最柔软的一束光写进明信片里，寄给想念的人。').replace(/^[“"「『]+|[”"」』]+$/g, '').trim().slice(0, 72)
    const tag = String(parsed?.tag || '今日份温柔').trim().slice(0, 8)

    const record = {
      id: docId,
      userId: uid,
      eventId,
      eventTitle: event?.title || '',
      day,
      title,
      text,
      tag,
      artSource: 'text',
      createdAt: now
    }
    await safePut('ai_daily_cards', docId, record)
    return {
      card: stripPostcardMedia(record),
      cached: false
    }
  }

  async function handleDailyGreetingCardArt(uid, params, now, day) {
    const event = params.eventId ? await requireMemberEvent(params.eventId, uid) : null
    const eventId = event?.id || 'global'
    const docId = params.cardId ? validId(params.cardId) : cacheId('dailyGreetingCard', uid, eventId, day)
    const existing = await safeRead('ai_daily_cards', docId)
    check(existing && existing.userId === uid, '未找到今日明信片记录')
    return {
      card: stripPostcardMedia({ ...existing, id: existing.id || docId }),
      cached: true
    }
  }

  async function handleSendGreetingCard(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const profiles = await loadMemberProfiles(event, uid)
    const self = profiles.find(p => p.isSelf)
    const targetId = validId(params.toUserId || '')
    check(targetId && targetId !== uid && event.memberIds.includes(targetId), '请选择要寄送的同行搭子')

    const text = String(params.text || '').trim().slice(0, 80)
    check(text, '明信片内容不能为空')
    const cardId = cacheId('rcvdCard', event.id, uid, targetId, now, Math.random())
    const record = {
      id: cardId,
      eventId: event.id,
      eventTitle: event.title || '',
      fromUserId: uid,
      fromName: self?.name || fallbackLabel(uid),
      toUserId: targetId,
      title: String(params.title || '今日明信片').trim().slice(0, 16),
      text,
      tag: String(params.tag || '明信片').trim().slice(0, 10),
      artSource: 'text',
      day: String(params.day || day),
      createdAt: now,
      openedAt: 0
    }
    await safePut('ai_received_cards', cardId, record)
    let heartAward = null
    try {
      heartAward = await awardEventHeart(uid, event, 'postcard', day, now, profiles)
    } catch (_) {}
    const target = profiles.find(p => p.id === targetId)
    return {
      delivered: true,
      card: stripPostcardMedia(record),
      toName: target?.name || '搭子',
      ...(heartAward ? { heartAward } : {})
    }
  }

  async function handleGetGreetingBox(uid, params) {
    const [receivedRaw, sentRaw, remarkMap] = await Promise.all([
      safeQuery('ai_received_cards', { toUserId: uid }, 50),
      safeQuery('ai_received_cards', { fromUserId: uid }, 30),
      resolveUserRemarkMap(uid)
    ])

    const enrich = async (rows, peerField) => {
      const sorted = rows
        .slice()
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .slice(0, 30)
      return Promise.all(sorted.map(async row => {
        const peerId = row[peerField]
        const peerName = await resolveDisplayNameForViewer(peerId, uid, remarkMap)
        return stripPostcardMedia({
          ...row,
          id: row.id || row._id,
          ...(peerField === 'fromUserId' ? { fromName: peerName } : { toName: peerName })
        })
      }))
    }

    const [received, sent] = await Promise.all([
      enrich(receivedRaw, 'fromUserId'),
      enrich(sentRaw, 'toUserId')
    ])
    const unopened = received.filter(card => !card.openedAt)
    return { unopened, received, sent }
  }

  async function handleOpenGreetingCard(uid, params, now) {
    const cardId = validId(params.cardId || '')
    const doc = await safeRead('ai_received_cards', cardId)
    check(doc && doc.toUserId === uid, '未找到这张明信片')
    const openedAt = doc.openedAt || now
    if (!doc.openedAt) {
      const saved = await safePut('ai_received_cards', cardId, { ...doc, openedAt })
      check(saved, '明信片状态更新失败，请稍后重试')
    }
    return {
      card: stripPostcardMedia({ ...doc, id: cardId, openedAt }),
      openedAt
    }
  }

  async function loadEventHeartJar(event) {
    const existing = await safeRead('ai_event_hearts', event.id)
    return {
      eventId: event.id,
      totalHearts: Math.max(0, Number(existing?.totalHearts) || 0),
      memberCounts: existing?.memberCounts && typeof existing.memberCounts === 'object' ? { ...existing.memberCounts } : {},
      entries: Array.isArray(existing?.entries) ? existing.entries.slice(-30) : [],
      dailyClaims: existing?.dailyClaims && typeof existing.dailyClaims === 'object' ? { ...existing.dailyClaims } : {},
      dailyContributors: existing?.dailyContributors && typeof existing.dailyContributors === 'object' ? { ...existing.dailyContributors } : {},
      resonanceAwardedDays: existing?.resonanceAwardedDays && typeof existing.resonanceAwardedDays === 'object' ? { ...existing.resonanceAwardedDays } : {},
      resonanceAwardedUsers: existing?.resonanceAwardedUsers && typeof existing.resonanceAwardedUsers === 'object' ? { ...existing.resonanceAwardedUsers } : {},
      updatedAt: Number(existing?.updatedAt) || 0
    }
  }

  async function loadHeartWallet(uid) {
    const existing = await safeRead('ai_heart_wallets', uid)
    const unlockedRaw = Array.isArray(existing?.unlockedSkins) ? existing.unlockedSkins : ['default']
    const unlockedSet = new Set(['default', ...unlockedRaw.filter(id => VALID_SKINS.has(id))])
    return {
      userId: uid,
      unlockedSkins: [...unlockedSet],
      skinTrials: existing?.skinTrials && typeof existing.skinTrials === 'object' ? { ...existing.skinTrials } : {},
      streakDays: Math.max(0, Number(existing?.streakDays) || 0),
      lastActiveDay: String(existing?.lastActiveDay || ''),
      streakBonusDays: existing?.streakBonusDays && typeof existing.streakBonusDays === 'object' ? { ...existing.streakBonusDays } : {},
      updatedAt: Number(existing?.updatedAt) || 0
    }
  }

  function buildHeartView(uid, event, profiles, jar, wallet, day, now) {
    const colorMap = resolveEventMemberColors(event)
    const profileMap = new Map((profiles || []).map(p => [p.id, p]))
    const memberIds = Array.isArray(event?.memberIds) && event.memberIds.length ? event.memberIds : [uid]
    const members = memberIds.map(id => {
      const p = profileMap.get(id)
      return {
        id,
        name: p?.name || fallbackLabel(id),
        color: colorMap[id] || HEART_MEMBER_COLORS[0],
        count: Math.max(0, Number(jar.memberCounts?.[id]) || 0),
        isSelf: id === uid
      }
    })
    const tasks = HEART_TASKS.map(task => ({
      ...task,
      done: Boolean(jar.dailyClaims?.[`${day}:${uid}:${task.id}`])
    }))
    const todayContributors = Array.isArray(jar.dailyContributors?.[day]) ? jar.dailyContributors[day] : []
    const resonanceDone = Boolean(jar.resonanceAwardedDays?.[day])
    const prevDay = previousDayKey(day)
    const activeStreak = (wallet.lastActiveDay === day || wallet.lastActiveDay === prevDay) ? wallet.streakDays : 0
    const cycleDay = activeStreak > 0 ? (((activeStreak - 1) % 7) + 1) : 0
    const nextMilestone = cycleDay < 3 ? 3 : 7
    const daysToNext = Math.max(1, nextMilestone - cycleDay)
    const nextReward = nextMilestone === 3 ? 2 : 5

    const ownContribution = Math.max(0, Number(jar.memberCounts?.[uid]) || 0)
    const unlockedSet = new Set(wallet.unlockedSkins || ['default'])
    const skins = SKIN_UNLOCK_CATALOG.map(meta => {
      const owned = unlockedSet.has(meta.id)
      const trialInfo = wallet.skinTrials?.[meta.id] || null
      const trialActive = Boolean(!owned && trialInfo && Number(trialInfo.expiresAt) > now)
      const trialRemainingMs = trialActive ? Math.max(0, Number(trialInfo.expiresAt) - now) : 0
      const canClaim = Boolean(!owned && meta.cost > 0 && jar.totalHearts >= meta.cost && ownContribution >= 1)
      const status = owned ? 'owned' : canClaim ? 'claimable' : trialActive ? 'trial' : 'locked'
      return {
        id: meta.id,
        cost: meta.cost,
        status,
        owned,
        canClaim,
        trialActive,
        trialUsed: Boolean(trialInfo),
        trialExpiresAt: trialActive ? Number(trialInfo.expiresAt) : 0,
        trialRemainingMs,
        progress: Math.min(jar.totalHearts, meta.cost),
        remainingHearts: Math.max(0, meta.cost - jar.totalHearts),
        needsOwnHeart: Boolean(!owned && meta.cost > 0 && jar.totalHearts >= meta.cost && ownContribution < 1)
      }
    })
    const nextSkinGoal = skins.find(s => !s.owned && s.cost > 0) || null
    const entries = (jar.entries || []).slice(-30).map(item => ({
      ...item,
      color: colorMap[item.userId] || item.color || HEART_MEMBER_COLORS[0]
    }))

    return {
      jar: {
        eventId: event.id,
        eventTitle: event.title || '',
        totalHearts: jar.totalHearts,
        ownContribution,
        ownColor: colorMap[uid] || HEART_MEMBER_COLORS[0],
        entries,
        members,
        resonance: {
          activeCount: todayContributors.length,
          targetCount: 2,
          memberTotal: members.length,
          done: resonanceDone,
          mineContributed: todayContributors.includes(uid)
        },
        nextSkinGoal: nextSkinGoal ? { id: nextSkinGoal.id, cost: nextSkinGoal.cost, remainingHearts: nextSkinGoal.remainingHearts } : null
      },
      wallet: {
        unlockedSkins: [...unlockedSet],
        skinTrials: wallet.skinTrials || {},
        streakDays: activeStreak,
        lastActiveDay: wallet.lastActiveDay
      },
      streak: {
        days: activeStreak,
        cycleDay,
        nextMilestone,
        daysToNext,
        nextReward,
        doneToday: wallet.lastActiveDay === day
      },
      tasks,
      skins,
      claimableSkinCount: skins.filter(s => s.canClaim).length,
      pendingTaskCount: tasks.filter(t => !t.done).length
    }
  }

  async function awardEventHeart(uid, event, taskType, day, now, profilesObj = null) {
    check(VALID_HEART_TASKS.has(taskType), '无效的任务类型')
    const profiles = profilesObj || await loadMemberProfiles(event, uid)
    const colorMap = resolveEventMemberColors(event)
    const [jar, wallet] = await Promise.all([
      loadEventHeartJar(event),
      loadHeartWallet(uid)
    ])

    const claimKey = `${day}:${uid}:${taskType}`
    if (jar.dailyClaims[claimKey]) {
      return {
        awarded: false,
        addedHearts: 0,
        ownColor: colorMap[uid] || HEART_MEMBER_COLORS[0],
        resonanceAwarded: false,
        streakBonus: 0,
        state: buildHeartView(uid, event, profiles, jar, wallet, day, now)
      }
    }

    const ownColor = colorMap[uid] || HEART_MEMBER_COLORS[0]
    let addedHearts = 0
    const pushHeart = (targetUid, typeTag, seq = 0) => {
      const c = colorMap[targetUid] || HEART_MEMBER_COLORS[0]
      jar.totalHearts += 1
      jar.memberCounts[targetUid] = (Number(jar.memberCounts[targetUid]) || 0) + 1
      jar.entries.push({
        id: cacheId('heart', event.id, targetUid, typeTag, day, now, seq, jar.totalHearts),
        userId: targetUid,
        color: c,
        taskType: typeTag,
        day,
        createdAt: now
      })
      addedHearts += 1
    }

    jar.dailyClaims[claimKey] = now
    pushHeart(uid, taskType, 0)

    // Update personal consecutive active streak & milestone bonus (3-day +2, 7-day +5)
    let streakBonus = 0
    const prevDay = previousDayKey(day)
    if (wallet.lastActiveDay !== day) {
      wallet.streakDays = wallet.lastActiveDay === prevDay ? wallet.streakDays + 1 : 1
      wallet.lastActiveDay = day
      const cyclePos = ((wallet.streakDays - 1) % 7) + 1
      if (!wallet.streakBonusDays[day] && (cyclePos === 3 || cyclePos === 7)) {
        streakBonus = cyclePos === 7 ? 5 : 2
        wallet.streakBonusDays[day] = streakBonus
        for (let i = 0; i < streakBonus; i += 1) {
          pushHeart(uid, `streak_${cyclePos}`, i + 1)
        }
      }
    }

    // Check same-day duo/group resonance bonus (>= 2 distinct contributors today -> +1 each!)
    const contributors = Array.isArray(jar.dailyContributors[day]) ? jar.dailyContributors[day].slice() : []
    if (!contributors.includes(uid)) contributors.push(uid)
    jar.dailyContributors[day] = contributors

    // Fair multiplayer resonance: once >= 2 distinct contributors are active today,
    // EVERY contributor today who hasn't yet received today's resonance heart gets +1 (once/day each).
    let resonanceAwarded = false
    if (contributors.length >= 2) {
      jar.resonanceAwardedDays[day] = jar.resonanceAwardedDays[day] || now
      const awardedSet = new Set(Array.isArray(jar.resonanceAwardedUsers?.[day]) ? jar.resonanceAwardedUsers[day] : [])
      contributors.forEach((memberUid, idx) => {
        if (!awardedSet.has(memberUid)) {
          awardedSet.add(memberUid)
          pushHeart(memberUid, 'resonance', 100 + idx)
          if (memberUid === uid) resonanceAwarded = true
        }
      })
      jar.resonanceAwardedUsers[day] = [...awardedSet]
    }

    if (jar.entries.length > 30) jar.entries = jar.entries.slice(-30)
    jar.updatedAt = now
    wallet.updatedAt = now
    await Promise.all([
      safePut('ai_event_hearts', event.id, jar),
      safePut('ai_heart_wallets', uid, wallet)
    ])

    return {
      awarded: true,
      addedHearts,
      ownColor,
      resonanceAwarded,
      streakBonus,
      state: buildHeartView(uid, event, profiles, jar, wallet, day, now)
    }
  }

  async function handleGetHeartState(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const [profiles, userDoc, jar] = await Promise.all([
      loadMemberProfiles(event, uid),
      safeRead('users', uid),
      loadEventHeartJar(event)
    ])
    // If user already recorded today's mood, automatically award today's mood heart for this event jar
    if (userDoc?.dailyMoodDate === day && userDoc?.dailyMood && !jar.dailyClaims[`${day}:${uid}:mood`]) {
      const awarded = await awardEventHeart(uid, event, 'mood', day, now, profiles)
      return { ...awarded.state, autoAwardedMood: awarded.awarded }
    }
    const wallet = await loadHeartWallet(uid)
    return buildHeartView(uid, event, profiles, jar, wallet, day, now)
  }

  async function handleClaimHeartTask(uid, params, now, day) {
    const event = await requireMemberEvent(params.eventId, uid)
    const taskType = String(params.taskType || '').trim()
    return awardEventHeart(uid, event, taskType, day, now)
  }

  async function handleStartSkinTrial(uid, params, now, day) {
    const skin = String(params.skin || '').trim()
    const meta = SKIN_UNLOCK_MAP[skin]
    check(meta && meta.cost > 0, '该皮肤无需试穿')
    const wallet = await loadHeartWallet(uid)
    check(!wallet.unlockedSkins.includes(skin), '你已永久拥有这套皮肤')
    check(!wallet.skinTrials[skin], '这套皮肤已体验过 24 小时免费试穿')
    wallet.skinTrials[skin] = { startedAt: now, expiresAt: now + SKIN_TRIAL_MS }
    wallet.updatedAt = now
    const saved = await safePut('ai_heart_wallets', uid, wallet)
    check(saved, '试穿开启失败，请稍后重试')
    const event = params.eventId ? await requireMemberEvent(params.eventId, uid) : null
    if (event) {
      const [profiles, jar] = await Promise.all([loadMemberProfiles(event, uid), loadEventHeartJar(event)])
      return { started: true, skin, expiresAt: wallet.skinTrials[skin].expiresAt, state: buildHeartView(uid, event, profiles, jar, wallet, day, now) }
    }
    return { started: true, skin, expiresAt: wallet.skinTrials[skin].expiresAt, wallet }
  }

  async function handleClaimSkin(uid, params, now, day) {
    const skin = String(params.skin || '').trim()
    const meta = SKIN_UNLOCK_MAP[skin]
    check(meta && meta.cost > 0, '请选择要领取的限定皮肤')
    const event = await requireMemberEvent(params.eventId, uid)
    const [profiles, jar, wallet] = await Promise.all([
      loadMemberProfiles(event, uid),
      loadEventHeartJar(event),
      loadHeartWallet(uid)
    ])
    if (wallet.unlockedSkins.includes(skin)) {
      return { claimed: false, alreadyOwned: true, skin, state: buildHeartView(uid, event, profiles, jar, wallet, day, now) }
    }
    check(jar.totalHearts >= meta.cost, `共同心愿瓶还差 ${meta.cost - jar.totalHearts} 颗心才能解锁这套皮肤`)
    const ownContribution = Math.max(0, Number(jar.memberCounts?.[uid]) || 0)
    check(ownContribution >= 1, '先往这个瓶子里投 1 颗你的心，就能和搭子一起领取皮肤啦')
    wallet.unlockedSkins = [...new Set([...wallet.unlockedSkins, skin])]
    wallet.updatedAt = now
    const saved = await safePut('ai_heart_wallets', uid, wallet)
    check(saved, '皮肤领取失败，请稍后重试')
    return {
      claimed: true,
      skin,
      state: buildHeartView(uid, event, profiles, jar, wallet, day, now)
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
        case 'warmup': data = await handleWarmup(uid, params, now); break
        case 'assistantTurn': data = await handleAssistantTurn(uid, params, now, day); break
        case 'sendEasterEgg': data = await handleSendEasterEgg(uid, params, now); break
        case 'consumeEasterEggs': data = await handleConsumeEasterEggs(uid, params, now); break
        case 'submitMeteorWish': data = await handleSubmitMeteorWish(uid, params, now, day); break
        case 'getMeteorWishes': data = await handleGetMeteorWishes(uid, params); break
        case 'getGroupQuest': data = await handleGetGroupQuest(uid, params, day); break
        case 'drawGroupQuest': data = await handleDrawGroupQuest(uid, params, now, day); break
        case 'completeGroupQuest': data = await handleCompleteGroupQuest(uid, params, now, day); break
        case 'assistantDrawArt': data = await handleAssistantDrawArt(uid, params, now, day); break
        case 'dailyGreetingCard': data = await handleDailyGreetingCard(uid, params, now, day); break
        case 'dailyGreetingCardArt': data = await handleDailyGreetingCardArt(uid, params, now, day); break
        case 'sendGreetingCard': data = await handleSendGreetingCard(uid, params, now, day); break
        case 'getGreetingBox': data = await handleGetGreetingBox(uid, params); break
        case 'openGreetingCard': data = await handleOpenGreetingCard(uid, params, now); break
        case 'getHeartState': data = await handleGetHeartState(uid, params, now, day); break
        case 'claimHeartTask': data = await handleClaimHeartTask(uid, params, now, day); break
        case 'startSkinTrial': data = await handleStartSkinTrial(uid, params, now, day); break
        case 'claimSkin':
        case 'redeemSkin': data = await handleClaimSkin(uid, params, now, day); break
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
