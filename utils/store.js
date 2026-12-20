const { characters } = require('./nickname')
const STORAGE_KEY = 'shiguang-local-state-v1'
const DAILY_MOOD_KEY = 'shiguang-daily-moods-v1'
const DAILY_MOOD_PROMPT_KEY = 'shiguang-daily-mood-prompts-v1'
const ACTIVE_EVENT_KEY = 'shiguang-active-event-v1'
const SETTINGS_KEY = 'shiguang-settings-v1'
const BOOKMARKS_KEY = 'shiguang-bookmarked-moments'
const MAX_EVENT_MEMBERS = 8
const MEMBER_COLORS = ['#D83B68', '#833AB4', '#F77737', '#FCAF45', '#5B6CFF', '#3A8DDE', '#A05A7A', '#6F6F9B']
const DAILY_MOODS = ['开心', '期待', '平静', '疲惫', '低落', '烦躁']
let cloudData
function stableIndex(value) {
  let hash = 0
  for (const char of String(value)) hash = (hash * 31 + char.codePointAt(0)) >>> 0
  return hash % MEMBER_COLORS.length
}
function ensureMemberColors(event) {
  event.memberColors = event.memberColors || {}
  const used = new Set()
  for (const userId of event.memberIds || []) {
    const current = event.memberColors[userId]
    if (current && !used.has(current)) {
      used.add(current)
      continue
    }
    for (let offset = 0; offset < MEMBER_COLORS.length; offset += 1) {
      const color = MEMBER_COLORS[(stableIndex(`${event.id}:${userId}`) + offset) % MEMBER_COLORS.length]
      if (!used.has(color)) {
        event.memberColors[userId] = color
        used.add(color)
        break
      }
    }
  }
  return event.memberColors
}
function recordAnticipation(event, actionType, actionId) {
  event.anticipationScores = event.anticipationScores || {}
  const scoreKey = `${actionType}:${actionId}`
  if (event.anticipationScores[scoreKey]) return false
  event.anticipationScores[scoreKey] = Date.now()
  event.anticipationCount = Math.min(100, (event.anticipationCount || 0) + 1)
  return true
}
function getState() {
  if (cloudData) return cloudData.getState()
  if (typeof wx === 'undefined' || typeof wx.getStorageSync !== 'function') return null
  return wx.getStorageSync(STORAGE_KEY) || null
}

function saveState(state) {
  try {
    wx.setStorageSync(STORAGE_KEY, state)
    return true
  } catch (error) {
    return false
  }
}

function ensureSeedData() {
  const state = getState()
  if (!state) return false
  if (state.user?.id === 'local-user') {
    wx.removeStorageSync(STORAGE_KEY)
    wx.removeStorageSync(ACTIVE_EVENT_KEY)
    wx.removeStorageSync(DAILY_MOOD_KEY)
    wx.removeStorageSync(DAILY_MOOD_PROMPT_KEY)
    return false
  }
  let changed = false
  state.settings = state.settings || { theme: 'light' }
  const demoIds = new Set(['demo-sea-trip', 'memory-nw'])
  const events = state.events || []
  state.events = events.filter(event => !demoIds.has(event.id))
  if (state.events.length !== events.length) changed = true
  const memories = state.memories || []
  state.memories = memories.filter(memory => !demoIds.has(memory.id) && !demoIds.has(memory.eventId))
  if (state.memories.length !== memories.length) changed = true
  if (demoIds.has(wx.getStorageSync(ACTIVE_EVENT_KEY))) {
    wx.removeStorageSync(ACTIVE_EVENT_KEY)
    changed = true
  }
  for (const event of state.events) {
    if (!Array.isArray(event.prepItems)) { event.prepItems = []; changed = true }
    if (!Number.isFinite(event.anticipationCount)) { event.anticipationCount = 0; changed = true }
    if (!event.anticipationScores || Array.isArray(event.anticipationScores)) { event.anticipationScores = {}; changed = true }
    const previousColors = JSON.stringify(event.memberColors || {})
    ensureMemberColors(event)
    if (JSON.stringify(event.memberColors) !== previousColors) changed = true
    if (!Array.isArray(event.memberStatuses)) { event.memberStatuses = []; changed = true }
    event.moments = (event.moments || []).map(moment => {
      if (!Array.isArray(moment.likedBy)) { moment.likedBy = []; changed = true }
      if (!Array.isArray(moment.comments)) { moment.comments = []; changed = true }
      return moment
    })
  }
  if (changed) saveState(state)
  return true
}

