const store = require('../../utils/store')
const date = require('../../utils/date')
const system = require('../../utils/system')

function localDateKey(value = new Date()) {
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${value.getFullYear()}-${month}-${day}`
}

function timeLabel(timestamp) {
  const value = new Date(timestamp)
  return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`
}

Page({
  data: {
    event: {}, hasEvent: false, countdown: {}, eventBuddy: '阿禾', eventDate: '', eventPlace: '', eventRange: '', eventRoute: '',
    monthLabel: '', approachOffset: 0, userName: '林林', memberAvatars: [], memberNames: '', eventPhase: 'before',
    lastSeenLabel: '新的故事，从这次开始', topInset: 32, entryVisible: false, entryMoods: ['开心', '期待', '着急', '忙碌'],
    selectedEntryMood: '', entryApproachOffset: 0, todayLabel: '', themeClass: '', prepCompleted: 0, prepTotal: 0,
    countdownProgress: 0, dateStamp: '', heroImage: '/assets/travel/travel-hero.jpg', ownStatus: '今天也在期待',
    buddyStatus: '正在打包 🧳', statusOptions: ['挑衣服中 🧥', '正在打包 🧳', '已经出门 ✈️', '在路上', '期待见面']
  },
  onLoad() { this.setData({ topInset: system.topInset() }) },
  onShow() {
    this.applyTheme()
    this.load()
    this.getTabBar()?.setSelected(0)
    const today = localDateKey()
    if (wx.getStorageSync('shiguang-entry-shown-date') !== today) {
      wx.setStorageSync('shiguang-entry-shown-date', today)
      const now = new Date()
      const todayLabel = `${now.getMonth() + 1}月${now.getDate()}日 · 星期${'日一二三四五六'[now.getDay()]}`
      this.setData({ entryVisible: true, todayLabel })
      this.loadEntryMood(today)
    }
  },
  onHide() { this.stopTimer() },
  onUnload() { this.stopTimer() },
  applyTheme() {
    const themeClass = store.getSettings().theme === 'dark' ? 'dark-theme' : ''
    getApp().globalData.theme = themeClass ? 'dark' : 'light'
    this.setData({ themeClass })
    this.getTabBar()?.setTheme(themeClass)
  },
  load() {
    const events = store.getEvents()
    const now = Date.now()
    const event = events.find(item => item.id === store.getActiveEventId()) || events.filter(item => item.endAt > now).sort((left, right) => left.startAt - right.startAt)[0] || events.slice().sort((left, right) => right.endAt - left.endAt)[0]
    if (!event) {
      const state = store.getState()
      this.setData({ hasEvent: false, event: {}, userName: state?.user?.name || '朋友', monthLabel: `${new Date().getMonth() + 1}月` })
      return
    }
    store.setActiveEventId(event.id)
    const state = store.getState()
    const tick = () => {
      const current = store.getEvent(event.id) || event
      const countdown = date.countdown(current.startAt)
      const selectedBuddy = (state.companions || []).find(item => current.memberIds.includes(item.id))
      const upcomingBuddy = (state.companions || []).find(item => event.memberIds.includes(item.id))
      const duration = Math.max(1, current.startAt - (current.createdAt || current.startAt))
      const progress = Math.max(0, Math.min(1, (Date.now() - (current.createdAt || current.startAt)) / duration))
      const eventPhase = date.phaseFor(current)
      const approachOffset = Math.round(progress * 250)
      const buddy = (state.companions || []).find(item => current.memberIds.includes(item.id))
      const memberAvatars = (current.memberIds || []).slice(0, 4).map(id => id === state.user.id ? state.user : state.companions.find(item => item.id === id)).filter(Boolean)
      const memberNames = memberAvatars.map(item => item.name).join('、')
      const lastEvent = events.filter(item => item.id !== current.id && item.endAt <= Date.now() && item.memberIds.some(id => current.memberIds.includes(id))).sort((left, right) => right.endAt - left.endAt)[0]
      const lastSeenLabel = lastEvent ? `上次相聚 · ${Math.max(0, Math.floor((Date.now() - lastEvent.endAt) / 86400000))}天前` : '新的故事，从这次开始'
      const prepItems = current.prepItems || []
      const prepCompleted = prepItems.filter(item => item.completed).length
      const memberStatuses = current.memberStatuses || []
      const ownStatus = memberStatuses.find(item => item.userId === state.user.id)?.status || '设置我的状态'
      const buddyStatus = memberStatuses.find(item => item.userId === upcomingBuddy?.id)?.status || '期待见面'
      const countdownProgress = Math.round(progress * 100)
      this.setData({
        event: current, hasEvent: true, countdown, eventPhase, approachOffset, userName: state.user.name, memberAvatars, memberNames,
        eventDate: date.formatDate(current.startAt, { year: true }), eventPlace: current.stops?.[0]?.name || '地点待定',
        eventRange: date.durationLabel(current.startAt, current.endAt), eventRoute: (current.stops || []).map(stop => stop.name).join(' · '),
        eventBuddy: (selectedBuddy || buddy)?.name || '大家', lastSeenLabel, monthLabel: `${new Date().getMonth() + 1}月`, prepItems,
        prepCompleted, prepTotal: prepItems.length, countdownProgress, dateStamp: timeLabel(Date.now()),
        heroImage: current.coverImage || '/assets/travel/travel-hero.jpg', ownStatus, buddyStatus
      })
    }
    tick()
    this.stopTimer()
    this.timer = setInterval(tick, 1000)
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
  selectEntryMood(event) {
    const mood = event.currentTarget.dataset.mood
    if (!this.data.event?.id || !store.saveDailyMood(this.data.event.id, this.localDateKey(), mood)) {
      wx.showToast({ title: '心情暂时没能保存，请再试一次', icon: 'none' })
      return
    }
    this.setData({ selectedEntryMood: mood, entryVisible: false })
  },
  skipEntry() { this.setData({ entryVisible: false }) },
  createFirstEvent() { this.createEvent() },
  togglePreparation(event) {
    store.togglePreparation(this.data.event.id, event.currentTarget.dataset.id)
    this.load()
  },
  increaseAnticipation() {
    if (!store.increaseAnticipation(this.data.event.id)) return
    this.setData({ 'event.anticipationCount': Math.min(100, (this.data.event.anticipationCount || 0) + 1) })
  },
  editOwnStatus() {
    wx.showActionSheet({ itemList: this.data.statusOptions, success: result => {
      const status = this.data.statusOptions[result.tapIndex]
      const state = store.getState()
      if (status && store.setMemberStatus(this.data.event.id, state.user.id, status)) this.setData({ ownStatus: status })
    } })
  },
  stopTimer() { if (this.timer) clearInterval(this.timer) },
  openEvent() {
    store.setActiveEventId(this.data.event.id)
    wx.switchTab({ url: '/pages/event/index' })
  },
  openDuring() {
    store.setActiveEventId(this.data.event.id)
    wx.switchTab({ url: '/pages/during/index' })
  },
  openTimelineList() { wx.navigateTo({ url: '/pages/event-list/index' }) },
  openSettings() { wx.navigateTo({ url: '/pages/settings/index' }) },
  createEvent() { wx.navigateTo({ url: '/pages/event-form/index' }) },
  openMemories() { wx.switchTab({ url: '/pages/memories/index' }) },
  openCompanions() { wx.navigateTo({ url: '/pages/companions/index' }) }
})
