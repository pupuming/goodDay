const { loadGallery, galleryError, entries } = require('../../utils/cover-gallery')
const invitation = require('../../utils/invitation')
const store = require('../../utils/store')
const date = require('../../utils/date')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')
const { chooseEventPlace, destinationImage } = require('../../utils/places')
const { DEFAULT_CROP, systemCover, coverStyle, coverRevision } = require('../../utils/event-cover')
const privacy = require('../../utils/privacy')
const { renderEmoji, firstGrapheme } = require('../../utils/emoji')
const ai = require('../../utils/ai')
const themeManager = require('../../utils/theme-manager')

const SHOWER_COLORS = ['#D83B68', '#E5648A', '#F29CB7', '#F4B896', '#8E97FA']
function buildHeartShower(members, count = 24) {
  const batch = Date.now()
  return Array.from({ length: count }, (_, index) => ({
    id: `shower-${batch}-${index}`,
    left: 6 + ((index * 19 + (batch % 17)) % 88),
    delay: (index % 8) * 115 + Math.floor(index / 8) * 140,
    duration: 2700 + (index % 5) * 280,
    size: 26 + (index % 5) * 8,
    opacity: (0.64 + (index % 4) * 0.1).toFixed(2),
    drift: ((index % 2 === 0 ? 1 : -1) * (18 + (index % 4) * 12)),
    spin: ((index % 2 === 0 ? 1 : -1) * (20 + (index % 4) * 12)),
    tone: index % SHOWER_COLORS.length
  }))
}

const PENDING_INVITE_KEY = 'shiguang-pending-invite-event'
const ENTRY_MOODS = [
  { label: '开心', emoji: '😊', whisper: '心里亮着小灯' },
  { label: '期待', emoji: '🤩', whisper: '好事正在路上' },
  { label: '平静', emoji: '😌', whisper: '风很轻，心很慢' },
  { label: '疲惫', emoji: '😮‍💨', whisper: '允许自己歇一歇' },
  { label: '低落', emoji: '😔', whisper: '乌云也会散开' },
  { label: '烦躁', emoji: '😣', whisper: '深呼吸，慢半拍' }
]
const MOOD_EMOJI_MAP = Object.fromEntries(ENTRY_MOODS.map(item => [item.label, item.emoji]))
const MONTHS_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
function poeticTimeKicker(now = Date.now()) {
  const d = new Date(now)
  const h = d.getHours()
  const period = h >= 5 && h < 11 ? '清晨微光' : h >= 11 && h < 17 ? '午后晴空' : h >= 17 && h < 21 ? '傍晚晚风' : '深夜微光'
  return `${MONTHS_EN[d.getMonth()]} ${String(d.getDate()).padStart(2, '0')} · ${period}`
}
const PHASE_ORDER = { before: 0, during: 1, after: 2 }
const PHASE_COPY = {
  before: { label: '期待中', chapter: 'NEXT CHAPTER', action: '打开相聚' },
  during: { label: '进行中', chapter: 'HAPPENING NOW', action: '打开相聚' },
  after: { label: '已结束', chapter: 'MEMORY', action: '打开回顾' }
}
const PAGE_EXIT_MS = 180
const PAGE_ENTER_MS = 300

function orderedEvents(now) {
  return store.getMemberEvents().map(event => ({ event, phase: date.phaseFor(event, now) }))
    .sort((left, right) => {
      const phaseOrder = PHASE_ORDER[left.phase] - PHASE_ORDER[right.phase]
      if (phaseOrder) return phaseOrder
      const a = left.event
      const b = right.event
      const timeOrder = left.phase === 'after' ? b.endAt - a.endAt : a.startAt - b.startAt
      return timeOrder || String(a.id).localeCompare(String(b.id))
    })
}

const HEART_POINTS = [
  [17, 84, .82], [32, 88, .9], [49, 86, .78], [66, 89, .88], [82, 84, .8],
  [23, 70, .76], [40, 73, .9], [58, 71, .8], [75, 70, .86],
  [31, 57, .78], [49, 58, .9], [67, 56, .8], [84, 57, .76],
  [40, 44, .82], [58, 43, .78], [75, 45, .82], [52, 30, .74]
]
function anticipationHearts(count, members) {
  const amount = Math.max(0, Math.min(HEART_POINTS.length, Math.round((Number(count) || 0) * HEART_POINTS.length / 100)))
  return HEART_POINTS.slice(0, amount).map(([left, top, scale], index) => ({
    id: `heart-${index}`,
    left,
    top,
    scale,
    rotate: [-14, 10, -5, 14][index % 4],
    color: members[index % Math.max(1, members.length)]?.memberColor || ['#D83B68', '#833AB4', '#F77737'][index % 3]
  }))
}

