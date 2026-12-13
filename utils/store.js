const STORAGE_KEY = 'shiguang-local-state-v1'
const DAILY_MOOD_KEY = 'shiguang-daily-moods-v1'
const ACTIVE_EVENT_KEY = 'shiguang-active-event-v1'
const SETTINGS_KEY = 'shiguang-settings-v1'
const DEFAULT_PREPARATIONS = [
  { id: 'tickets', title: '预订兰州到敦煌动车票', completed: true },
  { id: 'camera', title: '收纳相机和保暖外套', completed: false }
]

function getState() {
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
  const storedState = getState()
  if (storedState) {
    let changed = false
    storedState.settings = storedState.settings || { theme: 'light' }
    storedState.events = (storedState.events || []).map(event => {
      if (!Array.isArray(event.prepItems) || (event.id === 'demo-sea-trip' && event.prepItems.length === 0)) { event.prepItems = event.id === 'demo-sea-trip' ? DEFAULT_PREPARATIONS.map(item => ({ ...item })) : []; changed = true }
      if (!Number.isFinite(event.anticipationCount) || (event.id === 'demo-sea-trip' && event.anticipationCount === 0)) { event.anticipationCount = event.id === 'demo-sea-trip' ? 86 : 0; changed = true }
      if (!Array.isArray(event.memberStatuses) || (event.id === 'demo-sea-trip' && event.memberStatuses.length === 0)) {
        event.memberStatuses = event.id === 'demo-sea-trip' ? [
          { userId: 'local-user', status: '挑衣服中 🧥', updatedAt: Date.now() },
          { userId: 'buddy-he', status: '正在打包 🧳', updatedAt: Date.now() }
        ] : []
        changed = true
      }
      event.moments = (event.moments || []).map(moment => {
        if (!Array.isArray(moment.likedBy)) { moment.likedBy = []; changed = true }
        if (!Array.isArray(moment.comments)) { moment.comments = []; changed = true }
        return moment
      })
      if (event.id === 'demo-sea-trip' && !event.moments.some(moment => moment.phaseAtCreation === 'during' && !moment.deletedAt)) {
        const now = Date.now()
        event.moments.push(
          { id: 'moment-during-1', authorId: 'local-user', authorName: storedState.user?.name || '林林', text: '风把云吹得很低，海边的光也刚刚好。', mood: '开心', phaseAtCreation: 'during', createdAt: now - 7200000, stopId: event.stops?.[1]?.id || '', locationName: event.stops?.[1]?.name || '', images: ['/assets/travel/ocean-memory.jpg'], likedBy: ['buddy-he'], comments: [{ id: 'comment-seed-1', authorId: 'buddy-he', authorName: '阿禾', text: '这张想洗出来。', createdAt: now - 6900000 }] },
          { id: 'moment-during-2', authorId: 'buddy-he', authorName: '阿禾', text: '今天不用赶路，我们慢慢走到日落。', mood: '平静', phaseAtCreation: 'during', createdAt: now - 3600000, stopId: event.stops?.[1]?.id || '', locationName: event.stops?.[1]?.name || '', images: ['/assets/travel/travel-hero.jpg'], likedBy: [], comments: [] }
        )
        changed = true
      }
      return event
    })
    if (changed) saveState(storedState)
    return
  }
  const now = Date.now()
  const eventId = 'demo-sea-trip'
  const startAt = new Date(now + 12 * 86400000)
  startAt.setHours(10, 0, 0, 0)
  const endAt = new Date(startAt.getTime() + 2 * 86400000)
  endAt.setHours(18, 0, 0, 0)
  saveState({
    user: { id: 'local-user', name: '林林', avatar: '' },
    companions: [
      { id: 'buddy-he', name: '阿禾', avatar: '', relationYears: 4 },
      { id: 'buddy-zhou', name: '周周', avatar: '', relationYears: 7 },
      { id: 'buddy-island', name: '小岛旅行组', avatar: '', relationYears: 1 }
    ],
    events: [{
      id: eventId,
      title: '去看冬天的海',
      subtitle: '把冬天留给海',
      creatorId: 'local-user',
      memberIds: ['local-user', 'buddy-he'],
      startAt: startAt.getTime(),
      endAt: endAt.getTime(),
      visibility: 'members',
      stops: [
        { id: 'stop-hz', name: '杭州东站', address: '杭州东站' },
        { id: 'stop-xiangshan', name: '象山松兰山', address: '象山松兰山' },
        { id: 'stop-nb', name: '宁波', address: '宁波' }
      ],
      coverImage: '/assets/travel/travel-hero.jpg',
      anticipationCount: 86,
      prepItems: DEFAULT_PREPARATIONS.map(item => ({ ...item })),
      memberStatuses: [
        { userId: 'local-user', status: '挑衣服中 🧥', updatedAt: now },
        { userId: 'buddy-he', status: '正在打包 🧳', updatedAt: now }
      ],
      createdAt: now,
      moments: [
        { id: 'moment-1', authorId: 'local-user', authorName: '林林', text: '想找一家能看见海的咖啡店，坐到太阳下山。', mood: '期待', phaseAtCreation: 'before', createdAt: now - 3600000, images: ['/assets/travel/ocean-memory.jpg'], likedBy: [], comments: [] },
        { id: 'moment-2', authorId: 'buddy-he', authorName: '阿禾', text: '我们要不要带胶片相机？想把这次的海边散步留下来。🌊', mood: '期待', phaseAtCreation: 'before', createdAt: now - 86400000, images: ['/assets/travel/desert-dunes.jpg'], likedBy: [], comments: [] },
        { id: 'moment-during-1', authorId: 'local-user', authorName: '林林', text: '风把云吹得很低，海边的光也刚刚好。', mood: '开心', phaseAtCreation: 'during', createdAt: now - 7200000, stopId: 'stop-xiangshan', locationName: '象山松兰山', images: ['/assets/travel/ocean-memory.jpg'], likedBy: ['buddy-he'], comments: [{ id: 'comment-seed-1', authorId: 'buddy-he', authorName: '阿禾', text: '这张想洗出来。', createdAt: now - 6900000 }] },
        { id: 'moment-during-2', authorId: 'buddy-he', authorName: '阿禾', text: '今天不用赶路，我们慢慢走到日落。', mood: '平静', phaseAtCreation: 'during', createdAt: now - 3600000, stopId: 'stop-xiangshan', locationName: '象山松兰山', images: ['/assets/travel/travel-hero.jpg'], likedBy: [], comments: [] }
      ]
    }, {
      id: 'memory-nw',
      title: '和阿禾的西北之夏',
      subtitle: '风会替我们记得',
      creatorId: 'local-user',
      memberIds: ['local-user', 'buddy-he'],
      startAt: new Date('2026-06-12T10:00:00+08:00').getTime(),
      endAt: new Date('2026-06-18T18:00:00+08:00').getTime(),
      visibility: 'members',
      stops: [
        { id: 'stop-dunhuang', name: '敦煌', latitude: 40.1421, longitude: 94.6619 },
        { id: 'stop-zhangye', name: '张掖', latitude: 38.9259, longitude: 100.4498 },
        { id: 'stop-danxia', name: '七彩丹霞', latitude: 38.9324, longitude: 100.1114 }
      ],
      coverImage: '/assets/travel/desert-dunes.jpg',
      anticipationCount: 100,
      prepItems: [],
      memberStatuses: [],
      createdAt: now - 180 * 86400000,
      moments: [
        { id: 'memory-moment-during', authorId: 'local-user', authorName: '林林', text: '鸣沙山的日落，比我们想象得还要安静。', mood: '开心', phaseAtCreation: 'during', createdAt: new Date('2026-06-15T19:10:00+08:00').getTime(), stopId: 'stop-dunhuang', locationName: '敦煌', images: ['/assets/travel/desert-dunes.jpg'], likedBy: ['buddy-he', 'buddy-zhou'], comments: [] },
        { id: 'memory-moment-1', authorId: 'local-user', authorName: '林林', text: '沙漠的风吹过来的时候，我们都没有说话。这样的安静也很喜欢。', mood: '平静', phaseAtCreation: 'after', createdAt: new Date('2026-06-18T19:00:00+08:00').getTime(), images: ['/assets/travel/mountain-memory.jpg'], likedBy: [], comments: [] },
        { id: 'memory-moment-2', authorId: 'buddy-he', authorName: '阿禾', text: '想把这七天留得久一点。下次一起去看海吧。', mood: '感动', phaseAtCreation: 'after', createdAt: new Date('2026-06-18T20:00:00+08:00').getTime(), images: ['/assets/travel/ocean-memory.jpg'], likedBy: [], comments: [] }
      ]
    }],
    memories: [
      { id: 'memory-nw', eventId: 'memory-nw', title: '和阿禾的西北之夏', companionNames: '阿禾', places: ['敦煌', '张掖', '七彩丹霞'], startAt: new Date('2026-06-12T10:00:00+08:00').getTime(), endAt: new Date('2026-06-18T18:00:00+08:00').getTime(), coordinates: [{ latitude: 40.1421, longitude: 94.6619 }, { latitude: 38.9259, longitude: 100.4498 }, { latitude: 38.9324, longitude: 100.1114 }] }
    ]
  })
}

