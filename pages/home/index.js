const invitation = require('../../utils/invitation')
const store = require('../../utils/store')
const date = require('../../utils/date')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')
const { chooseEventPlace, destinationImage } = require('../../utils/places')

const PENDING_INVITE_KEY = 'shiguang-pending-invite-event'
function dateInputValue(timestamp) {
  const value = new Date(timestamp)
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

function combineDateInput(value, endOfDay = false) {
  return new Date(`${value}T${endOfDay ? '23:59:59' : '00:00:00'}`).getTime()
}

function localDateKey(value = new Date()) {
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${value.getFullYear()}-${month}-${day}`
}

function timeLabel(timestamp) {
  const value = new Date(timestamp)
  return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`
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
    avatarSrc: '', event: {}, hasEvent: false, countdown: {}, eventBuddy: '阿禾', eventDate: '', eventPlace: '', eventRange: '', eventRoute: '', groupPosition: '',
    monthLabel: '', approachOffset: 0, userName: '林林', memberAvatars: [], memberNames: '', eventPhase: 'before',
    lastSeenLabel: '新的故事，从这次开始', topInset: 32, entryVisible: false, entryMoods: ['开心', '期待', '着急', '忙碌'],
    selectedEntryMood: '', entryApproachOffset: 0, todayLabel: '', themeClass: '', prepCompleted: 0, prepTotal: 0,
    countdownProgress: 0, dateStamp: '', heroImage: '/assets/travel/travel-hero.jpg', ownStatus: '', anticipationHearts: [], heartOffset: 0, sensorOffset: 0, jarDragging: false,
    buddyStatus: '', statusEditorOpen: false, statusEditMode: false, statusDraft: '', statusLength: 0, statusError: '', statusSaving: false, statusKeyboardHeight: 0,
    statusPresets: ['很幸福', '期待见面', '今天也在想你', '准备出发啦', '忙里偷闲中', '保持好心情'],
    createModalOpen: false, createKeyboardHeight: 0, createTitle: '', createStartDate: '', createEndDate: '', createDateError: '', createPlace: null, choosingPlace: false, creating: false,
    inviteModalOpen: false, inviteEvent: {}, inviteMembers: [], inviteMemberCount: 1, inviteFull: false, shareCode: ''
  },
  onLoad() { this.setData({ topInset: system.contentTopInset() }) },
  onReady() { this.syncTabBarCover() },
  async onPullDownRefresh() {
    this.closeStatusEditor()
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },
  async onShow() {
    if (this.data.loadState === 'error') this.setData({ loadState: 'loading' })
    const synced = await store.refresh()
    const stack = getCurrentPages()
    if (stack[stack.length - 1] !== this) return
    if (!synced) {
      this.setData({ loadState: 'error', statusEditorOpen: false, statusKeyboardHeight: 0 })
      this.syncTabBarCover()
      this.stopTimer()
      return
    }

    this.applyTheme()
    store.showAvatar(this)
    this.load()
    if (this.data.inviteModalOpen) {
      if (this.data.inviteEvent.id !== this.data.event.id) this.hideInviteOverlay()
      else this.refreshInviteOverlay()
    }
    this.getTabBar()?.setSelected(0)
    this.syncTabBarCover()
    this.resolveEntry()
    this.setData({ loadState: 'ready' })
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
      wx.setStorageSync('shiguang-entry-shown-date', localDateKey())
      this.setData({ entryVisible: false })
      this.openInviteOverlay(pendingInviteEventId)
    }
    const today = localDateKey()
    if (this.data.hasEvent && !this.data.createModalOpen && !pendingInviteEventId && wx.getStorageSync('shiguang-entry-shown-date') !== today) {
      wx.setStorageSync('shiguang-entry-shown-date', today)
      const now = new Date()
      const todayLabel = `${now.getMonth() + 1}月${now.getDate()}日 · 星期${'日一二三四五六'[now.getDay()]}`
      this.setData({ entryVisible: true, todayLabel })
      this.syncTabBarCover()
      this.loadEntryMood(today)
    }
  },
  syncTabBarCover() {
    this.getTabBar()?.setCovered(this.data.createModalOpen || this.data.inviteModalOpen || this.data.entryVisible || this.data.statusEditorOpen)
  },
  onHide() { this.stopTimer(); this.stopAnticipationMotion() },
  onUnload() { this.stopTimer(); this.stopAnticipationMotion() },
  applyTheme() {
    const themeClass = store.getSettings().theme === 'dark' ? 'dark-theme' : ''
    getApp().globalData.theme = themeClass ? 'dark' : 'light'
    this.setData({ themeClass })
    this.getTabBar()?.setTheme(themeClass)
  },
  load() {
    this.stopTimer()
    const events = store.getMemberEvents()
    const now = Date.now()
    const event = events.find(item => item.id === store.getActiveEventId()) || events.filter(item => item.endAt > now).sort((left, right) => left.startAt - right.startAt)[0] || events.slice().sort((left, right) => right.endAt - left.endAt)[0]
    if (!event) {
      const state = store.getState()
      this.setData({ hasEvent: false, entryVisible: false, statusEditorOpen: false, statusKeyboardHeight: 0, event: {}, userName: state?.user?.name || '朋友', monthLabel: `${new Date().getMonth() + 1}月` })
      store.showAvatars?.(this, [])
      return
    }
    store.setActiveEventId(event.id)
    const groupIndex = events.findIndex(item => item.id === event.id)
    const state = store.getState()
    const tick = () => {
      const current = store.getEvent(event.id) || event
      const countdown = date.countdown(current.startAt)
      const upcomingBuddy = (state.companions || []).find(item => event.memberIds.includes(item.id))
      const duration = Math.max(1, current.startAt - (current.createdAt || current.startAt))
      const progress = Math.max(0, Math.min(1, (Date.now() - (current.createdAt || current.startAt)) / duration))
      const eventPhase = date.phaseFor(current)
      const approachOffset = Math.round(progress * 250)
      const memberStatuses = current.memberStatuses || []
      const statusOf = userId => memberStatuses.find(item => item.userId === userId)?.status?.trim() || ''
      const memberAvatars = store.getEventMembers(current).slice(0, store.MAX_EVENT_MEMBERS).map(item => ({ ...item, status: statusOf(item.id), isSelf: item.id === state.user.id }))
      const memberNames = memberAvatars.map(item => item.name).join('、')
      const lastEvent = events.filter(item => item.id !== current.id && item.endAt <= Date.now() && item.memberIds.some(id => current.memberIds.includes(id))).sort((left, right) => right.endAt - left.endAt)[0]
      const lastSeenLabel = lastEvent ? `上次相聚 · ${Math.max(0, Math.floor((Date.now() - lastEvent.endAt) / 86400000))}天前` : '新的故事，从这次开始'
      const prepItems = current.prepItems || []
      const prepCompleted = prepItems.filter(item => item.completed).length
      const ownStatus = statusOf(state.user.id)
      const buddyStatus = statusOf(upcomingBuddy?.id)
      const countdownProgress = Math.round(progress * 100)
      this.setData({
        event: { ...current, moments: [] }, hasEvent: true, countdown, eventPhase, approachOffset, userName: state.user.name, memberAvatars, memberNames, groupPosition: `${groupIndex + 1} / ${events.length}`,
        eventDate: date.formatDate(current.startAt, { year: true }), eventPlace: current.stops?.[0]?.name || '地点待定',
        eventRange: `${date.formatDate(current.startAt, { year: true })} — ${date.formatDate(current.endAt, { year: true })}`, eventRoute: (current.stops || []).map(stop => stop.name).join(' · '),
        eventBuddy: memberAvatars.slice(1).map(item => item.name).join('、') || '大家', lastSeenLabel, monthLabel: `${new Date().getMonth() + 1}月`, prepItems,
        prepCompleted, prepTotal: prepItems.length, countdownProgress, dateStamp: timeLabel(Date.now()),
        heroImage: current.coverImage || destinationImage(current), ownStatus, buddyStatus, currentUserId: state.user.id,
        anticipationHearts: anticipationHearts(current.anticipationCount, memberAvatars), heartOffset: this.data.heartOffset || 0
      })
      this.showMemberAvatars()
    }
    tick()
    invitation.prepare(this, event.id)
    this.stopTimer()
    this.timer = setInterval(tick, 60000)
  },
  loadEntryMood(today = localDateKey()) {
    const event = this.data.event
    const selectedEntryMood = event?.id ? store.getDailyMood(event.id, today)?.mood || '' : ''
    if (!event?.id || this.data.eventPhase !== 'before') {
      this.setData({ selectedEntryMood, entryApproachOffset: 0 })
      return
    }
    const createdAt = event.createdAt || event.startAt
    const duration = Math.max(1, event.startAt - createdAt)
    const progress = Math.max(0, Math.min(1, (Date.now() - createdAt) / duration))
    const targetOffset = Math.round(progress * 72)
    const animationKey = `shiguang:entry-seen:${event.id}:${today}`
    const hasPlayed = wx.getStorageSync(animationKey) === true
    this.setData({ selectedEntryMood, entryApproachOffset: hasPlayed ? targetOffset : 0 })
    if (!hasPlayed) {
      wx.setStorageSync(animationKey, true)
      setTimeout(() => this.setData({ entryApproachOffset: targetOffset }), 80)
    }
  },
  localDateKey() { return localDateKey() },
  openTodayMood() {
    const now = new Date()
    const todayLabel = (now.getMonth() + 1) + '月' + now.getDate() + '日 · 星期' + '日一二三四五六'[now.getDay()]
    this.setData({ entryVisible: true, todayLabel })
    this.loadEntryMood()
    this.syncTabBarCover()
  },
  async removeEntryMood() {
    if (!await store.removeDailyMood(this.data.event.id, localDateKey())) {
      wx.showToast({ title: '心情移除失败', icon: 'none' })
      return
    }
    this.setData({ selectedEntryMood: '' })
  },
  async selectEntryMood(event) {
    const mood = event.currentTarget.dataset.mood
    if (!this.data.event?.id || !await store.saveDailyMood(this.data.event.id, this.localDateKey(), mood)) {
      wx.showToast({ title: '心情暂时没能保存，请再试一次', icon: 'none' })
      return
    }
    this.setData({ selectedEntryMood: mood })
    this.skipEntry()
  },
  skipEntry() {
    this.setData({ entryVisible: false })
    this.syncTabBarCover()
  },
  handleAddAction(action) {
    if (action.type !== 'event') return
    this.setData({ entryVisible: false, inviteModalOpen: false })
    this.createEvent(action.returnTab)
  },
  createEvent(returnTab) {
    this.createReturnTab = returnTab || ''
    const start = new Date(Date.now() + 86400000)
    const end = new Date(start.getTime() + 86400000)
    this.setData({ createModalOpen: true, createKeyboardHeight: 0, createTitle: '', createStartDate: dateInputValue(start), createEndDate: dateInputValue(end), createDateError: '', createPlace: null })
    this.syncTabBarCover()
  },
  closeCreateModal() {
    if (this.data.creating) return
    const returnTab = this.createReturnTab
    this.createReturnTab = ''
    this.setData({ createModalOpen: false, createKeyboardHeight: 0 })
    this.syncTabBarCover()
    if (returnTab) wx.switchTab({ url: returnTab })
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
    const startAt = combineDateInput(this.data.createStartDate)
    const endAt = combineDateInput(this.data.createEndDate, true)
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt < startAt) { this.setData({ createDateError: '结束日期不能早于开始日期' }); return }
    this.setData({ creating: true })
    if (!store.getState() && !await store.refresh()) { this.setData({ creating: false }); return }
    const state = store.getState()
    const eventId = `event-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    const place = this.data.createPlace
    const stops = place ? [{ ...place, order: 0 }] : []
    const event = {
      id: eventId, title, subtitle: title, creatorId: state.user.id, memberIds: [state.user.id], startAt, endAt, visibility: 'members',
      stops, location: place,
      coverImage: destinationImage({ title, stops }), anticipationCount: 0, prepItems: [], memberStatuses: [{ userId: state.user.id, status: '今天也在期待', updatedAt: Date.now() }], createdAt: Date.now(), moments: []
    }
    const saved = await store.upsertEvent(event, state.user.id)
    if (!saved) { this.setData({ creating: false }); wx.showToast({ title: '事件保存失败，请重试', icon: 'none' }); return }
    store.setActiveEventId(event.id)
    this.setData({ creating: false, createModalOpen: false, createKeyboardHeight: 0 })
    this.load()
    this.openInviteOverlay(event.id, this.createReturnTab)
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
  },
  copyInvite() {
    if (this.data.inviteFull || !this.data.shareCode) return
    wx.setClipboardData({ data: this.data.shareCode, success: () => wx.showToast({ title: '邀请码已复制', icon: 'success' }) })
  },
  enterInvite() {
    wx.showModal({
      title: '加入相聚', editable: true, placeholderText: '粘贴邀请码',
      confirmText: '加入',
      success: async result => {
        if (!result.confirm) return
        navigation.openPage('/pages/invite/index?code=' + encodeURIComponent((result.content || '').trim()))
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
    await store.togglePreparation(this.data.event.id, event.currentTarget.dataset.id)
    this.load()
  },
  enableAnticipationMotion() {
    this.startAnticipationMotion()
  },
  startAnticipationMotion() {
    if (this.motionListening || this.motionStarting || !this.data.hasEvent) return
    if (typeof wx.startDeviceMotionListening !== 'function' || typeof wx.onDeviceMotionChange !== 'function') {
      wx.showToast({ title: '暂不支持方向感应，可拖动爱心', icon: 'none' })
      return
    }
    this.motionStarting = true
    wx.startDeviceMotionListening({ interval: 'ui', success: () => {
      this.motionListening = true
      this.motionStarting = false
      this.motionHandler = result => this.onDeviceMotionChange(result)
      wx.onDeviceMotionChange(this.motionHandler)
    }, fail: () => {
      this.motionStarting = false
      wx.showToast({ title: '未获得方向权限，可拖动爱心', icon: 'none' })
    } })
  },
  stopAnticipationMotion() {
    if (this.motionHandler && typeof wx.offDeviceMotionChange === 'function') wx.offDeviceMotionChange(this.motionHandler)
    if (this.motionListening && typeof wx.stopDeviceMotionListening === 'function') wx.stopDeviceMotionListening()
    this.motionListening = false
    this.motionStarting = false
    this.motionHandler = null
  },
  onDeviceMotionChange(result) {
    const beta = Number(result?.beta)
    const gamma = Number(result?.gamma)
    if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return
    const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const landscape = Number(info.windowWidth) > Number(info.windowHeight)
    const degrees = landscape ? beta : gamma
    const offset = Math.max(-36, Math.min(36, degrees / 45 * 36))
    this.data.sensorOffset = offset
    if (!this.data.jarDragging) this.setData({ heartOffset: offset })
  },
  onJarTouchStart(event) {
    const touch = event.touches?.[0]
    if (!touch) return
    this.jarDragStartX = touch.pageX
    this.jarDragStartOffset = Number(this.data.heartOffset) || 0
    this.setData({ jarDragging: true })
  },
  onJarTouchMove(event) {
    const touch = event.touches?.[0]
    if (!touch || this.jarDragStartX == null) return
    const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const width = Math.max(1, Number(info.windowWidth) || 375)
    const offset = Math.max(-36, Math.min(36, this.jarDragStartOffset + (touch.pageX - this.jarDragStartX) / width * 120))
    this.setData({ heartOffset: offset })
  },
  onJarTouchEnd() {
    this.jarDragStartX = null
    this.setData({ jarDragging: false, heartOffset: this.data.sensorOffset || 0 })
  },
  async increaseAnticipation() {
    if (!await store.increaseAnticipation(this.data.event.id)) return
    this.load()
  },
  openStatusEditor() {
    if (this.data.statusSaving || this.data.statusEditorOpen || !this.data.event?.id) return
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
  onStatusKeyboardChange(event) {
    if (this.data.statusEditorOpen) this.setData({ statusKeyboardHeight: event.detail.height || 0 })
  },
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
  stopTimer() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  },
  openEvent() {
    if (this.data.event.id) navigation.openPage(navigation.eventUrl('event', this.data.event.id))
  },
  openSettings() { navigation.openPage('/pages/settings/index') },
  openEventList() { navigation.openPage('/pages/event-list/index') },
  moveGroup(event) {
    this.closeStatusEditor()
    const events = store.getMemberEvents()
    if (events.length < 2) return
    const currentIndex = events.findIndex(item => item.id === this.data.event.id)
    const direction = Number(event.currentTarget.dataset.direction)
    const nextIndex = (currentIndex + direction + events.length) % events.length
    store.setActiveEventId(events[nextIndex].id)
    this.load()
  }
})