function getEvents() { return (getState() || {}).events || [] }
function getEvent(id) { return getEvents().find(event => event.id === id) || null }
function getMemberEvents(userId = getState()?.user?.id) {
  return getEvents().filter(event => event.memberIds?.includes(userId))
}
function getMemberEvent(eventId, userId = getState()?.user?.id) {
  const event = getEvent(eventId)
  return event?.memberIds?.includes(userId) ? event : null
}
function upsertEvent(event, actorId) {
  const state = getState() || { user: { id: actorId, name: '' }, companions: [], events: [], memories: [] }
  const index = state.events.findIndex(item => item.id === event.id)
  if (index < 0) {
    if (!actorId || event.creatorId !== actorId) return false
    state.events.unshift(event)
  } else {
    if (!actorId || state.events[index].creatorId !== actorId || event.creatorId !== actorId) return false
    state.events[index] = event
  }
  return saveState(state)
}
function deleteEvent(eventId, actorId) {
  const state = getState()
  const event = state?.events?.find(item => item.id === eventId)
  if (!actorId || event?.creatorId !== actorId) return false
  state.events = state.events.filter(item => item.id !== eventId)
  state.memories = (state.memories || []).filter(item => item.eventId !== eventId)
  return saveState(state)
}

function addMoment(eventId, moment, actorId) {
  return mutateEvent(eventId, event => {
    if (!event.memberIds.includes(actorId) || moment.authorId !== actorId) return false
    event.moments = event.moments || []
    if (event.moments.some(item => item.id === moment.id)) return false
    event.moments.unshift(moment)
    recordAnticipation(event, 'moment', moment.id)
  })
}
function updateMoment(eventId, momentId, updates, actorId) {
  return mutateMoment(eventId, momentId, actorId, moment => {
    if (moment.authorId !== actorId) return false
    for (const field of ['text', 'mood', 'stopId', 'locationName', 'images']) {
      if (Object.prototype.hasOwnProperty.call(updates, field)) moment[field] = updates[field]
    }
  })
}
function deleteMoment(eventId, momentId, actorId) {
  return mutateMoment(eventId, momentId, actorId, moment => {
    if (moment.authorId !== actorId) return false
    moment.deletedAt = Date.now()
  })
}
function getCompanions() { return ((getState() || {}).companions || []).filter(item => !item.removedAt) }
function getMemories() { return (getState() || {}).memories || [] }

