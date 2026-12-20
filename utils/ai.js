const CHALLENGE_STORAGE_KEY = 'shiguang_ai_challenges_v1'
const PAT_POOL_TTL_MS = 12 * 60 * 60 * 1000

const inflight = new Map()
const memCache = new Map()
const audioCache = new Map()

const VOICE_OPTIONS = [
  { key: 'warm_female', label: '温柔女声' },
  { key: 'calm_male', label: '清朗男声' },
  { key: 'radio_soft', label: '深夜电台' }
]

const RECAP_TONE_OPTIONS = [
  { key: 'editorial', label: '文艺克制' },
  { key: 'warm', label: '温暖治愈' },
  { key: 'playful', label: '俏皮轻吐槽' }
]

const FALLBACK_PAT_ECHOES = [
  '轻轻拍了拍 {name}，把今天的好运分一半给你',
  '收到来自你的想见面信号，{name} 的期待值 +5%',
  '轻轻拍了拍 {name}，心愿瓶里多了一颗小星星',
  '拍拍 {name}，距离下一次碰面又近了一点点'
]

const FALLBACK_PAT_SPEECHES = [
  '别拍啦，发型要乱啦',
  '收到！我也在想见面',
  '再拍一下就满瓶咯',
  '晚风先替我打个招呼',
  '嘿，被你发现我在发呆',
  '好运已接收，见面分你一半'
]

function callAI(action, params = {}, { cacheKey = '', ttlMs = 0, force = false } = {}) {
  const now = Date.now()
  if (cacheKey && !force) {
    const hit = memCache.get(cacheKey)
    if (hit && (!ttlMs || now - hit.at < ttlMs)) {
      return Promise.resolve({ ok: true, data: hit.data, localCached: true })
    }
  }
  const dedupeKey = cacheKey || `${action}:${JSON.stringify(params)}`
  if (!force && inflight.has(dedupeKey)) return inflight.get(dedupeKey)

  if (typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud.callFunction !== 'function') {
    return Promise.resolve({ ok: false, error: '当前环境暂不支持云端 AI' })
  }

  const task = wx.cloud.callFunction({
    name: 'shiguangAI',
    data: {
      action,
      params,
      timezoneOffset: new Date().getTimezoneOffset()
    }
  }).then(res => {
    const result = res?.result
    if (!result || !result.ok) {
      return { ok: false, code: result?.code || 'AI_ERROR', error: result?.error || 'AI 灵感暂时不可用' }
    }
    if (cacheKey) memCache.set(cacheKey, { at: Date.now(), data: result.data })
    return { ok: true, data: result.data }
  }).catch(error => ({
    ok: false,
    code: 'AI_CALL_FAILED',
    error: error?.errMsg?.includes('FUNCTION_NOT_FOUND')
      ? 'AI 云函数尚未部署，请先上传 shiguangAI'
      : '网络开小差了，稍后再试'
  })).finally(() => {
    if (inflight.get(dedupeKey) === task) inflight.delete(dedupeKey)
  })

  inflight.set(dedupeKey, task)
  return task
}

function getMoodNote({ mood, eventId = '', shared = true, day = '' }) {
  return callAI('moodNote', { mood, eventId, shared }, {
    cacheKey: `moodNote:${day}:${mood}:${eventId}`,
    ttlMs: 6 * 60 * 60 * 1000
  })
}

function sendMoodNote({ eventId, toUserId = '', text, mood = '', noteCode = '' }) {
  return callAI('sendMoodNote', { eventId, toUserId, text, mood, noteCode }, { force: true })
}

function checkInboxNote({ eventId, day = '' }) {
  return callAI('checkInboxNote', { eventId }, {
    cacheKey: `inbox:${eventId}:${day}`,
    ttlMs: 90 * 1000
  })
}

function getChemistryNote({ eventId, selfMood = '', day = '' }) {
  return callAI('chemistryNote', { eventId, selfMood }, {
    cacheKey: `chemistry:${eventId}:${day}:${selfMood}`,
    ttlMs: 6 * 60 * 60 * 1000
  })
}

function preloadPatEchoes(eventId) {
  if (!eventId) return Promise.resolve({ ok: false, data: { echoes: FALLBACK_PAT_ECHOES } })
  return callAI('patEchoes', { eventId }, {
    cacheKey: `patEchoes:${eventId}`,
    ttlMs: PAT_POOL_TTL_MS
  })
}

function pickPatEcho(eventId, memberName, cursor = 0) {
  const cached = memCache.get(`patEchoes:${eventId}`)
  const pool = Array.isArray(cached?.data?.echoes) && cached.data.echoes.length
    ? cached.data.echoes
    : FALLBACK_PAT_ECHOES
  const template = pool[cursor % pool.length]
  return template.replace(/\{name\}/g, memberName || '搭子')
}