function getEvents() { return (getState() || {}).events || [] }
function getEvent(id) { return getEvents().find(event => event.id === id) || null }
function upsertEvent(event, actorId) {
  const state = getState() || { user: { id: 'local-user', name: '林林' }, companions: [], events: [], memories: [] }
  const index = state.events.findIndex(item => item.id === event.id)
  if (index < 0) {
    if (!actorId || event.creatorId !== actorId) return false
    state.events.unshift(event)
  } else {
    if (!actorId || state.events[index].creatorId !== actorId) return false
    state.events[index] = event
  }
  return saveState(state)
}
function addMoment(eventId, moment, actorId) {
  const event = getEvent(eventId)
  if (!event || !actorId || !event.memberIds.includes(actorId) || moment.authorId !== actorId) return false
  event.moments = event.moments || []
  event.moments.unshift(moment)
  return upsertEvent(event, event.creatorId)
}
function updateMoment(eventId, momentId, updates, actorId) {
  const event = getEvent(eventId)
  if (!event) return false
  const moment = (event.moments || []).find(item => item.id === momentId)
  if (!moment || !actorId || moment.authorId !== actorId) return false
  Object.assign(moment, {
    text: updates.text,
    mood: updates.mood,
    stopId: updates.stopId,
    locationName: updates.locationName,
    images: updates.images
  })
  return upsertEvent(event, event.creatorId)
}
function deleteMoment(eventId, momentId, actorId) {
  const event = getEvent(eventId)
  if (!event) return false
  const moment = (event.moments || []).find(item => item.id === momentId)
  if (!moment || moment.deletedAt || !actorId || moment.authorId !== actorId) return false
  moment.deletedAt = Date.now()
  return upsertEvent(event, event.creatorId)
}
function getCompanions() { return (getState() || {}).companions || [] }
function getMemories() { return (getState() || {}).memories || [] }