Page({
  retryInvite: invitation.retry,
  onShareAppMessage: invitation.share,
  data: {
    loadState: 'loading',
    avatarSrc: '', event: {}, eventTitleDisplay: '', hasEvent: false, countdown: {}, eventBuddy: '', eventDate: '', eventPlace: '', eventRange: '', eventRoute: '', groupPosition: '', deckTotal: 0, deckIndex: 0, deckDots: [], hasPreviousGroup: false, hasNextGroup: false, groupMotion: '', groupChanging: false, groupRefreshing: false,
    cardDragging: false, cardDragStyle: '', backCard1Style: '', backCard2Style: '',
    monthLabel: '', approachOffset: 0, memberAvatars: [], memberNames: '', eventPhase: 'before', todayMood: '', todayMoodDisplay: '未记录',
    lastSeenLabel: '新的故事，从这次开始', topInset: 70, menuTop: 48, menuHeight: 32, headerRightInset: 108, hasOwnDailyMood: false, entryVisible: false, entryClosing: false, entryTimeKicker: poeticTimeKicker(), entrySaving: false, entryError: '', entryMoods: ENTRY_MOODS,
    selectedEntryMood: '', entryMoodShared: true, themeClass: '', skin: 'default', skinMeta: themeManager.getSkinMeta('default'), skins: themeManager.SKINS, isDark: false, skinSheetOpen: false, groupQuest: null, groupQuestBusy: false, prepCompleted: 0, prepTotal: 0,
    countdownProgress: 0, dateStamp: '', heroImage: '/assets/travel/travel-hero.jpg', ownStatus: '', anticipationHearts: [], displayAnticipation: 0, jarColors: [], companionLayout: 'two', pattedMemberId: '', patSpeechMemberId: '', patSpeechText: '', selfSpeechText: '', selfSpeechMode: '', noteFlying: false, dialogueActive: false, stringPlucked: false, patActive: false, patNotice: '', flyingHeart: null, heartOffset: 0, heartX: 0, heartY: 0, jarRotateX: 0, jarRotateY: 0, jarTiltZ: 0, jarPouring: false, showerHearts: [], sensorOffset: 0, sensorOffsetY: 0, jarDragging: false,
    buddyStatus: '', coverEditorOpen: false, coverSaving: false, coverDraftSrc: '',
    coverThumbs: [], coverIndex: 0, coverZoom: 1, coverX: 50, coverY: 50, statusEditorOpen: false, statusEditMode: false, statusDraft: '', statusLength: 0, statusError: '', statusSaving: false, statusKeyboardHeight: 0,
    statusPresets: ['很幸福', '期待见面', '今天也在想你', '准备出发啦', '忙里偷闲中', '保持好心情'],
    createModalOpen: false, createKeyboardHeight: 0, createTitle: '', createStartDate: '', createEndDate: '', createDateError: '', createPlace: null, choosingPlace: false, creating: false,
    inviteModalOpen: false, inviteEvent: {}, inviteMembers: [], inviteMemberCount: 1, inviteFull: false, shareCode: '',
    moodNoteOpen: false, moodNoteLoading: false, moodNote: null, moodNoteSent: false, moodNoteSending: false, moodNoteFace: 'daily',
    chemistryLoading: false, chemistryNote: null, chemistryError: '',
    inboxNote: null, inboxChemistryReady: false,
    bottleCardOpen: false, bottleCardLoading: false, bottleCard: null, bottleAlbumOpen: false, bottleAlbum: [], bottleAlbumIndex: 0, bottleArtLoadingId: '', bottleArtFailedMap: {}
  },
  onLoad() { this.updateHeaderMetrics() },
  onResize() { this.updateHeaderMetrics() },
  updateHeaderMetrics() {
    let menu
    let winWidth = 375
    try { menu = wx.getMenuButtonBoundingClientRect?.() } catch (_) {}
    try {
      const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync?.()
      if (info?.windowWidth > 0) winWidth = info.windowWidth
    } catch (_) {}
    const menuTop = menu?.top > 0 ? menu.top : system.topInset()
    const menuHeight = menu?.height > 0 ? menu.height : 32
    const headerRightInset = menu?.left > 0 ? Math.max(96, Math.round(winWidth - menu.left + 12)) : 108
    this.setData({ topInset: system.contentTopInset(), menuTop, menuHeight, headerRightInset })
  },
  onReady() {
    if (this.data.loadState === 'loading') this.getTabBar()?.setCovered(true)
    else this.syncTabBarCover()
  },
  async onPullDownRefresh() {
    this.closeStatusEditor()
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },
  async onShow() {
    this.coverHidden = false
    if (this.gallery?.retry) this.gallery = null
    const refresh = {}
    this.homeRefresh = refresh
    this.stopTimer()
    this.cancelGroupChange({ groupRefreshing: true })
    this.invitationRequest = null
    this.homeInviteKey = ''
    if (this.data.loadState === 'error') this.setData({ loadState: 'loading' })
    const synced = await store.refresh()
    const stack = getCurrentPages()
    if (this.homeRefresh !== refresh || stack[stack.length - 1] !== this) return
    this.setData({ groupRefreshing: false })
    if (!synced) {
      this.setData({ loadState: 'error', signedOut: !!getApp().globalData.signedOut, accountDeleted: !!getApp().globalData.accountDeleted, statusEditorOpen: false, statusKeyboardHeight: 0 })
      this.closeTodayMood()
      this.stopTimer()
      return
    }

    this.applyTheme()
    store.showAvatar(this)
    const active = store.getActiveEventId()
    const sameAccount = this.data.currentUserId === store.getState()?.user?.id
    const externalSelection = sameAccount && active !== this.lastHomeActiveId ? active : ''
    this.load(externalSelection)
    if (this.data.inviteModalOpen) {
      if (this.data.inviteEvent.id !== this.data.event.id) this.hideInviteOverlay()
      else this.refreshInviteOverlay()
    }
    this.getTabBar()?.setSelected(0)
    this.resolveEntry()
    this.setData({ loadState: 'ready' })
    this.syncTabBarCover()
  },
  resumeAccount() {
    const app = getApp()
    app.globalData.signedOut = false
    app.globalData.accountDeleted = false
    app.accountRequest = null
    this.setData({ signedOut: false, accountDeleted: false, loadState: 'loading' })
    this.onShow()
  },
  resolveEntry() {
    const app = getApp()
    const addAction = app.globalData.pendingAddAction
    if (addAction?.type === 'event') {
      app.globalData.pendingAddAction = null
      this.handleAddAction(addAction)
      return
    }
    const pendingInviteEventId = wx.getStorageSync(PENDING_INVITE_KEY)
    if (pendingInviteEventId) {
      wx.removeStorageSync(PENDING_INVITE_KEY)
      this.closeTodayMood()
      if (store.getMemberEvent(pendingInviteEventId)) {
        store.setActiveEventId(pendingInviteEventId)
        if (this.data.event.id !== pendingInviteEventId) this.load(pendingInviteEventId)
        this.openInviteOverlay(pendingInviteEventId, this.createReturnTab)
        this.createReturnTab = ''
        return
      }
    }
    const now = Date.now()
    const today = date.localDay(now)
    const context = this.moodEntry
    const sameEntry = context?.userId === store.getState()?.user?.id && context?.day === today
    if (context && !sameEntry) this.closeTodayMood()
    if (this.data.createModalOpen || this.data.inviteModalOpen ||
        this.data.statusEditorOpen || this.data.coverEditorOpen) return
    if (store.isDailyMoodPromptComplete(today)) {
      if (sameEntry && context.automatic && !this.data.entrySaving) this.closeTodayMood()
      return
    }
    if (!sameEntry) this.openTodayMood(true, now)
  },
  syncTabBarCover() {
    this.getTabBar()?.setCovered(this.data.coverEditorOpen || this.data.createModalOpen ||
      this.data.inviteModalOpen || this.data.entryVisible || this.data.statusEditorOpen ||
      this.data.skinSheetOpen || this.data.moodNoteOpen || this.data.bottleCardOpen || this.data.bottleAlbumOpen)
  },
  onHide() { this.coverHidden = true;
    this.homeRefresh = null
    this.invitationRequest = null
    this.cancelGroupChange({ groupRefreshing: false })
    this.stopTimer()
    this.stopAnticipationMotion()
    this.stopAvatarRituals()
    clearTimeout(this.bottleRevealTimer)
    this.rainPlaying = false
  },
  onUnload() { this.onHide() },
  applyTheme() {
    const applied = themeManager.applyPageTheme(this)
    this.setData({
      themeClass: applied.themeClass,
      skin: applied.skin,
      skinMeta: applied.meta,
      isDark: applied.dark
    })
  },
  openSkinSheet() {
    this.setData({ skinSheetOpen: true })
    this.syncTabBarCover()
  },
  closeSkinSheet() {
    this.setData({ skinSheetOpen: false })
    this.syncTabBarCover()
  },
  chooseSkin(event) {
    const nextSkin = event.currentTarget.dataset.skin
    const res = themeManager.setSkin(nextSkin)
    if (!res.ok) {
      wx.showToast({ title: '皮肤切换失败', icon: 'none' })
      return
    }
    this.applyTheme()
    this.closeSkinSheet()
    wx.showToast({ title: `已切换「${themeManager.getSkinMeta(res.skin).name}」`, icon: 'none' })
  },
  load(eventId, motion = '') {
    this.stopTimer()
    const now = Date.now()
    const groups = orderedEvents(now)
    const events = groups.map(group => group.event)
    const state = store.getState()
    const userId = state?.user?.id || ''
    const previousId = this.data.currentUserId === userId ? this.data.event.id : ''
    const selected = groups.find(group => group.event.id === (eventId || previousId)) || groups[0]
    const today = date.localDay(now)
    const ownMoodToday = state?.user?.dailyMoodDate === today ? state.user.dailyMood || '' : ''
    if (!selected) {
      this.invitationRequest = null
      this.homeInviteKey = ''
      this.gallery = null
      this.coverEdit = null
      this.lastHomeActiveId = ''
      this.setData({
        hasEvent: false, event: {}, eventTitleDisplay: '', currentUserId: userId, memberAvatars: [], groupPosition: '', deckTotal: 0, deckIndex: 0, deckDots: [],
        todayMood: ownMoodToday, todayMoodDisplay: ownMoodToday || '未记录', hasOwnDailyMood: Boolean(ownMoodToday),
        hasPreviousGroup: false, hasNextGroup: false, canInvite: false, shareCode: '',
        statusEditorOpen: false, statusKeyboardHeight: 0, coverEditorOpen: false, coverSaving: false,
        monthLabel: date.businessDateLabel().split('月')[0] + '月'
      })
      store.showAvatars?.(this, [])
      this.timer = setTimeout(() => {
        this.load()
        this.resolveEntry()
      }, 60000 - (now % 60000))
      return
    }
    const { event: current, phase: eventPhase } = selected
    const groupIndex = groups.indexOf(selected)
    if (store.getActiveEventId() !== current.id) {
      try { store.setActiveEventId(current.id) } catch (_) { /* 当前页仍可使用事件 ID 打开详情 */ }
    }
    this.lastHomeActiveId = current.id
    const sameEvent = current.id === previousId
    if (!sameEvent) this.coverEdit = null
    const countdown = date.countdown(current.startAt, now)
    const upcomingBuddy = (state.companions || []).find(item => current.memberIds.includes(item.id))
    const duration = Math.max(1, current.startAt - (current.createdAt || current.startAt))
    const progress = Math.max(0, Math.min(1, (Date.now() - (current.createdAt || current.startAt)) / duration))
    const approachOffset = Math.round(progress * 250)
    const memberStatuses = current.memberStatuses || []
    const statusOf = userId => memberStatuses.find(item => item.userId === userId)?.status?.trim() || ''
    const moodDay = date.localDay(now)
    const dailyMoods = current.dailyMoods || []
    const ownMood = state.user.dailyMoodDate === moodDay ? state.user.dailyMood || '' :
      dailyMoods.find(mood => mood.userId === state.user.id && mood.date === moodDay)?.mood || ''
    const memberAvatars = store.getEventMembers(current).slice(0, store.MAX_EVENT_MEMBERS).map(item => {
      const name = renderEmoji(item.name || '')
      const isSelf = item.id === state.user.id
      const memberMood = isSelf ? ownMood : (dailyMoods.find(mood => mood.userId === item.id)?.mood || '')
      return {
        ...item,
        name,
        initial: firstGrapheme(name, '友'),
        status: renderEmoji(statusOf(item.id)),
        isSelf,
        dailyMood: isSelf ? '' : memberMood,
        moodEmoji: MOOD_EMOJI_MAP[memberMood] || ''
      }
    })
    const companionLayout = memberAvatars.length <= 1 ? 'one' : memberAvatars.length === 2 ? 'two' : memberAvatars.length === 3 ? 'three' : memberAvatars.length === 4 ? 'four' : 'many'
    const displayAnticipation = Math.max(0, Math.min(100, Number(current.anticipationCount) || 0))
    const jarColors = memberAvatars.map(m => m.memberColor).filter(Boolean).concat(SHOWER_COLORS)
    const defaultPatNotice = displayAnticipation >= 100
      ? '心愿瓶满啦 · 轻点瓶身降下心心雨'
      : memberAvatars.length > 1
        ? '轻点头像拍一拍 · 为心愿瓶攒满心意'
        : '邀请搭子一起拍一拍 · 攒满心愿瓶'
    const memberNames = memberAvatars.map(item => item.name).join('、')
    const lastEvent = events.filter(item => item.id !== current.id && item.endAt <= Date.now() && item.memberIds.some(id => id !== state.user.id && current.memberIds.includes(id))).sort((left, right) => right.endAt - left.endAt)[0]
    const lastSeenLabel = lastEvent ? `上次相聚 · ${Math.max(0, Math.floor((Date.now() - lastEvent.endAt) / 86400000))}天前` : '新的故事，从这次开始'
    const prepItems = current.prepItems || []
    const prepCompleted = prepItems.filter(item => item.completed).length
    const ownStatus = statusOf(state.user.id)
    const buddyStatus = statusOf(upcomingBuddy?.id)
    const countdownProgress = Math.round(progress * 100)
    const inviteKey = JSON.stringify([userId, current.id, current.inviteVersion, current.creatorId, current.memberIds, eventPhase])
    const inviteChanged = this.homeInviteKey !== inviteKey
    if (inviteChanged) this.invitationRequest = null
    const renderedRoute = (current.stops || []).map(stop => renderEmoji(stop.name)).join(' · ')
    this.setData({
      ...(inviteChanged ? { canInvite: false, shareCode: '', shareFailed: false } : {}),
      ...(!sameEvent ? { coverEditorOpen: false, coverSaving: false, statusEditorOpen: false, statusKeyboardHeight: 0 } : {}),
      groupMotion: motion, hasPreviousGroup: groupIndex > 0, hasNextGroup: groupIndex < groups.length - 1,
      deckTotal: events.length, deckIndex: groupIndex, deckDots: events.map((_, idx) => idx === groupIndex),
      cardDragging: false, cardDragStyle: '', backCard1Style: '', backCard2Style: '',
      phaseCopy: PHASE_COPY[eventPhase],
      event: { ...current, moments: [] }, eventTitleDisplay: renderEmoji(current.subtitle && current.subtitle !== current.title ? current.subtitle : current.title || ''),
      hasEvent: true, countdown, eventPhase, approachOffset, memberAvatars, memberNames, groupPosition: `${groupIndex + 1} / ${events.length}`,
      eventDate: date.formatDate(current.startAt, { year: true }), eventPlace: renderEmoji(current.stops?.[0]?.name || '地点待定'),
      eventRange: `${date.formatDate(current.startAt, { year: true })} — ${date.formatDate(current.endAt, { year: true })}`, eventRoute: renderedRoute,
      eventBuddy: memberAvatars.slice(1).map(item => item.name).join('、') || '大家', lastSeenLabel, monthLabel: date.businessDateLabel().split('月')[0] + '月', prepItems,
      prepCompleted, prepTotal: prepItems.length, countdownProgress, dateStamp: date.businessTime(Date.now()),
      todayMood: ownMood, todayMoodDisplay: ownMood || '未记录',
      hasOwnDailyMood: Boolean(ownMood), ownStatus, buddyStatus, currentUserId: state.user.id,
      companionLayout, displayAnticipation, jarColors,
      ...(!sameEvent || !this.data.patActive ? { patNotice: defaultPatNotice } : {}),
      anticipationHearts: anticipationHearts(current.anticipationCount, memberAvatars), heartOffset: this.data.heartOffset || 0,
      entryTimeKicker: poeticTimeKicker(now),
      canEditCover: current.memberIds.includes(state.user.id),
      customCoverVersion: current.customCoverVersion || ''
    })
    loadGallery(this, current)
    this.showMemberAvatars()
    if (inviteChanged) {
      this.homeInviteKey = inviteKey
      invitation.prepare(this, current.id)
    }
    this.syncHomeAI(current.id, today)
    this.syncTabBarCover()
    const nextBoundary = events.reduce((next, event) => {
      const boundary = event.startAt > now ? event.startAt : event.endAt
      return boundary > now ? Math.min(next, boundary) : next
    }, now + 60000)
    this.timer = setTimeout(() => {
      if (!this.data.groupRefreshing) {
        this.load(undefined, this.data.groupMotion)
        this.resolveEntry()
      }
    }, nextBoundary - now)
  },
  onHeroImageError: galleryError,
  onCoverSelected(e) { this.selectedCover = e.detail },
  editTodayMood() {
    if (!this.data.groupRefreshing) this.openTodayMood(false)
  },
  openTodayMood(automatic, now = Date.now()) {
    if (this.data.entrySaving || this.data.groupChanging) return
    const day = date.localDay(now)
    const userId = store.getState()?.user?.id
    const eventId = this.data.event?.id || ''
    this.moodEntry = { eventId, day, userId, automatic: automatic === true }
    const user = store.getState()?.user
    this.setData({
      entryVisible: true, entryError: '',
      selectedEntryMood: user?.dailyMoodDate === day ? user.dailyMood || '' : '',
      entryMoodShared: user?.dailyMoodDate === day ? user.dailyMoodShared !== false : true
    })
    this.syncTabBarCover()
  },
  closeTodayMood() {
    this.moodEntry = null
    this.setData({ entryVisible: false, entrySaving: false, entryError: '', selectedEntryMood: '', entryMoodShared: true })
    this.syncTabBarCover()
  },
  removeEntryMood() { return this.submitEntryMood('remove') },
  selectEntryMood(event) { return this.submitEntryMood('save', event.currentTarget.dataset.mood) },
  toggleEntryMoodSharing() {
    if (this.data.entrySaving) return
    this.setData({ entryMoodShared: !this.data.entryMoodShared })
  },
  skipEntry() { return this.submitEntryMood('skip') },
  async submitEntryMood(action, mood) {
    const entry = this.moodEntry
    if (!entry || this.data.entrySaving) return
    if (entry.day !== date.localDay()) {
      this.closeTodayMood()
      this.resolveEntry()
      return
    }
    const timezoneOffset = new Date().getTimezoneOffset()
    this.setData({ entrySaving: true, entryError: '', ...(action === 'save' ? { selectedEntryMood: mood } : {}) })
    let saved
    try {
      if (action === 'skip') saved = await store.completeDailyMoodPrompt(entry.day, timezoneOffset)
      else if (action === 'remove') saved = await store.removeDailyMood(entry.day, timezoneOffset)
      else saved = await store.saveDailyMood(entry.day, mood, timezoneOffset, this.data.entryMoodShared)
    } catch (_) { /* 可以在当前提示内重试 */ }
    if (this.moodEntry !== entry) return
    if (entry.userId !== store.getState()?.user?.id) {
      this.closeTodayMood()
      if (getCurrentPages().slice(-1)[0] === this) await this.onShow()
      return
    }
    if (!saved) {
      this.setData({ entrySaving: false, entryError: '暂时无法保存，请重试。' })
      return
    }
    if (action === 'remove') {
      this.setData({ entrySaving: false, selectedEntryMood: '', todayMood: '', todayMoodDisplay: '未记录', hasOwnDailyMood: false })
    }
    else this.closeTodayMood()
    if (action === 'save') {
      this.setData({ todayMood: mood, todayMoodDisplay: mood, hasOwnDailyMood: true })
      if (getCurrentPages().slice(-1)[0] === this) {
        this.load()
        this.openMoodNoteCard(mood, entry.day, this.data.entryMoodShared)
      }
    } else if (action === 'remove' && getCurrentPages().slice(-1)[0] === this) this.load()
  },
  resolveMemberDisplayName(memberId, fallbackName = '') {
    const members = this.data.memberAvatars?.length
      ? this.data.memberAvatars
      : (this.data.event?.id ? store.getEventMembers(this.data.event) : [])
    const matched = (memberId && members.find(item => item.id === memberId))
      || (!memberId && members.find(item => !item.isSelf))
    return matched?.name || fallbackName || '搭子'
  },
  syncHomeAI(eventId, day) {
    if (!eventId) return
    const token = `${eventId}:${day}`
    if (this.homeAISyncedKey === token) return
    this.homeAISyncedKey = token
    ai.preloadPatEchoes(eventId)
    ai.checkInboxNote({ eventId, day }).then(res => {
      if (!res.ok || this.data.event?.id !== eventId) return
      const rawInbox = res.data?.inboxNote || null
      const inboxNote = rawInbox ? {
        ...rawInbox,
        fromName: this.resolveMemberDisplayName(rawInbox.fromUserId, rawInbox.fromName)
      } : null
      this.setData({
        inboxNote,
        inboxChemistryReady: Boolean(res.data?.chemistryAvailable)
      })
    })
    ai.getBottleAlbum(eventId).then(res => {
      if (!res.ok || this.data.event?.id !== eventId) return
      const album = Array.isArray(res.data?.album) ? res.data.album : []
      this.setData({ bottleAlbum: album })
      this.ensureBottleAlbumArt(eventId, album)
    })
    ai.getGroupQuest(eventId, day).then(res => {
      if (!res.ok || this.data.event?.id !== eventId) return
      this.setData({ groupQuest: res.data?.quest || null })
    })
    ai.consumeEasterEggs({ eventId }).then(res => {
      if (!res.ok || !res.data?.egg || this.data.event?.id !== eventId) return
      const egg = res.data.egg
      const fromName = this.resolveMemberDisplayName(egg.fromUserId, egg.fromName)
      setTimeout(() => {
        if (getCurrentPages().slice(-1)[0] !== this || this.data.entryVisible) return
        this.playHomeEasterEgg({ ...egg, fromName, isRemote: true })
      }, 420)
    })
  },
  playHomeEasterEgg(egg) {
    if (!egg) return
    const payload = {
      ...egg,
      members: (this.data.memberAvatars || []).map(m => ({
        id: m.id,
        name: m.name,
        initial: m.initial,
        avatarUrl: this.data.profileAvatars?.['u' + m.id] || ''
      }))
    }
    if (this.getTabBar()?.playEasterEgg?.(payload)) return
    this.selectComponent?.('#home-egg-stage')?.play?.(payload)
  },
  onGroupQuestUpdated(detail = {}) {
    if (detail.quest) this.setData({ groupQuest: detail.quest })
    if (detail.rewardUnlocked && this.data.event?.id) {
      const nextPercent = Math.min(100, (Number(this.data.displayAnticipation) || 0) + 15)
      this.getJarComponent()?.dropHeart('#D83B68')
      this.setData({ displayAnticipation: nextPercent })
      store.increaseAnticipation(this.data.event.id, 10).catch(() => {})
    }
  },
  async completeHomeGroupQuest() {
    const quest = this.data.groupQuest
    const eventId = this.data.event?.id
    if (!quest || !eventId || this.data.groupQuestBusy) return
    if (quest.mineCompleted) {
      wx.showToast({ title: `${quest.title} · 已打卡 ${quest.completedCount}/${quest.targetCount} 人`, icon: 'none' })
      return
    }
    this.setData({ groupQuestBusy: true })
    try {
      const res = await ai.completeGroupQuest(eventId)
      if (!res.ok || !res.data?.quest) {
        wx.showToast({ title: res.error || '打卡失败，请重试', icon: 'none' })
        return
      }
      this.onGroupQuestUpdated({ quest: res.data.quest, rewardUnlocked: res.data.rewardUnlocked })
      wx.showToast({ title: res.data.rewardUnlocked ? res.data.quest.rewardText : '打卡成功，快叫其他搭子一起接力！', icon: 'none' })
    } finally {
      this.setData({ groupQuestBusy: false })
    }
  },
  async openMoodNoteCard(mood, day = date.localDay(), shared = true) {
    if (typeof wx === 'undefined' || !wx.cloud?.callFunction) return
    const eventId = this.data.event?.id || ''
    const reqId = (this.moodNoteReqId || 0) + 1
    this.moodNoteReqId = reqId
    this.setData({
      moodNoteOpen: true,
      moodNoteLoading: true,
      moodNote: { mood, day, noteCode: 'NO.···', text: '', keyword: mood },
      moodNoteSent: false,
      moodNoteSending: false,
      moodNoteFace: 'daily',
      chemistryNote: null,
      chemistryLoading: false,
      chemistryError: ''
    })
    this.syncTabBarCover()
    const res = await ai.getMoodNote({ mood, eventId, shared, day })
    if (this.moodNoteReqId !== reqId) return
    if (!res.ok || !res.data?.text) {
      this.closeMoodNoteCard()
      return
    }
    const partner = res.data.primaryPartner
      ? { ...res.data.primaryPartner, name: this.resolveMemberDisplayName(res.data.primaryPartner.id, res.data.primaryPartner.name) }
      : null
    this.setData({
      moodNoteLoading: false,
      moodNote: { ...res.data, primaryPartner: partner },
      inboxChemistryReady: Boolean(res.data.chemistryAvailable || this.data.inboxChemistryReady)
    })
  },
  closeMoodNoteCard() {
    this.moodNoteReqId = (this.moodNoteReqId || 0) + 1
    this.setData({ moodNoteOpen: false, moodNoteLoading: false, moodNoteFace: 'daily', chemistryError: '' })
    this.syncTabBarCover()
  },
  acceptMoodNoteCard() {
    const face = this.data.moodNoteFace
    const text = face === 'chemistry'
      ? (this.data.chemistryNote?.text || '')
      : (this.data.moodNote?.text || '')
    const eventId = this.data.event?.id || this.data.moodNote?.eventId || ''
    this.closeMoodNoteCard()
    if (text && this.data.hasEvent) {
      this.reciteOnSelfAvatar(text, eventId)
    }
  },
  stopAvatarRituals() {
    this.reciteSeq = (this.reciteSeq || 0) + 1
    clearTimeout(this.reciteTimer)
    clearTimeout(this.dialogueArriveTimer)
    clearTimeout(this.dialogueEndTimer)
    clearTimeout(this.patResetTimer)
    clearTimeout(this.patSpeechTimer)
    try { this.homeAudio?.stop(); this.homeAudio?.destroy() } catch (_) {}
    this.homeAudio = null
    if (this.data.selfSpeechText || this.data.noteFlying || this.data.dialogueActive) {
      this.setData({ selfSpeechText: '', selfSpeechMode: '', noteFlying: false, dialogueActive: false })
    }
  },
  async reciteOnSelfAvatar(text, eventId) {
    this.stopAvatarRituals()
    const seq = (this.reciteSeq || 0) + 1
    this.reciteSeq = seq
    const selfMember = (this.data.memberAvatars || []).find(item => item.isSelf) || this.data.memberAvatars?.[0]
    const cleanText = String(text || '').trim()
    if (!cleanText) return
    this.setData({
      selfSpeechText: cleanText,
      selfSpeechMode: 'recite',
      pattedMemberId: selfMember?.id || ''
    })
    this.patResetTimer = setTimeout(() => {
      if (this.reciteSeq === seq) this.setData({ pattedMemberId: '' })
    }, 820)
    const scheduleClear = delay => {
      clearTimeout(this.reciteTimer)
      this.reciteTimer = setTimeout(() => {
        if (this.reciteSeq !== seq) return
        this.setData({ selfSpeechText: '', selfSpeechMode: '' })
      }, delay)
    }
    scheduleClear(4800)
    if (!eventId || typeof wx === 'undefined' || !wx.cloud?.callFunction) return
    try {
      const res = await ai.getRecapVoice({ eventId, text: cleanText, voiceKey: 'warm_female' })
      if (this.reciteSeq !== seq || !res.ok) return
      const src = await ai.resolvePlayableAudioSrc(res.data)
      if (this.reciteSeq !== seq || !src || typeof wx.createInnerAudioContext !== 'function') return
      const audio = wx.createInnerAudioContext()
      audio.src = src
      const finish = () => {
        if (this.reciteSeq !== seq) return
        scheduleClear(420)
      }
      audio.onPlay(() => {
        if (this.reciteSeq !== seq) return
        const ms = Number(res.data?.durationMs) || 6500
        scheduleClear(Math.min(18000, ms + 1600))
      })
      audio.onEnded(finish)
      audio.onError(finish)
      this.homeAudio = audio
      audio.play()
    } catch (_) {}
  },
  playNoteDialogue(text, partnerId, partnerName) {
    this.stopAvatarRituals()
    const seq = (this.reciteSeq || 0) + 1
    this.reciteSeq = seq
    const members = this.data.memberAvatars || []
    const selfMember = members.find(item => item.isSelf) || members[0]
    const partner = members.find(item => item.id === partnerId) || members.find(item => !item.isSelf)
    const cleanText = String(text || '').trim()
    const replies = ['收到你的 gooddays 签啦 ✦', '嗯，这就好好收进心里', '我也正好在想你呢']
    const replyText = replies[seq % replies.length]
    this.setData({
      selfSpeechText: cleanText || `送给${partnerName || '你'}一句今日签`,
      selfSpeechMode: 'send',
      pattedMemberId: selfMember?.id || '',
      noteFlying: Boolean(partner),
      dialogueActive: true
    })
    this.dialogueArriveTimer = setTimeout(() => {
      if (this.reciteSeq !== seq) return
      this.getStringComponent()?.pluckOnce(-16)
      this.setData({
        noteFlying: false,
        pattedMemberId: partner?.id || '',
        patSpeechMemberId: partner?.id || '',
        patSpeechText: partner ? replyText : ''
      })
      this.patResetTimer = setTimeout(() => {
        if (this.reciteSeq === seq) this.setData({ pattedMemberId: '' })
      }, 900)
    }, 680)
    this.dialogueEndTimer = setTimeout(() => {
      if (this.reciteSeq !== seq) return
      this.setData({
        selfSpeechText: '',
        selfSpeechMode: '',
        noteFlying: false,
        dialogueActive: false,
        patSpeechMemberId: '',
        patSpeechText: ''
      })
    }, 3600)
  },
  async sendMoodNoteToPartner() {
    const note = this.data.moodNote
    const eventId = this.data.event?.id || note?.eventId || ''
    if (!note?.text || !eventId || this.data.moodNoteSent || this.data.moodNoteSending) return
    this.setData({ moodNoteSending: true })
    const res = await ai.sendMoodNote({
      eventId,
      toUserId: note.primaryPartner?.id || '',
      text: note.text,
      mood: note.mood || this.data.todayMood || '',
      noteCode: note.noteCode || ''
    })
    if (!res.ok) {
      this.setData({ moodNoteSending: false })
      wx.showToast({ title: res.error || '寄出失败，稍后再试', icon: 'none' })
      return
    }
    const partnerId = note.primaryPartner?.id || res.data?.toUserId || ''
    const partnerName = this.resolveMemberDisplayName(partnerId, note.primaryPartner?.name || res.data?.toName || '搭子')
    const sentText = note.text
    this.setData({ moodNoteSending: false, moodNoteSent: true })
    this.closeMoodNoteCard()
    this.playNoteDialogue(sentText, partnerId, partnerName)
  },
  async openChemistryFace() {
    const eventId = this.data.event?.id || this.data.moodNote?.eventId || ''
    if (!eventId) return
    if (!this.data.moodNoteOpen) {
      this.setData({ moodNoteOpen: true, moodNoteLoading: false, moodNoteFace: 'chemistry', chemistryError: '' })
      this.syncTabBarCover()
    } else {
      this.setData({ moodNoteFace: 'chemistry', chemistryError: '' })
    }
    if (this.data.chemistryNote?.text) return
    this.setData({ chemistryLoading: true })
    const res = await ai.getChemistryNote({
      eventId,
      selfMood: this.data.todayMood || this.data.moodNote?.mood || '',
      day: date.localDay()
    })
    if (!res.ok || !res.data?.text) {
      this.setData({ chemistryLoading: false, chemistryError: res.error || '暂时无法解锁双人化学反应' })
      return
    }
    this.setData({ chemistryLoading: false, chemistryNote: res.data, chemistryError: '' })
  },
  showDailyNoteFace() {
    if (this.data.moodNote?.text) this.setData({ moodNoteFace: 'daily' })
    else this.closeMoodNoteCard()
  },
  openInboxNoteBanner() {
    const inbox = this.data.inboxNote
    if (!inbox?.text) return
    this.setData({
      moodNoteOpen: true,
      moodNoteLoading: false,
      moodNoteFace: 'inbox',
      moodNote: {
        ...inbox,
        fromInbox: true
      }
    })
    this.syncTabBarCover()
  },
  async revealBottleCard(forceNew = false) {
    const eventId = this.data.event?.id || ''
    if (!eventId || typeof wx === 'undefined' || !wx.cloud?.callFunction) return
    const reqId = (this.bottleReqId || 0) + 1
    this.bottleReqId = reqId
    this.setData({ bottleCardOpen: true, bottleCardLoading: true })
    this.syncTabBarCover()
    const res = await ai.getBottleCard({ eventId, forceNew })
    if (this.bottleReqId !== reqId) return
    if (!res.ok || !res.data?.card) {
      this.setData({ bottleCardOpen: false, bottleCardLoading: false })
      this.syncTabBarCover()
      if (forceNew) wx.showToast({ title: res.error || '纪念签生成失败', icon: 'none' })
      return
    }
    const album = Array.isArray(res.data.album) ? res.data.album : this.data.bottleAlbum
    this.setData({
      bottleCardLoading: false,
      bottleCard: res.data.card,
      bottleAlbum: album
    })
    if (!res.data.card.imageUrl) {
      this.ensureBottleAlbumArt(eventId, [res.data.card, ...album.filter(item => item.id !== res.data.card.id)])
    }
  },
  async ensureBottleAlbumArt(eventId, album = this.data.bottleAlbum) {
    if (!eventId || !Array.isArray(album) || !album.length) return
    if (typeof wx === 'undefined' || !wx.cloud?.callFunction) return
    if (this.bottleArtAutoRunning) return
    this.autoArtAttempted = this.autoArtAttempted || new Set()
    const pending = album.filter(item => item?.id && !item.imageUrl && !this.autoArtAttempted.has(`${eventId}:${item.id}`))
    if (!pending.length) return
    this.bottleArtAutoRunning = true
    try {
      for (const item of pending) {
        if (this.data.event?.id !== eventId) break
        const key = `${eventId}:${item.id}`
        if (this.autoArtAttempted.has(key)) continue
        this.autoArtAttempted.add(key)
        await this.generateBottleArtFor(item.id, false)
      }
    } finally {
      this.bottleArtAutoRunning = false
    }
  },
  async generateBottleArtFor(cardId, forceRefresh = false) {
    const eventId = this.data.event?.id || ''
    if (!eventId || !cardId) return
    if (this.data.bottleArtLoadingId && this.data.bottleArtLoadingId !== cardId) return
    if (typeof wx === 'undefined' || !wx.cloud?.callFunction) return
    this.setData({
      bottleArtLoadingId: cardId,
      [`bottleArtFailedMap.${cardId}`]: false
    })
    const res = await ai.getBottleArt({ eventId, cardId, forceRefresh })
    if (this.data.event?.id !== eventId) {
      this.setData({ bottleArtLoadingId: '' })
      return
    }
    if (!res.ok || !res.data?.card) {
      this.setData({
        bottleArtLoadingId: '',
        [`bottleArtFailedMap.${cardId}`]: true
      })
      if (forceRefresh) wx.showToast({ title: res.error || '插画绘制失败，请稍后重试', icon: 'none' })
      return
    }
    const updatedCard = res.data.card
    const nextAlbum = Array.isArray(res.data.album) ? res.data.album : this.data.bottleAlbum
    const patch = {
      bottleArtLoadingId: '',
      bottleAlbum: nextAlbum,
      [`bottleArtFailedMap.${cardId}`]: false
    }
    if (this.data.bottleCard?.id === updatedCard.id) {
      patch.bottleCard = updatedCard
    }
    this.setData(patch)
  },
  onGenerateCardArt(event) {
    const cardId = event.currentTarget.dataset.id || this.data.bottleCard?.id || this.data.bottleAlbum[this.data.bottleAlbumIndex]?.id
    const force = event.currentTarget.dataset.force === '1'
    if (cardId) this.generateBottleArtFor(cardId, force)
  },
  previewBottleArt(event) {
    const src = event.currentTarget.dataset.src
    if (!src) return
    const urls = (this.data.bottleAlbum || []).map(item => item.imageUrl).filter(Boolean)
    if (!urls.includes(src)) urls.unshift(src)
    wx.previewImage({ current: src, urls })
  },
  onBottleAlbumChange(event) {
    const idx = Number(event.detail.current) || 0
    this.setData({ bottleAlbumIndex: idx })
    const current = this.data.bottleAlbum[idx]
    if (current && !current.imageUrl && this.data.event?.id) {
      this.ensureBottleAlbumArt(this.data.event.id, [current, ...this.data.bottleAlbum])
    }
  },
  refreshBottleCard() {
    if (!this.data.bottleCardLoading) this.revealBottleCard(true)
  },
  closeBottleCard() {
    this.bottleReqId = (this.bottleReqId || 0) + 1
    this.setData({ bottleCardOpen: false, bottleCardLoading: false })
    this.syncTabBarCover()
  },
  openBottleAlbum() {
    if (!this.data.bottleAlbum.length) return
    this.setData({ bottleAlbumOpen: true, bottleAlbumIndex: 0 })
    this.syncTabBarCover()
    if (this.data.event?.id) this.ensureBottleAlbumArt(this.data.event.id, this.data.bottleAlbum)
  },
  closeBottleAlbum() {
    this.setData({ bottleAlbumOpen: false })
    this.syncTabBarCover()
  },
  handleAddAction(action) {
    if (action.type !== 'event') return
    this.closeTodayMood()
    this.setData({ inviteModalOpen: false })
    this.createEvent(action.returnTab)
  },
  openCreateFromEmpty() { this.createEvent() },
  createEvent(returnTab) {
    this.createEventId = ''
    this.createReturnTab = returnTab || ''
    const start = new Date(Date.now() + 86400000)
    const end = new Date(start.getTime() + 86400000)
    this.setData({ createModalOpen: true, createKeyboardHeight: 0, createTitle: '', createStartDate: date.businessDay(start), createEndDate: date.businessDay(end), createDateError: '', createPlace: null })
    this.syncTabBarCover()
  },
  closeCreateModal() {
    if (this.data.creating) return
    const returnTab = this.createReturnTab
    this.createReturnTab = ''
    this.setData({ createModalOpen: false, createKeyboardHeight: 0 })
    this.syncTabBarCover()
    if (returnTab) wx.switchTab({ url: returnTab })
    else if (this.data.loadState === 'ready' && this.data.hasEvent) this.resolveEntry()
  },
  onCreateKeyboardChange(event) {
    if (this.data.createModalOpen) this.setData({ createKeyboardHeight: event.detail.height || 0 })
  },
  onCreateBlur() { this.setData({ createKeyboardHeight: 0 }) },
  onCreateTitle(event) { this.setData({ createTitle: event.detail.value }) },
  onCreateStartDate(event) {
    const createStartDate = event.detail.value
    this.setData({ createStartDate, createDateError: this.data.createEndDate < createStartDate ? '结束日期不能早于开始日期' : '' })
  },
  onCreateEndDate(event) {
    const createEndDate = event.detail.value
    this.setData({ createEndDate, createDateError: createEndDate < this.data.createStartDate ? '结束日期不能早于开始日期' : '' })
  },
  openCreatePlace() {
    if (!this.data.createModalOpen || this.data.choosingPlace || this.data.creating) return
    this.setData({ choosingPlace: true, createKeyboardHeight: 0 })
    chooseEventPlace(this.data.createPlace, place => {
      if (this.data.createModalOpen) this.setData({ createPlace: place })
    }, () => this.setData({ choosingPlace: false }))
  },
  removeCreatePlace() { this.setData({ createPlace: null }) },
  async submitCreateEvent() {
    if (!this.data.createModalOpen || this.data.creating || this.data.choosingPlace) return
    const title = this.data.createTitle.trim()
    if (!title) { wx.showToast({ title: '先给这场相聚起个名字', icon: 'none' }); return }
    if (!this.data.createStartDate || !this.data.createEndDate) { wx.showToast({ title: '请选择开始和结束日期', icon: 'none' }); return }
    if (this.data.createEndDate < this.data.createStartDate) { this.setData({ createDateError: '结束日期不能早于开始日期' }); return }
    const startAt = date.businessDateTime(this.data.createStartDate, '00:00:00')
    const endAt = date.businessDateTime(this.data.createEndDate, '23:59:59')
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt < startAt) { this.setData({ createDateError: '结束日期不能早于开始日期' }); return }
    this.setData({ creating: true })
    if (!store.getState() && !await store.refresh()) { this.setData({ creating: false }); return }
    const state = store.getState()
    const eventId = this.createEventId ||= `event-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    const place = this.data.createPlace
    const stops = place ? [{ ...place, order: 0 }] : []
    const event = {
      id: eventId, title, subtitle: title, creatorId: state.user.id, memberIds: [state.user.id], startAt, endAt, visibility: 'members',
      stops, location: place,
      coverImage: destinationImage({ title, stops }), anticipationCount: 0, prepItems: [], memberStatuses: [{ userId: state.user.id, status: '今天也在期待', updatedAt: Date.now() }], createdAt: Date.now(), moments: []
    }
    const saved = await store.upsertEvent(event, state.user.id, true)
    if (!saved) { this.setData({ creating: false }); wx.showToast({ title: '事件保存失败，请重试', icon: 'none' }); return }
    this.setData({ creating: false, createModalOpen: false, createKeyboardHeight: 0 })
    if (saved.refreshRequired && !saved.state) {
      wx.setStorageSync(PENDING_INVITE_KEY, event.id)
      this.syncTabBarCover()
      return
    }
    store.setActiveEventId(event.id)
    this.load(event.id)
    this.openInviteOverlay(event.id, this.createReturnTab)
    this.syncTabBarCover()
    this.createReturnTab = ''
  },
  async openInviteOverlay(eventId, returnTab = '') {
    const event = store.getMemberEvent(eventId)
    if (!event) return
    if (eventId !== this.data.shareEventId) invitation.prepare(this, eventId)
    this.setData({ inviteReturnTab: returnTab, inviteModalOpen: true, inviteEvent: { ...event, moments: [] } })
    this.syncTabBarCover()
    this.refreshInviteOverlay()
  },
  refreshInviteOverlay() {
    const event = store.getEvent(this.data.inviteEvent.id)
    if (!event) return
    const members = store.getEventMembers(event)
    this.setData({ inviteEvent: { ...event, moments: [] }, inviteMembers: members, inviteMemberCount: members.length, inviteFull: members.length >= store.MAX_EVENT_MEMBERS })
    this.showMemberAvatars()
  },
  showMemberAvatars() {
    const { memberAvatars, inviteMembers, inviteModalOpen } = this.data
    const members = inviteModalOpen ? memberAvatars.concat(inviteMembers) : memberAvatars
    store.showAvatars?.(this, members.map(member => member.id))
  },
  hideInviteOverlay() {
    this.setData({ inviteModalOpen: false, inviteReturnTab: '' })
    this.syncTabBarCover()
  },
  closeInviteOverlay() {
    const returnTab = this.data.inviteReturnTab
    this.hideInviteOverlay()
    if (returnTab) wx.switchTab({ url: returnTab })
    else if (this.data.loadState === 'ready' && this.data.hasEvent) this.resolveEntry()
  },
  copyInvite() {
    if (this.data.inviteFull || !this.data.shareCode || this.data.inviteEvent.endAt <= Date.now()) return
    if (!this.data.shareExpiresAt || this.data.shareExpiresAt <= Date.now()) {
      wx.showToast({ title: '邀请码已过期，正在更新', icon: 'none' })
      invitation.prepare(this, this.data.inviteEvent.id)
      return
    }
    privacy.setClipboardData({ data: this.data.shareCode, success: () => wx.showToast({ title: '邀请码已复制', icon: 'success' }), fail: () => wx.showToast({ title: '复制失败，请重试', icon: 'none' }) })
  },
  enterInvite() {
    wx.showModal({
      title: '加入相聚', editable: true, placeholderText: '粘贴邀请码',
      confirmText: '加入',
      success: async result => {
        if (!result.confirm) return
        const code = (result.content || '').trim()
        if (!code) return wx.showToast({ title: '请输入邀请码', icon: 'none' })
        navigation.openPage('/pages/invite/index?code=' + encodeURIComponent(code))
      }
    })
  },
  openInviteEvent() {
    const eventId = this.data.inviteEvent.id
    this.hideInviteOverlay()
    navigation.openPage(navigation.eventUrl('event', eventId))
  },
  noop() {},
  async togglePreparation(event) {
    if (this.preparationBusy) return
    this.preparationBusy = true
    try {
      if (await store.togglePreparation(this.data.event.id, event.currentTarget.dataset.id)) this.load()
      else wx.showToast({ title: '准备事项更新失败', icon: 'none' })
    } finally { this.preparationBusy = false }
  },
  getJarComponent() {
    return typeof this.selectComponent === 'function' ? this.selectComponent('#wishing-jar') : null
  },
  getStringComponent() {
    return typeof this.selectComponent === 'function' ? this.selectComponent('#elastic-string') : null
  },
  getRainComponent() {
    return typeof this.selectComponent === 'function' ? this.selectComponent('#heart-rain') : null
  },
  getParticlesComponent() {
    return typeof this.selectComponent === 'function' ? this.selectComponent('#theme-particles') : null
  },
  enableAnticipationMotion() {
    this.startAnticipationMotion()
  },
  onAvatarTap(event) {
    const id = event.currentTarget.dataset.id
    const member = (this.data.memberAvatars || []).find(item => item.id === id)
    if (!member) return
    if (member.isSelf) {
      this.openStatusEditor()
      return
    }
    this.patMember(member)
  },
  async patMember(member) {
    if (!this.data.event?.id || !member) return
    const now = Date.now()
    if (this.lastPatAt && now - this.lastPatAt < 320) return
    this.lastPatAt = now
    clearTimeout(this.patResetTimer)
    clearTimeout(this.patSpeechTimer)
    clearTimeout(this.flyHeartTimer)
    const color = member.memberColor || '#D83B68'
    const nextPercent = Math.min(100, (Number(this.data.displayAnticipation) || 0) + 5)
    this.patEchoCursor = (this.patEchoCursor || 0) + 1
    const speech = ai.pickPatSpeech(this.data.event.id, member.name, this.patEchoCursor)
    this.getJarComponent()?.dropHeart(color)
    this.setData({
      pattedMemberId: member.id,
      patSpeechMemberId: member.id,
      patSpeechText: speech,
      patActive: false,
      patNotice: '',
      displayAnticipation: nextPercent
    })
    this.patResetTimer = setTimeout(() => {
      this.setData({ pattedMemberId: '' })
    }, 1080)
    this.patSpeechTimer = setTimeout(() => {
      this.setData({ patSpeechMemberId: '', patSpeechText: '' })
    }, 2400)
    try {
      const saved = await store.increaseAnticipation(this.data.event.id, 5)
      if (saved && getCurrentPages().slice(-1)[0] === this) {
        const latest = store.getMemberEvent(this.data.event.id)
        if (latest) this.setData({ displayAnticipation: Math.max(nextPercent, Math.min(100, Number(latest.anticipationCount) || 0)) })
      }
    } catch (_) {}
  },
  async onStringPluck() {
    if (!this.data.event?.id) return
    const now = Date.now()
    if (this.lastPluckAt && now - this.lastPluckAt < 450) return
    this.lastPluckAt = now
    clearTimeout(this.pluckTimer)
    this.setData({ stringPlucked: true })
    this.pluckTimer = setTimeout(() => {
      this.setData({ stringPlucked: false })
    }, 580)
    const buddy = (this.data.memberAvatars || []).find(item => !item.isSelf)
    if (buddy) {
      await this.patMember(buddy)
    } else {
      const nextPercent = Math.min(100, (Number(this.data.displayAnticipation) || 0) + 5)
      this.getJarComponent()?.dropHeart('#D83B68')
      this.setData({ displayAnticipation: nextPercent })
      try { await store.increaseAnticipation(this.data.event.id, 5) } catch (_) {}
    }
  },
  onJarTap() {
    this.startAnticipationMotion()
    const current = Number(this.data.displayAnticipation) || 0
    const eventId = this.data.event?.id || ''
    this.pouredEventIds = this.pouredEventIds || new Set()
    if (current >= 100 && !this.rainPlaying && !this.pouredEventIds.has(eventId)) {
      this.pourHearts()
    } else {
      this.getJarComponent()?.shake(5.2)
    }
  },
  pourHearts() {
    const eventId = this.data.event?.id || ''
    this.pouredEventIds = this.pouredEventIds || new Set()
    if (this.rainPlaying || (eventId && this.pouredEventIds.has(eventId))) return
    this.rainPlaying = true
    if (eventId) this.pouredEventIds.add(eventId)
    clearTimeout(this.pourPoseTimer)
    clearTimeout(this.showerTimer)
    clearTimeout(this.bottleRevealTimer)
    this.getJarComponent()?.shake(7.2)
    const rainComp = this.getRainComponent()
    if (rainComp) {
      rainComp.start({ originX: 565, originY: 255, durationMs: 10000 })
    } else {
      const showerHearts = buildHeartShower(this.data.memberAvatars, 24)
      this.setData({ showerHearts })
      this.showerTimer = setTimeout(() => this.setData({ showerHearts: [] }), 10000)
    }
    this.setData({ jarPouring: true })
    this.pourPoseTimer = setTimeout(() => {
      this.setData({ jarPouring: false })
    }, 640)
    this.bottleRevealTimer = setTimeout(() => {
      this.finishHeartRain(eventId)
    }, 10300)
  },
  onHeartRainDone() {
    this.finishHeartRain(this.data.event?.id || '')
  },
  finishHeartRain(eventId) {
    clearTimeout(this.bottleRevealTimer)
    if (!this.rainPlaying) return
    this.rainPlaying = false
    if (getCurrentPages().slice(-1)[0] === this && eventId && this.data.event?.id === eventId &&
        !this.data.bottleCardOpen && !this.data.bottleAlbumOpen && !this.data.moodNoteOpen) {
      this.revealBottleCard(false)
    }
  },
  startAnticipationMotion() {
    if (this.motionListening || this.motionStarting || !this.data.hasEvent) return
    if (typeof wx.startDeviceMotionListening !== 'function' || typeof wx.onDeviceMotionChange !== 'function') {
      wx.showToast({ title: '暂不支持方向感应，可拖动爱心', icon: 'none' })
      return
    }
    this.motionStarting = true
    this.motionHandler = result => this.onDeviceMotionChange(result)
    wx.onDeviceMotionChange(this.motionHandler)
    wx.startDeviceMotionListening({ interval: 'ui', success: () => {
      this.motionListening = true
      this.motionStarting = false
    }, fail: () => {
      this.motionStarting = false
      if (typeof wx.offDeviceMotionChange === 'function') wx.offDeviceMotionChange(this.motionHandler)
      this.motionHandler = null
      wx.showToast({ title: '未获得方向权限，可拖动爱心', icon: 'none' })
    } })
    if (typeof wx.startAccelerometer === 'function' && typeof wx.onAccelerometerChange === 'function' && !this.accelListening) {
      this.accelLast = null
      this.accelHandler = res => {
        const x = Number(res?.x) || 0
        const y = Number(res?.y) || 0
        const z = Number(res?.z) || 0
        if (this.accelLast) {
          const delta = Math.abs(x - this.accelLast.x) + Math.abs(y - this.accelLast.y) + Math.abs(z - this.accelLast.z)
          if (delta > 1.45) {
            this.getJarComponent()?.shake(11)
            if ((Number(this.data.displayAnticipation) || 0) >= 100) this.pourHearts()
          }
        }
        this.accelLast = { x, y, z }
      }
      wx.onAccelerometerChange(this.accelHandler)
      wx.startAccelerometer({ interval: 'ui', success: () => { this.accelListening = true }, fail: () => {} })
    }
  },
  stopAnticipationMotion() {
    clearTimeout(this.pourPoseTimer)
    clearTimeout(this.showerTimer)
    clearTimeout(this.patResetTimer)
    clearTimeout(this.patSpeechTimer)
    clearTimeout(this.pluckTimer)
    clearTimeout(this.flyHeartTimer)
    if (this.motionHandler && typeof wx.offDeviceMotionChange === 'function') wx.offDeviceMotionChange(this.motionHandler)
    if (this.motionListening && typeof wx.stopDeviceMotionListening === 'function') wx.stopDeviceMotionListening()
    if (this.accelHandler && typeof wx.offAccelerometerChange === 'function') wx.offAccelerometerChange(this.accelHandler)
    if (this.accelListening && typeof wx.stopAccelerometer === 'function') wx.stopAccelerometer()
    this.motionListening = false
    this.motionStarting = false
    this.motionHandler = null
    this.accelListening = false
    this.accelHandler = null
    this.accelLast = null
  },
  onDeviceMotionChange(result) {
    const beta = Number(result?.beta)
    const gamma = Number(result?.gamma)
    if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return
    const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const landscape = Number(info.windowWidth) > Number(info.windowHeight)
    const xDegrees = landscape ? beta : gamma
    const yDegrees = landscape ? gamma : (beta - 42)
    const offsetX = Math.max(-36, Math.min(36, xDegrees / 30 * 36))
    const offsetY = Math.max(-32, Math.min(32, yDegrees / 35 * 32))
    this.data.sensorOffset = offsetX
    this.data.sensorOffsetY = offsetY
    this.getJarComponent()?.setTilt(xDegrees, yDegrees)
    this.getRainComponent()?.setTilt(xDegrees)
    this.getParticlesComponent()?.setTilt(xDegrees)
    if (!this.data.jarDragging) {
      this.setData({ heartOffset: offsetX, heartX: offsetX, heartY: offsetY })
    }
    if ((beta < -22 || Math.abs(gamma) > 64) && (Number(this.data.displayAnticipation) || 0) >= 100) this.pourHearts()
  },
  onJarTouchStart(event) {
    this.startAnticipationMotion()
    const touch = event.touches?.[0]
    if (!touch) return
    this.jarDragStartX = touch.pageX
    this.jarDragStartY = touch.pageY
    this.jarDragStartOffset = Number(this.data.heartX ?? this.data.heartOffset) || 0
    this.jarDragStartOffsetY = Number(this.data.heartY) || 0
    this.jarDidPourDrag = false
    this.setData({ jarDragging: true })
  },
  onJarTouchMove(event) {
    const touch = event.touches?.[0]
    if (!touch || this.jarDragStartX == null) return
    const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const width = Math.max(1, Number(info.windowWidth) || 375)
    const dx = touch.pageX - this.jarDragStartX
    const dy = touch.pageY - (this.jarDragStartY ?? touch.pageY)
    const offsetX = Math.max(-36, Math.min(36, this.jarDragStartOffset + dx / width * 160))
    const offsetY = Math.max(-32, Math.min(32, this.jarDragStartOffsetY + dy / width * 160))
    const jarRotateY = Math.max(-24, Math.min(24, offsetX * 0.65))
    const jarRotateX = Math.max(-22, Math.min(22, -offsetY * 0.65))
    const jarTiltZ = Math.max(-22, Math.min(22, offsetX * 0.55))
    this.setData({ heartOffset: offsetX, heartX: offsetX, heartY: offsetY, jarRotateX, jarRotateY, jarTiltZ })
    if (!this.jarDidPourDrag && (Math.abs(dx) > 42 || Math.abs(dy) > 36)) {
      this.jarDidPourDrag = true
      this.pourHearts()
    }
  },
  onJarTouchEnd() {
    this.jarDragStartX = null
    this.jarDragStartY = null
    this.setData({
      jarDragging: false,
      heartOffset: this.data.sensorOffset || 0,
      heartX: this.data.sensorOffset || 0,
      heartY: this.data.sensorOffsetY || 0,
      jarRotateX: 0,
      jarRotateY: 0,
      jarTiltZ: 0
    })
  },
  async increaseAnticipation() {
    if (!await store.increaseAnticipation(this.data.event.id)) return
    this.load()
  },
  openStatusEditor() {
    if (this.data.groupChanging || this.data.statusSaving || this.data.statusEditorOpen || !this.data.event?.id) return
    this.setData({ statusEditorOpen: true, statusEditMode: false, statusDraft: this.data.ownStatus || '', statusLength: Array.from(this.data.ownStatus || '').length, statusKeyboardHeight: 0, statusError: '' })
    this.syncTabBarCover()
  },
  closeStatusEditor() {
    if (this.data.statusSaving) return
    this.setData({ statusEditorOpen: false, statusEditMode: false, statusDraft: '', statusLength: 0, statusKeyboardHeight: 0, statusError: '' })
    this.syncTabBarCover()
  },
  editStatusText() {
    if (this.data.statusSaving || this.data.statusEditMode) return
    this.setData({ statusEditMode: true, statusDraft: this.data.ownStatus || '', statusLength: Array.from(this.data.ownStatus || '').length, statusError: '' })
  },
  backToStatusPresets() {
    if (this.data.statusSaving) return
    this.setData({ statusEditMode: false, statusKeyboardHeight: 0, statusError: '' })
  },
  onStatusKeyboardChange(event) {
    if (this.data.statusEditorOpen) this.setData({ statusKeyboardHeight: event.detail.height || 0 })
  },
  onStatusBlur() { this.setData({ statusKeyboardHeight: 0 }) },
  onStatusDraft(event) {
    const value = event.detail.value || ''
    this.setData({ statusDraft: value, statusLength: Array.from(value.trim()).length, statusError: Array.from(value.trim()).length > 8 ? '状态最多 8 个字符' : '' })
  },
  async chooseStatusPreset(event) {
    if (this.data.statusSaving) return
    const status = event.currentTarget.dataset.status || ''
    if (!status || Array.from(status).length > 8 || status === this.data.ownStatus) {
      if (status === this.data.ownStatus) this.closeStatusEditor()
      return
    }
    this.setData({ statusSaving: true, statusError: '' })
    const saved = await store.setMemberStatus(this.data.event.id, store.getState()?.user?.id, status)
    if (!saved) {
      this.setData({ statusSaving: false, statusError: '保存失败，请检查网络后重试' })
      return
    }
    this.setData({ statusSaving: false, statusEditorOpen: false, statusEditMode: false, statusDraft: '', statusLength: 0, statusKeyboardHeight: 0, statusError: '', ownStatus: status })
    this.syncTabBarCover()
    this.load()
  },
  async saveOwnStatus() {
    if (this.data.statusSaving || !this.data.statusEditorOpen) return
    const status = (this.data.statusDraft || '').trim()
    if (!status) { this.setData({ statusError: '请输入状态' }); return }
    if (Array.from(status).length > 8) { this.setData({ statusError: '状态最多 8 个字符' }); return }
    this.setData({ statusSaving: true, statusError: '' })
    const userId = store.getState()?.user?.id
    const saved = await store.setMemberStatus(this.data.event.id, userId, status)
    if (!saved) {
      this.setData({ statusSaving: false, statusError: '保存失败，请检查网络后重试' })
      return
    }
    this.setData({ statusSaving: false, statusEditorOpen: false, statusEditMode: false, statusDraft: '', statusLength: 0, statusKeyboardHeight: 0, statusError: '', ownStatus: status })
    this.syncTabBarCover()
    this.load()
  },
  async clearOwnStatus() {
    if (this.data.statusSaving || !this.data.statusEditorOpen) return
    this.setData({ statusSaving: true, statusError: '' })
    const saved = await store.setMemberStatus(this.data.event.id, store.getState()?.user?.id, '')
    if (!saved) {
      this.setData({ statusSaving: false, statusError: '清除失败，请检查网络后重试' })
      return
    }
    this.setData({ statusSaving: false, statusEditorOpen: false, statusEditMode: false, statusDraft: '', statusLength: 0, statusKeyboardHeight: 0, statusError: '', ownStatus: '' })
    this.syncTabBarCover()
    this.load()
  },
  openCoverEditor() {
    const event = store.getMemberEvent(this.data.event.id)
    if (this.data.groupChanging || this.data.groupRefreshing || !event || this.data.coverSaving) return
    const items = entries(event).map(item => ({ ...item, crop: { ...item.crop }, src: '' }))
    this.coverEdit = { eventId: event.id, userId: store.getState()?.user?.id,
      revision: coverRevision(event), items, next: 0,
      index: Math.max(0, items.findIndex(item => item.id === this.selectedCover)) }
    this.setData({ coverEditorOpen: true, coverConflict: false, coverPicking: false, coverError: '' })
    this.updateCoverSources()
    this.syncTabBarCover()
  },
  updateCoverSources() {
    const edit = this.coverEdit
    if (!this.isCurrentCoverEdit(edit) || edit.revision !== coverRevision(this.data.event)) return
    for (const item of edit.items) {
      if (!item.path) item.src = this.gallery?.slides.find(slide => slide.id === item.id)?.src || ''
    }
    this.renderCoverDraft()
  },
  renderCoverDraft() {
    const { items, index } = this.coverEdit
    const selected = items[index]
    const crop = selected?.crop || DEFAULT_CROP
    this.setData({
      coverThumbs: items.map(item => ({ id: item.id, src: item.src, style: coverStyle(item.crop) })),
      coverIndex: index, coverDraftSrc: selected?.src || systemCover(this.data.event),
      coverCropReady: Boolean(selected?.src), coverDraftStyle: selected?.src ? coverStyle(crop) : '',
      coverZoom: crop.zoom, coverX: crop.x, coverY: crop.y
    })
  },
  canEditDraft() {
    return this.isCurrentCoverEdit(this.coverEdit) && !this.data.coverSaving && !this.data.coverPicking && !this.data.coverConflict
  },
  selectCover(e) {
    if (!this.canEditDraft()) return
    this.coverEdit.index = Number(e.currentTarget.dataset.index)
    this.renderCoverDraft()
  },
  moveCover(e) {
    if (!this.canEditDraft()) return
    const edit = this.coverEdit
    const target = Number(e.currentTarget.dataset.to)
    if (!edit.items[target]) return
    edit.items.splice(target, 0, edit.items.splice(edit.index, 1)[0])
    edit.index = target
    this.renderCoverDraft()
  },
  startCoverDrag(e) {
    if (!this.canEditDraft()) return
    this.selectCover(e)
    const drag = this.coverDrag = { edit: this.coverEdit, x: e.touches[0].clientX }
    wx.createSelectorQuery().in(this).selectAll('.cover-thumb').boundingClientRect(rects => {
      if (this.coverDrag === drag) drag.rects = rects
    }).exec()
  },
  dragCover(e) {
    const drag = this.coverDrag
    if (!drag?.rects || drag.edit !== this.coverEdit) return
    const x = e.touches[0].clientX
    if (Math.abs(x - drag.x) < 5) return
    const to = drag.rects.findIndex(rect => x >= rect.left && x <= rect.right)
    if (to >= 0 && to !== drag.edit.index) this.moveCover({ currentTarget: { dataset: { to } } })
  },
  endCoverDrag() { this.coverDrag = null },
  removeCover() {
    if (!this.canEditDraft()) return
    const edit = this.coverEdit
    edit.items.splice(edit.index, 1)
    edit.index = Math.max(0, Math.min(edit.index, edit.items.length - 1))
    this.renderCoverDraft()
  },
  resetCoverCrop() {
    if (!this.canEditDraft() || !this.data.coverCropReady) return
    this.coverEdit.items[this.coverEdit.index].crop = { ...DEFAULT_CROP }
    this.renderCoverDraft()
  },
  isCurrentCoverEdit(edit) {
    return Boolean(edit && this.coverEdit === edit && this.data.coverEditorOpen &&
      this.data.event.id === edit.eventId && store.getState()?.user?.id === edit.userId)
  },
  closeCoverEditor() {
    if (this.data.coverSaving) return
    this.coverEdit = null
    this.setData({ coverEditorOpen: false, coverThumbs: [], coverDraftSrc: '', coverPicking: false, coverError: '' })
    this.syncTabBarCover()
  },
  chooseCover(e) {
    const edit = this.coverEdit
    if (!this.isCurrentCoverEdit(edit) || this.data.coverSaving || this.data.coverPicking || this.data.coverConflict) return
    const replace = e.currentTarget.dataset.mode === 'replace'
    const count = replace ? 1 : 6 - edit.items.length
    if (!count || (replace && !edit.items[edit.index])) return
    this.setData({ coverPicking: true })
    const finish = () => {
      if (!this.isCurrentCoverEdit(edit)) return false
      this.setData({ coverPicking: false })
      return true
    }
    const success = result => {
      const paths = result.tempFiles?.map(file => file.tempFilePath) || result.tempFilePaths || []
      if (!finish() || !paths.length || paths.length > count) return
      const added = paths.map(path => ({ path, src: path, id: 'new-' + edit.next++, crop: { ...DEFAULT_CROP } }))
      if (replace) edit.items.splice(edit.index, 1, added[0])
      else {
        edit.index = edit.items.length
        edit.items.push(...added)
      }
      this.setData({ coverError: '' })
      this.renderCoverDraft()
    }
    const fail = error => {
      if (finish() && !/cancel/i.test(error?.errMsg || '')) wx.showToast({ title: '无法读取照片，请重试', icon: 'none' })
    }
    privacy.requirePrivacyAuthorization().then(allowed => {
      if (!this.isCurrentCoverEdit(edit)) return
      if (!allowed) {
        finish()
        return wx.showToast({ title: '同意隐私保护指引后才能选择照片', icon: 'none' })
      }
      if (wx.chooseMedia) wx.chooseMedia({ count, mediaType: ['image'], sourceType: ['album'], success, fail })
      else wx.chooseImage({ count, sourceType: ['album'], sizeType: ['compressed'], success, fail })
    }).catch(fail)
  },
  onCoverAdjustment(event) {
    if (this.data.coverSaving || this.data.coverPicking || this.data.coverConflict || !this.data.coverCropReady) return
    const { axis } = event.currentTarget.dataset
    const crop = { zoom: this.data.coverZoom, x: this.data.coverX, y: this.data.coverY, [axis]: Number(event.detail.value) }
    this.coverEdit.items[this.coverEdit.index].crop = crop
    this.renderCoverDraft()
  },
  restoreCover() {
    if (!this.canEditDraft()) return
    const edit = this.coverEdit
    wx.showModal({ title: '恢复系统封面？', content: '保存后将移除本场相聚的全部自定义封面。', confirmText: '恢复',
      confirmColor: this.data.themeClass ? '#8A96FF' : '#5B6CFF',
      success: result => {
        if (!result.confirm || !this.canEditDraft() || edit !== this.coverEdit) return
        edit.items = []
        edit.index = 0
        this.renderCoverDraft()
      }
    })
  },
  async reloadCoverDraft() {
    const edit = this.coverEdit
    if (!this.isCurrentCoverEdit(edit) || this.data.coverSaving) return
    this.setData({ coverSaving: true })
    const synced = await store.refresh()
    if (!this.isCurrentCoverEdit(edit)) return
    this.setData({ coverSaving: false })
    if (!synced) return this.setData({ coverError: '无法获取最新封面，请检查网络后重试' })
    this.load()
    if (!this.isCurrentCoverEdit(edit)) return
    if (coverRevision(this.data.event) === edit.revision) {
      this.setData({ coverConflict: false, coverError: '' })
    } else {
      this.openCoverEditor()
      this.setData({ coverError: '已载入最新封面，请重新确认后编辑' })
    }
  },
  async saveCover() {
    const edit = this.coverEdit
    if (!this.canEditDraft()) return
    this.setData({ coverSaving: true, coverError: '' })
    let saved
    try {
      saved = await store.saveEventCovers(edit.eventId, edit.items, edit.revision)
    } catch (error) {
      if (!this.isCurrentCoverEdit(edit)) return
      this.setData({ coverSaving: false, coverConflict: error.coverResultUnknown || error.code === 'COVER_CONFLICT',
        coverError: error.coverResultUnknown ? '保存结果待确认，请先检查云端封面' : error.publicMessage || '封面保存失败，请重试' })
      return
    }
    if (!this.isCurrentCoverEdit(edit)) return
    this.setData({ coverSaving: false })
    if (!saved) {
      this.setData({ coverError: '封面保存失败，请检查网络后重试' })
      return
    }
    this.closeCoverEditor()
    this.load()
    wx.showToast({ title: !edit.items.length ? '已恢复系统封面' : '封面已保存', icon: 'none' })
  },
  stopTimer() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  },
  openEvent() {
    if (this.suppressCardTap) {
      this.suppressCardTap = false
      return
    }
    if (this.data.groupChanging || this.data.groupRefreshing) return
    const eventId = this.data.event.id
    if (store.getMemberEvent(eventId)) navigation.openPage(navigation.eventUrl('event', eventId))
  },
  openSettings() { navigation.openPage('/pages/settings/index') },
  openEventList() { navigation.openPage('/pages/event-list/index') },
  moveGroup(event) {
    this.changeGroup(Number(event.currentTarget.dataset.direction))
  },
  canChangeGroup() {
    const data = this.data
    return data.loadState === 'ready' && !data.groupChanging && !data.groupRefreshing &&
      !data.entryVisible && !data.statusEditorOpen && !data.coverEditorOpen && !data.inviteModalOpen && !data.createModalOpen
  },
  changeGroup(direction) {
    if (!this.canChangeGroup() || (direction !== -1 && direction !== 1)) return
    const groups = orderedEvents(Date.now())
    const userId = store.getState()?.user?.id
    const eventId = this.data.event.id
    const index = groups.findIndex(group => group.event.id === eventId)
    const nextId = groups[index + direction]?.event.id
    if (index < 0 || !nextId || !userId) return
    this.stopTimer()
    this.setData({ groupChanging: true, groupMotion: direction > 0 ? 'out-left' : 'out-right' })
    this.groupTimer = setTimeout(() => {
      const latest = orderedEvents(Date.now())
      const currentIndex = latest.findIndex(group => group.event.id === eventId)
      if (store.getState()?.user?.id !== userId || currentIndex < 0 || latest[currentIndex + direction]?.event.id !== nextId) {
        this.cancelGroupChange()
        this.load()
        return
      }
      this.load(nextId, direction > 0 ? 'in-right' : 'in-left')
      this.groupTimer = setTimeout(() => this.cancelGroupChange(), PAGE_ENTER_MS)
    }, PAGE_EXIT_MS)
  },
  cancelGroupChange(patch = {}) {
    clearTimeout(this.groupTimer)
    this.groupTimer = null
    this.cardTouch = null
    this.suppressCardTap = false
    this.setData({ groupChanging: false, groupMotion: '', cardDragging: false, cardDragStyle: '', backCard1Style: '', backCard2Style: '', ...patch })
  },
  onCardTouchStart(event) {
    this.suppressCardTap = false
    const touch = event.touches?.length === 1 && event.touches[0]
    this.cardTouch = touch && this.canChangeGroup() ? { x: touch.pageX, y: touch.pageY, dragging: false } : null
  },
  onCardTouchMove(event) {
    if (event.touches?.length !== 1 || !this.cardTouch) { this.cardTouch = null; return }
    const touch = event.touches[0]
    const dx = touch.pageX - this.cardTouch.x
    const dy = touch.pageY - this.cardTouch.y
    if (!this.cardTouch.dragging) {
      if (Math.abs(dx) < 10 || Math.abs(dx) <= Math.abs(dy)) return
      this.cardTouch.dragging = true
    }
    const canMove = dx < 0 ? this.data.hasNextGroup : this.data.hasPreviousGroup
    const dragX = Math.max(-180, Math.min(180, canMove ? dx * 0.88 : dx * 0.25))
    const rotate = (dragX * 0.032).toFixed(2)
    const liftY = Math.round(Math.abs(dragX) * 0.05)
    const progress = canMove ? Math.min(1, Math.abs(dragX) / 140) : 0
    const b1Scale = (0.94 + progress * 0.055).toFixed(3)
    const b1Y = Math.round(22 - progress * 14)
    const b1Opacity = (0.76 + progress * 0.22).toFixed(2)
    const b2Scale = (0.88 + progress * 0.055).toFixed(3)
    const b2Y = Math.round(42 - progress * 14)
    const b2Opacity = (0.44 + progress * 0.28).toFixed(2)
    this.setData({
      cardDragging: true,
      cardDragStyle: `transform: translate3d(${dragX}px, ${liftY}px, 0) rotate(${rotate}deg);`,
      backCard1Style: `transform: translateY(${b1Y}rpx) scale(${b1Scale}); opacity: ${b1Opacity};`,
      backCard2Style: `transform: translateY(${b2Y}rpx) scale(${b2Scale}); opacity: ${b2Opacity};`
    })
  },
  onCardTouchEnd(event) {
    const start = this.cardTouch
    this.cardTouch = null
    const end = event.changedTouches?.[0]
    if (!start || !end) {
      if (this.data.cardDragging) this.setData({ cardDragging: false, cardDragStyle: '', backCard1Style: '', backCard2Style: '' })
      return
    }
    const dx = end.pageX - start.x
    const dy = end.pageY - start.y
    if (Math.abs(dx) < 45 || Math.abs(dx) <= Math.abs(dy)) {
      if (this.data.cardDragging) this.setData({ cardDragging: false, cardDragStyle: '', backCard1Style: '', backCard2Style: '' })
      return
    }
    this.suppressCardTap = true
    this.setData({ cardDragging: false, cardDragStyle: '', backCard1Style: '', backCard2Style: '' })
    this.changeGroup(dx < 0 ? 1 : -1)
  },
  onCardTouchCancel() {
    this.cardTouch = null
    if (this.data.cardDragging) this.setData({ cardDragging: false, cardDragStyle: '', backCard1Style: '', backCard2Style: '' })
  }
})