function pickPatSpeech(eventId, memberName, cursor = 0) {
  const cached = memCache.get(`patEchoes:${eventId}`)
  const hasAI = Array.isArray(cached?.data?.echoes) && cached.data.echoes.length > 0
  const pool = hasAI ? cached.data.echoes : FALLBACK_PAT_SPEECHES
  const raw = String(pool[cursor % pool.length] || FALLBACK_PAT_SPEECHES[0])
    .replace(/\{name\}/g, memberName || '')
    .replace(/^[“"「]+|[”"」]+$/g, '')
    .trim()
  if (!raw) return FALLBACK_PAT_SPEECHES[cursor % FALLBACK_PAT_SPEECHES.length]
  return raw.length > 36 ? raw.slice(0, 36) : raw
}

function getBottleCard({ eventId, forceNew = false }) {
  return callAI('bottleCard', { eventId, forceNew }, { force: forceNew })
}

function getBottleAlbum(eventId) {
  return callAI('bottleAlbum', { eventId }, {
    cacheKey: `bottleAlbum:${eventId}`,
    ttlMs: 2 * 60 * 1000
  })
}

function getBottleArt({ eventId, cardId = '', forceRefresh = false }) {
  return callAI('bottleArt', { eventId, cardId, forceRefresh }, { force: true })
}

function getPrepSuggest({ eventId, forceRefresh = false }) {
  return callAI('prepSuggest', { eventId, forceRefresh }, {
    cacheKey: `prepSuggest:${eventId}`,
    ttlMs: 30 * 60 * 1000,
    force: forceRefresh
  })
}

function getEventRecap({ eventId, tone = 'editorial', forceRefresh = false }) {
  return callAI('eventRecap', { eventId, tone, forceRefresh }, {
    cacheKey: `eventRecap:${eventId}:${tone}`,
    ttlMs: 30 * 60 * 1000,
    force: forceRefresh
  })
}

function getCaptionIdeas({ eventId = '', mood = '', placeName = '', seedText = '' }) {
  return callAI('captionIdeas', { eventId, mood, placeName, seedText }, { force: true })
}

function getRecapVoice({ eventId, text, voiceKey = 'warm_female' }) {
  return callAI('recapVoice', { eventId, text, voiceKey }, {
    cacheKey: `recapVoice:${eventId}:${voiceKey}:${text.slice(0, 48)}`,
    ttlMs: 60 * 60 * 1000
  })
}

function assistantTurn({ audioBase64 = '', text = '', eventId = '', targetUserIds = [], history = [], skin = 'default', voiceKey = 'warm_female', enableVoice = true }) {
  return callAI('assistantTurn', {
    audioBase64,
    text,
    eventId,
    targetUserIds,
    history,
    skin,
    voiceKey,
    enableVoice
  }, { force: true })
}

function sendEasterEgg({ eventId = '', eggType = 'fireworks', targetUserIds = [] }) {
  return callAI('sendEasterEgg', { eventId, eggType, targetUserIds }, { force: true })
}

function consumeEasterEggs({ eventId = '' } = {}) {
  return callAI('consumeEasterEggs', { eventId }, { force: true })
}

function submitMeteorWish({ eventId, text }) {
  return callAI('submitMeteorWish', { eventId, text }, { force: true })
}

function getMeteorWishes(eventId) {
  return callAI('getMeteorWishes', { eventId }, {
    cacheKey: `meteorWishes:${eventId}`,
    ttlMs: 60 * 1000
  })
}

function getGroupQuest(eventId, day = '') {
  return callAI('getGroupQuest', { eventId }, {
    cacheKey: `groupQuest:${eventId}:${day}`,
    ttlMs: 45 * 1000
  })
}

function drawGroupQuest({ eventId, forceRefresh = false }) {
  return callAI('drawGroupQuest', { eventId, forceRefresh }, { force: true })
}

function completeGroupQuest(eventId) {
  return callAI('completeGroupQuest', { eventId }, { force: true })
}

function assistantDrawArt({ eventId = '', prompt = '' }) {
  return callAI('assistantDrawArt', { eventId, prompt }, { force: true })
}

function getDailyGreetingCard({ eventId = '', skin = 'default', day = '', forceRefresh = false }) {
  return callAI('dailyGreetingCard', { eventId, skin, forceRefresh }, {
    cacheKey: `dailyCard:${eventId}:${day}`,
    ttlMs: 6 * 60 * 60 * 1000,
    force: forceRefresh
  })
}

function generateGreetingCardArt({ eventId = '', cardId = '', skin = 'default', forceRefresh = false }) {
  return callAI('dailyGreetingCardArt', { eventId, cardId, skin, forceRefresh }, { force: true })
}

let lastWarmupAt = 0
let lastWarmupEventId = ''
function warmupAssistant(eventId = '') {
  if (typeof wx === 'undefined' || !wx.cloud?.callFunction) return Promise.resolve({ ok: false })
  const now = Date.now()
  if (now - lastWarmupAt < 45 * 1000 && lastWarmupEventId === eventId) {
    return Promise.resolve({ ok: true, skipped: true })
  }
  lastWarmupAt = now
  lastWarmupEventId = eventId
  return callAI('warmup', { eventId }, { force: true }).catch(() => ({ ok: false }))
}

function sendGreetingCard({ eventId, toUserId, title, text, tag, artSource = 'text', day = '' }) {
  return callAI('sendGreetingCard', { eventId, toUserId, title, text, tag, artSource, day }, { force: true })
}