function getActiveEventId() {
  return wx.getStorageSync(ACTIVE_EVENT_KEY) || ''
}

function setActiveEventId(eventId) {
  if (eventId) wx.setStorageSync(ACTIVE_EVENT_KEY, eventId)
}

function mutateEvent(eventId, change) {
  const event = getEvent(eventId)
  if (!event) return false
  change(event)
  event.updatedAt = Date.now()
  return upsertEvent(event, event.creatorId)
}

function togglePreparation(eventId, itemId) {
  return mutateEvent(eventId, event => {
    const item = (event.prepItems || []).find(entry => entry.id === itemId)
    if (item) item.completed = !item.completed
  })
}

function increaseAnticipation(eventId) {
  return mutateEvent(eventId, event => {
    event.anticipationCount = Math.min(100, (event.anticipationCount || 0) + 1)
  })
}

function setMemberStatus(eventId, userId, status) {
  const state = getState()
  const event = getEvent(eventId)
  if (!state || !event || !event.memberIds.includes(userId)) return false
  return mutateEvent(eventId, item => {
    item.memberStatuses = item.memberStatuses || []
    const current = item.memberStatuses.find(entry => entry.userId === userId)
    if (current) Object.assign(current, { status, updatedAt: Date.now() })
    else item.memberStatuses.push({ userId, status, updatedAt: Date.now() })
  })
}

function toggleMomentLike(eventId, momentId, userId) {
  const state = getState()
  const event = getEvent(eventId)
  if (!state || !event || !event.memberIds.includes(userId)) return false
  return mutateEvent(eventId, item => {
    const moment = (item.moments || []).find(entry => entry.id === momentId)
    if (!moment || moment.deletedAt) return
    moment.likedBy = moment.likedBy || []
    moment.likedBy = moment.likedBy.includes(userId) ? moment.likedBy.filter(id => id !== userId) : moment.likedBy.concat(userId)
  })
}

function addMomentComment(eventId, momentId, user, text) {
  const event = getEvent(eventId)
  const trimmedText = (text || '').trim()
  if (!event || !user || !event.memberIds.includes(user.id) || !trimmedText) return false
  return mutateEvent(eventId, item => {
    const moment = (item.moments || []).find(entry => entry.id === momentId)
    if (!moment || moment.deletedAt) return
    moment.comments = moment.comments || []
    moment.comments.push({ id: `comment-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, authorId: user.id, authorName: user.name, text: trimmedText, createdAt: Date.now() })
  })
}

function getSettings() {
  return { theme: 'light', ...(wx.getStorageSync(SETTINGS_KEY) || {}) }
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
  if (!eventId || !date) return null
  const moods = wx.getStorageSync(DAILY_MOOD_KEY) || {}
  return moods[`${eventId}:${date}`] || null
}

function saveDailyMood(eventId, date, mood) {
  const allowedMoods = ['开心', '期待', '着急', '忙碌']
  if (!eventId || !date || !allowedMoods.includes(mood)) return false
  const moods = wx.getStorageSync(DAILY_MOOD_KEY) || {}
  moods[`${eventId}:${date}`] = { eventId, date, mood, updatedAt: Date.now() }
  try {
    wx.setStorageSync(DAILY_MOOD_KEY, moods)
    return true
  } catch (error) {
    return false
  }
}

module.exports = { ensureSeedData, getState, saveState, getEvents, getEvent, upsertEvent, addMoment, updateMoment, deleteMoment, getCompanions, getMemories, getDailyMood, saveDailyMood, getActiveEventId, setActiveEventId, togglePreparation, increaseAnticipation, setMemberStatus, toggleMomentLike, addMomentComment, getSettings, saveSettings }