function saveCompanion(id, name, userId) {
  const state = getState()
  const trimmed = (name || '').trim()
  if (!userId || state?.user?.id !== userId || !trimmed || trimmed.length > 24) return false
  state.companions = state.companions || []
  if (id) {
    const companion = state.companions.find(item => item.id === id && !item.removedAt)
    if (!companion) return false
    companion.name = trimmed
  } else {
    state.companions.push({ id: 'companion-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), name: trimmed, avatar: '' })
  }
  return saveState(state)
}

function removeCompanion(id, userId) {
  const state = getState()
  if (!userId || state?.user?.id !== userId) return false
  const companion = (state.companions || []).find(item => item.id === id && !item.removedAt)
  if (!companion) return false
  companion.removedAt = Date.now()
  return saveState(state)
}

function getActiveEventId() {
  const id = wx.getStorageSync(ACTIVE_EVENT_KEY) || ''
  return id && getMemberEvent(id) ? id : ''
}

function setActiveEventId(eventId) {
  if (getMemberEvent(eventId)) wx.setStorageSync(ACTIVE_EVENT_KEY, eventId)
}

function mutateEvent(eventId, change) {
  const state = getState()
  const event = state?.events?.find(item => item.id === eventId)
  if (!event || change(event) === false) return false
  event.updatedAt = Date.now()
  return saveState(state)
}

function mutateMoment(eventId, momentId, actorId, change) {
  return mutateEvent(eventId, event => {
    if (!actorId || !event.memberIds.includes(actorId)) return false
    const moment = (event.moments || []).find(item => item.id === momentId && !item.deletedAt)
    return moment ? change(moment) : false
  })
}

function savePreparation(eventId, itemId, title, actorId) {
  const trimmed = (title || '').trim()
  if (!actorId || !trimmed || trimmed.length > 60) return false
  return mutateEvent(eventId, event => {
    if (!event.memberIds.includes(actorId)) return false
    event.prepItems = event.prepItems || []
    if (itemId) {
      const item = event.prepItems.find(entry => entry.id === itemId)
      if (!item) return false
      item.title = trimmed
    } else {
      event.prepItems.push({ id: 'prep-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), title: trimmed, completed: false })
    }
  })
}

function deletePreparation(eventId, itemId, actorId) {
  return mutateEvent(eventId, event => {
    if (!actorId || !event.memberIds.includes(actorId)) return false
    if (!(event.prepItems || []).some(item => item.id === itemId)) return false
    event.prepItems = event.prepItems.filter(item => item.id !== itemId)
  })
}

function togglePreparation(eventId, itemId, actorId = getState()?.user?.id) {
  return mutateEvent(eventId, event => {
    if (!actorId || !event.memberIds.includes(actorId)) return false
    const item = (event.prepItems || []).find(entry => entry.id === itemId)
    if (!item) return false
    item.completed = !item.completed
  })
}

function increaseAnticipation(eventId, step = 1) {
  const delta = Number.isInteger(step) && step >= 1 && step <= 10 ? step : 1
  return mutateEvent(eventId, event => {
    event.anticipationCount = Math.min(100, (event.anticipationCount || 0) + delta)
  })
}

function ensureInviteCode(event) {
  if (!event.inviteCode) event.inviteCode = `SG${event.id.replace(/[^a-z0-9]/gi, '').slice(-8).toUpperCase()}`
  return event.inviteCode
}

function getEventMembers(event) {
  const state = getState() || { user: {}, companions: [] }
  if (!event) return []
  ensureMemberColors(event)
  return (event?.memberIds || []).map((id, index) => {
    const member = id === state.user.id ? state.user : (state.companions || []).find(item => item.id === id)
    return member ? { ...member, initial: characters(member.name || '搭')[0], memberColor: event.memberColors[id], isCreator: id === event.creatorId, order: index } : { id, name: `搭子${index}`, avatar: '', memberColor: event.memberColors[id], isCreator: id === event.creatorId, order: index }
  })
}

function joinEvent(eventId, companionId) {
  const state = getState()
  const event = state?.events?.find(item => item.id === eventId)
  if (!event) return { ok: false, reason: 'not-found' }
  if (!event.memberIds.includes(state.user.id) || (companionId && event.creatorId !== state.user.id)) return { ok: false, reason: 'forbidden' }
  if (event.memberIds.length >= MAX_EVENT_MEMBERS) return { ok: false, reason: 'full', count: event.memberIds.length }
  const nextNumber = event.memberIds.length
  if (companionId) {
    if (event.memberIds.includes(companionId) || !(state.companions || []).some(item => item.id === companionId && !item.removedAt)) {
      return { ok: false, reason: 'not-available' }
    }
  } else {
    companionId = 'invite-' + eventId + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)
    state.companions = state.companions || []
    state.companions.push({ id: companionId, name: '搭子' + nextNumber, avatar: '' })
  }
  event.memberIds.push(companionId)
  ensureMemberColors(event)
  event.updatedAt = Date.now()
  const saved = saveState(state)
  return { ok: saved, count: event.memberIds.length, members: getEventMembers(event) }
}

function removeEventMember(eventId, memberId, actorId) {
  return mutateEvent(eventId, event => {
    if (!actorId || event.creatorId !== actorId || memberId === actorId || !event.memberIds.includes(memberId)) return false
    event.memberIds = event.memberIds.filter(id => id !== memberId)
    event.memberStatuses = (event.memberStatuses || []).filter(item => item.userId !== memberId)
  })
}

function setMemberStatus(eventId, userId, status) {
  const state = getState()
  const event = getEvent(eventId)
  const value = typeof status === 'string' ? status.trim() : ''
  if (!state || !event || userId !== state.user?.id || !event.memberIds.includes(userId) || Array.from(value).length > 8) return false
  return mutateEvent(eventId, item => {
    item.memberStatuses = item.memberStatuses || []
    if (!value) {
      item.memberStatuses = item.memberStatuses.filter(entry => entry.userId !== userId)
      return
    }
    const current = item.memberStatuses.find(entry => entry.userId === userId)
    if (!current || !current.status?.trim()) recordAnticipation(item, 'status', localDateKey())
    if (current) Object.assign(current, { status: value, updatedAt: Date.now() })
    else item.memberStatuses.push({ userId, status: value, updatedAt: Date.now() })
  })
}

function toggleMomentLike(eventId, momentId, userId) {
  return mutateMoment(eventId, momentId, userId, moment => {
    const likedBy = moment.likedBy || []
    if (likedBy.includes(userId)) moment.likedBy = likedBy.filter(id => id !== userId)
    else {
      moment.likedBy = likedBy.concat(userId)
      recordAnticipation(getEvent(eventId), 'like', momentId + ':' + userId)
    }
  })
}

function setMomentLike(eventId, momentId, liked) {
  const userId = getState()?.user?.id
  return mutateMoment(eventId, momentId, userId, moment => {
    const current = (moment.likedBy || []).includes(userId)
    if (current === liked) return
    if (liked) {
      moment.likedBy = (moment.likedBy || []).concat(userId)
      recordAnticipation(getEvent(eventId), 'like', momentId + ':' + userId)
    } else moment.likedBy = moment.likedBy.filter(id => id !== userId)
  })
}

function setCommentLike(eventId, momentId, commentId, liked) {
  const userId = getState()?.user?.id
  return mutateMoment(eventId, momentId, userId, moment => {
    const comment = moment.comments?.find(item => item.id === commentId)
    if (!comment) return false
    const likedBy = new Set(comment.likedBy || [])
    if (liked) likedBy.add(userId)
    else likedBy.delete(userId)
    comment.likedBy = [...likedBy]
  })
}

function commentText(text) {
  return typeof text === 'string' ? text.trim() : ''
}

function addMomentComment(eventId, momentId, user, text, replyToId) {
  const trimmed = commentText(text)
  if (!trimmed || trimmed.length > 500) return false
  return mutateMoment(eventId, momentId, user?.id, moment => {
    moment.comments = moment.comments || []
    const id = 'comment-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7)
    const target = replyToId && moment.comments.find(item => item.id === replyToId)
    if (replyToId && !target) return false
    moment.comments.push({
      ...(target ? { parentId: target.parentId || target.id, replyToId } : {}),
      id,
      authorId: user.id, authorName: user.name, text: trimmed, createdAt: Date.now()
    })
    recordAnticipation(getEvent(eventId), 'comment', id)
  })
}

function updateMomentComment(eventId, momentId, commentId, actorId, text) {
  const trimmed = commentText(text)
  if (!trimmed || trimmed.length > 500) return false
  return mutateMoment(eventId, momentId, actorId, moment => {
    const comment = (moment.comments || []).find(item => item.id === commentId && item.authorId === actorId)
    if (!comment) return false
    comment.text = trimmed
    comment.updatedAt = Date.now()
  })
}

function deleteMomentComment(eventId, momentId, commentId, actorId) {
  return mutateMoment(eventId, momentId, actorId, moment => {
    if (!(moment.comments || []).some(item => item.id === commentId && item.authorId === actorId)) return false
    moment.comments = moment.comments.filter(item => item.id !== commentId)
  })
}

function getSettings() {
  const saved = (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function')
    ? (wx.getStorageSync(SETTINGS_KEY) || {})
    : {}
  return { theme: 'light', ...saved }
}

function saveSettings(settings) {
  try {
    wx.setStorageSync(SETTINGS_KEY, { ...getSettings(), ...settings })
    return true
  } catch (error) {
    return false
  }
}

function getDailyMood(eventId, date) {
  const state = getState()
  const userId = state?.user?.id
  if (!userId || !getMemberEvent(eventId) || !date) return null
  if (state.user.dailyMoodDate === date) {
    return state.user.dailyMood ? { eventId, userId, date, mood: state.user.dailyMood, shared: state.user.dailyMoodShared !== false } : null
  }
  const moods = wx.getStorageSync(DAILY_MOOD_KEY) || {}
  const key = `${userId}:${date}`
  if (moods[key]) return moods[key]
  const legacy = [
    ...getMemberEvents(userId).map(event => moods[`${event.id}:${date}`]),
    ...(state.moods || []).filter(item => item.date === date && getMemberEvent(item.eventId, userId)),
    ...getMemberEvents(userId).flatMap(event => (event.dailyMoods || [])
      .filter(item => item.userId === userId && item.date === date)
      .map(item => ({ ...item, eventId: event.id })))
  ].filter(Boolean).sort((first, second) => (second.updatedAt || 0) - (first.updatedAt || 0))[0]
  if (!legacy) return null
  moods[key] = { ...legacy, eventId, userId, date }
  state.user.dailyMood = legacy.mood
  state.user.dailyMoodDate = date
  for (const event of state.events || []) {
    if (event.memberIds?.includes(userId)) {
      event.dailyMoods = (event.dailyMoods || []).filter(item => item.userId !== userId || item.date !== date)
      event.dailyMoods.push({ userId, date, mood: legacy.mood })
    }
  }
  try {
    wx.setStorageSync(DAILY_MOOD_KEY, moods)
    saveState(state)
  } catch (_) { /* 兼容读取仍可使用旧记录 */ }
  return moods[key]
}

function dailyMoodArguments(action, first, second, third, shared = true) {
  const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  if (isDate(first)) return { date: first, value: second, timezoneOffset: third, shared: shared !== false }
  return { date: second, value: action === 'saveDailyMood' ? third : undefined, timezoneOffset: new Date().getTimezoneOffset(), shared: true }
}

function updateMemberDailyMoods(userId, date, mood, shared = true) {
  const state = getState()
  for (const event of state.events || []) {
    if (!event.memberIds?.includes(userId)) continue
    event.dailyMoods = (event.dailyMoods || []).filter(item => item.userId !== userId || item.date !== date)
    if (mood) event.dailyMoods.push({ userId, date, mood, shared })
  }
}

function removeDailyMood(eventOrDate, dateOrOffset, modeOrOffset) {
  const args = dailyMoodArguments('removeDailyMood', eventOrDate, dateOrOffset, modeOrOffset)
  const { date, timezoneOffset = new Date().getTimezoneOffset() } = args
  if (!date || !Number.isInteger(timezoneOffset)) return false
  const moods = wx.getStorageSync(DAILY_MOOD_KEY) || {}
  const state = getState()
  const userId = state?.user?.id
  if (!userId) return false
  state.user.dailyMood = ''
  state.user.dailyMoodDate = date
  state.user.dailyMoodTimezoneOffset = timezoneOffset
  state.user.dailyMoodShared = true
  delete moods[`${userId}:${date}`]
  updateMemberDailyMoods(userId, date, '')
  try {
    wx.setStorageSync(DAILY_MOOD_KEY, moods)
    const prompts = wx.getStorageSync(DAILY_MOOD_PROMPT_KEY) || {}
    wx.setStorageSync(DAILY_MOOD_PROMPT_KEY, { ...prompts, [userId]: date })
    state.dailyMoodPromptDate = date
    state.dailyMoodPromptTimezoneOffset = timezoneOffset
    return saveState(state)
  } catch (error) {
    return false
  }
}

function saveDailyMood(eventOrDate, dateOrMood, moodOrOffset, shared = true) {
  const args = dailyMoodArguments('saveDailyMood', eventOrDate, dateOrMood, moodOrOffset, shared)
  const { date, value: mood, timezoneOffset = new Date().getTimezoneOffset() } = args
  if (!date || !DAILY_MOODS.includes(mood) || !Number.isInteger(timezoneOffset)) return false
  const state = getState()
  const moods = wx.getStorageSync(DAILY_MOOD_KEY) || {}
  const userId = state?.user?.id
  if (!userId) return false
  const key = `${userId}:${date}`
  const entry = { userId, date, mood, timezoneOffset, shared: args.shared, updatedAt: Date.now() }
  state.user.dailyMood = mood
  state.user.dailyMoodDate = date
  state.user.dailyMoodTimezoneOffset = timezoneOffset
  state.user.dailyMoodShared = args.shared
  moods[key] = entry
  updateMemberDailyMoods(userId, date, mood, args.shared)
  try {
    wx.setStorageSync(DAILY_MOOD_KEY, moods)
    completeDailyMoodPrompt(date, timezoneOffset)
    return saveState(state)
  } catch (error) {
    return false
  }
}

function isDailyMoodPromptComplete(date) {
  const state = getState()
  const userId = state?.user?.id
  if (!date || !userId) return false
  const prompts = wx.getStorageSync(DAILY_MOOD_PROMPT_KEY) || {}
  return prompts[userId] === date || state.dailyMoodPromptDate === date ||
    (state.user.dailyMoodDate === date && Boolean(state.user.dailyMood)) ||
    (state.moods || []).some(mood => mood.userId === userId && mood.date === date)
}

function completeDailyMoodPrompt(date, timezoneOffset = new Date().getTimezoneOffset()) {
  const userId = getState()?.user?.id
  if (!date || !userId || !Number.isInteger(timezoneOffset)) return false
  try {
    const prompts = wx.getStorageSync(DAILY_MOOD_PROMPT_KEY) || {}
    wx.setStorageSync(DAILY_MOOD_PROMPT_KEY, { ...prompts, [userId]: date })
    const state = getState()
    state.dailyMoodPromptDate = date
    state.dailyMoodPromptTimezoneOffset = timezoneOffset
    saveState(state)
    return true
  } catch (error) {
    return false
  }
}

function localDateKey(value = new Date()) {
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${value.getFullYear()}-${month}-${day}`
}

module.exports = {
  ensureSeedData, getState, saveState, getEvents, getEvent, getMemberEvents, getMemberEvent, upsertEvent, deleteEvent,
  addMoment, updateMoment, deleteMoment, getCompanions, getMemories, saveCompanion, removeCompanion,
  getDailyMood, saveDailyMood, removeDailyMood, isDailyMoodPromptComplete, completeDailyMoodPrompt, getActiveEventId, setActiveEventId, togglePreparation, savePreparation, deletePreparation,
  increaseAnticipation, joinEvent, removeEventMember, ensureInviteCode, getEventMembers, MAX_EVENT_MEMBERS,
  setMemberStatus, toggleMomentLike, setMomentLike, setCommentLike, addMomentComment, updateMomentComment, deleteMomentComment, getSettings, saveSettings
}

// 云端只接受具体操作，成员和作者身份由微信云函数确定。
function useCloud() {
  cloudData = require('./cloud-data')
  const actions = [
    'upsertEvent', 'deleteEvent', 'saveCompanion', 'removeCompanion', 'removeEventMember',
    'addMoment', 'updateMoment', 'deleteMoment', 'toggleMomentLike', 'setMomentLike', 'setMemberStatus',
    'setCommentLike', 'addMomentComment', 'updateMomentComment', 'deleteMomentComment', 'increaseAnticipation',
    'saveDailyMood', 'removeDailyMood', 'completeDailyMoodPrompt', 'togglePreparation', 'savePreparation', 'deletePreparation'
  ]
  for (const action of actions) {
    module.exports[action] = (...args) => cloudData.write(action, ...args)
  }
  const dailyMoodArguments = (action, first, second, third, shared = true) => {
    const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    if (isDate(first)) return { date: first, value: second, timezoneOffset: third ?? new Date().getTimezoneOffset(), shared: shared !== false }
    return { date: second, value: action === 'saveDailyMood' ? third : undefined, timezoneOffset: new Date().getTimezoneOffset(), shared: true }
  }
  module.exports.saveDailyMood = (...args) => {
    const entry = dailyMoodArguments('saveDailyMood', ...args)
    const request = ['saveDailyMood', entry.date, entry.value, entry.timezoneOffset]
    if (entry.shared === false) request.push(false)
    return cloudData.write(...request)
  }
  module.exports.removeDailyMood = (...args) => {
    const entry = dailyMoodArguments('removeDailyMood', ...args)
    return cloudData.write('removeDailyMood', entry.date, entry.timezoneOffset)
  }
  module.exports.completeDailyMoodPrompt = (day, timezoneOffset = new Date().getTimezoneOffset()) =>
    cloudData.write('completeDailyMoodPrompt', day, timezoneOffset)
  module.exports.upsertEvent = (event, actorId, creatingOnly) => {
    const { id, title, subtitle, startAt, endAt, coverImage, stops } = event
    return cloudData.write('upsertEvent', { id, title, subtitle, startAt, endAt, coverImage, stops }, creatingOnly === true)
  }
  module.exports.showAvatar = cloudData.showAvatar
  module.exports.showEventCover = cloudData.showEventCover
  module.exports.saveEventCovers = cloudData.saveEventCovers
  module.exports.showAvatars = cloudData.showAvatars
  module.exports.saveProfile = cloudData.saveProfile
  module.exports.loadPhotos = cloudData.loadPhotos
  module.exports.refresh = cloudData.refresh
  module.exports.invite = id => cloudData.write('invite', id)
  module.exports.getInviteQRCode = (...args) => cloudData.getInviteQRCode(...args)
  module.exports.accountDeletionStatus = (...args) => cloudData.accountDeletionStatus(...args)
  module.exports.deleteAccount = (...args) => cloudData.deleteAccount(...args)
  module.exports.clearCloudSession = () => cloudData.clearSession()
  module.exports.joinByCode = cloudData.joinByCode
  module.exports.getDailyMood = (eventId, date) => {
    const state = getState()
    if (!state?.events?.some(event => event.id === eventId && event.memberIds?.includes(state.user?.id)) || !date) return null
    if (state.user?.dailyMoodDate === date) {
      return state.user.dailyMood ? { userId: state.user.id, date, mood: state.user.dailyMood, shared: state.user.dailyMoodShared !== false } : null
    }
    const legacy = (state?.moods || []).filter(mood => mood.date === date)
      .sort((first, second) => (second.updatedAt || 0) - (first.updatedAt || 0))[0]
    return legacy || null
  }
  module.exports.isDailyMoodPromptComplete = date => {
    const state = getState()
    return state?.dailyMoodPromptDate === date || (state?.user?.dailyMoodDate === date && Boolean(state.user.dailyMood)) || Boolean(state?.moods?.some(mood => mood.date === date))
  }
}
function clearLocalAccountData(userId) {
  try {
    for (const key of [STORAGE_KEY, DAILY_MOOD_KEY, DAILY_MOOD_PROMPT_KEY, ACTIVE_EVENT_KEY, BOOKMARKS_KEY + ':' + userId]) wx.removeStorageSync(key)
    return true
  } catch (_) { return false }
}
module.exports.useCloud = useCloud
module.exports.clearLocalAccountData = clearLocalAccountData