function getGreetingBox({ eventId = '' } = {}) {
  return callAI('getGreetingBox', { eventId }, { force: true })
}

function openGreetingCard(cardId) {
  return callAI('openGreetingCard', { cardId }, { force: true })
}

function getHeartState({ eventId = '' } = {}) {
  return callAI('getHeartState', { eventId }, { force: true })
}

function claimHeartTask({ eventId = '', taskType = '' } = {}) {
  return callAI('claimHeartTask', { eventId, taskType }, { force: true })
}

function startSkinTrial({ eventId = '', skin = '' } = {}) {
  return callAI('startSkinTrial', { eventId, skin }, { force: true })
}

function claimSkin({ eventId = '', skin = '' } = {}) {
  return callAI('claimSkin', { eventId, skin }, { force: true })
}

async function resolvePlayableAudioSrc(voiceData) {
  if (!voiceData) return ''
  const key = voiceData.fileID || voiceData.tempUrl || (voiceData.audioBase64 || '').slice(0, 32)
  if (key && audioCache.has(key)) return audioCache.get(key)
  if (voiceData.tempUrl) {
    audioCache.set(key, voiceData.tempUrl)
    return voiceData.tempUrl
  }
  if (voiceData.fileID && typeof wx !== 'undefined' && wx.cloud?.downloadFile) {
    try {
      const res = await wx.cloud.downloadFile({ fileID: voiceData.fileID })
      if (res?.tempFilePath) {
        audioCache.set(key, res.tempFilePath)
        return res.tempFilePath
      }
    } catch (_) {}
  }
  if (voiceData.audioBase64 && typeof wx !== 'undefined' && wx.getFileSystemManager && wx.env?.USER_DATA_PATH) {
    try {
      const filePath = `${wx.env.USER_DATA_PATH}/sg-voice-${Date.now()}.mp3`
      wx.getFileSystemManager().writeFileSync(filePath, voiceData.audioBase64, 'base64')
      audioCache.set(key, filePath)
      return filePath
    } catch (_) {}
  }
  return ''
}

function readChallengeMap() {
  if (typeof wx === 'undefined' || !wx.getStorageSync) return {}
  try {
    const raw = wx.getStorageSync(CHALLENGE_STORAGE_KEY)
    return raw && typeof raw === 'object' ? raw : {}
  } catch (_) {
    return {}
  }
}

function writeChallengeMap(map) {
  if (typeof wx === 'undefined' || !wx.setStorageSync) return
  try { wx.setStorageSync(CHALLENGE_STORAGE_KEY, map) } catch (_) {}
}

function getSavedChallenges(eventId) {
  const all = readChallengeMap()
  return Array.isArray(all[eventId]) ? all[eventId] : []
}

function saveChallenges(eventId, challenges) {
  if (!eventId) return []
  const all = readChallengeMap()
  const prevDone = new Map((all[eventId] || []).map(item => [item.title, Boolean(item.completed)]))
  const next = (challenges || []).map(item => ({
    ...item,
    completed: item.completed !== undefined ? Boolean(item.completed) : Boolean(prevDone.get(item.title))
  }))
  all[eventId] = next
  writeChallengeMap(all)
  return next
}

function toggleChallengeDone(eventId, challengeId) {
  const all = readChallengeMap()
  const list = Array.isArray(all[eventId]) ? all[eventId] : []
  const next = list.map(item => item.id === challengeId ? { ...item, completed: !item.completed } : item)
  all[eventId] = next
  writeChallengeMap(all)
  return next
}

function formatDuration(ms) {
  const totalSec = Math.max(1, Math.round((Number(ms) || 0) / 1000))
  const min = String(Math.floor(totalSec / 60)).padStart(2, '0')
  const sec = String(totalSec % 60).padStart(2, '0')
  return `${min}:${sec}`
}

function clearCache() {
  memCache.clear()
  inflight.clear()
  audioCache.clear()
}

module.exports = {
  VOICE_OPTIONS,
  RECAP_TONE_OPTIONS,
  FALLBACK_PAT_ECHOES,
  FALLBACK_PAT_SPEECHES,
  callAI,
  getMoodNote,
  sendMoodNote,
  checkInboxNote,
  getChemistryNote,
  preloadPatEchoes,
  pickPatEcho,
  pickPatSpeech,
  getBottleCard,
  getBottleAlbum,
  getBottleArt,
  getPrepSuggest,
  getEventRecap,
  getCaptionIdeas,
  getRecapVoice,
  assistantTurn,
  sendEasterEgg,
  consumeEasterEggs,
  submitMeteorWish,
  getMeteorWishes,
  getGroupQuest,
  drawGroupQuest,
  completeGroupQuest,
  assistantDrawArt,
  getDailyGreetingCard,
  generateGreetingCardArt,
  warmupAssistant,
  sendGreetingCard,
  getGreetingBox,
  openGreetingCard,
  getHeartState,
  claimHeartTask,
  startSkinTrial,
  claimSkin,
  resolvePlayableAudioSrc,
  getSavedChallenges,
  saveChallenges,
  toggleChallengeDone,
  formatDuration,
  clearCache
}
