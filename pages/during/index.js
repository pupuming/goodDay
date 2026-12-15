const store = require('../../utils/store')
const date = require('../../utils/date')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')
const momentActions = require('../../utils/moment-actions')

function timeLabel(timestamp) {
  const value = new Date(timestamp)
  return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`
}

Page({
  data: { event: {}, moments: [], members: [], dayNumber: 1, dateLabel: '', activeStopName: '相聚中', distanceLabel: '2100 km', topInset: 32, themeClass: '', actualPhase: 'during', phaseLabel: '见面中' },
  onLoad(options) { this.eventId = options.id || store.getActiveEventId() || store.getMemberEvents()[0]?.id; this.setData({ topInset: system.contentTopInset() }) },
  async onPullDownRefresh() {
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },
  async onShow() {
    const synced = await store.refresh()
    const stack = getCurrentPages()
    if (stack[stack.length - 1] !== this) return
    this.setData({ syncFailed: !synced })
    if (!synced) {
      if (this.stopTimer) this.stopTimer()
      return
    }

    this.eventId = this.eventId || store.getActiveEventId() || store.getMemberEvents()[0]?.id
    this.setData({ themeClass: store.getSettings().theme === 'dark' ? 'dark-theme' : '' })
    this.getTabBar()?.setSelected(1)
    this.getTabBar()?.setTheme(this.data.themeClass)
    this.load()
  },
  load() {
    const event = store.getMemberEvent(this.eventId)
    if (!event) { this.setData({ event: {}, moments: [] }); return }
    const state = store.getState()
    const actualPhase = date.phaseFor(event)
    const phaseLabel = { before: '期待中', during: '见面中', after: '回味中' }[actualPhase]
    const members = store.getEventMembers(event)
    const dayNumber = Math.max(1, Math.floor((Math.min(Date.now(), event.endAt) - event.startAt) / 86400000) + 1)
    const moments = (event.moments || []).filter(item => item.phaseAtCreation === actualPhase && !item.deletedAt).sort((a, b) => b.createdAt - a.createdAt).map(item => ({ ...item, images: item.images || [], liked: (item.likedBy || []).includes(state.user.id), likeCount: (item.likedBy || []).length, commentCount: (item.comments || []).length, timeLabel: timeLabel(item.createdAt), lastComment: (item.comments || []).slice(-1)[0] || null }))
    this.setData({ event: { ...event, moments: [] }, members, dayNumber, moments, dateLabel: date.formatDate(Date.now(), { year: true }), activeStopName: (event.stops || []).slice(-1)[0]?.name || '相聚中', actualPhase, phaseLabel })
    store.showAvatars?.(this, moments.map(moment => moment.authorId))
    store.loadPhotos(this, moments, () => this.load())
  },
  goBack() { navigation.back() },
  openTimeline() {
    const previous = getCurrentPages().slice(-2, -1)[0]
    if (previous?.route === 'pages/event/index' && previous.eventId === this.eventId) navigation.back()
    else navigation.openPage(navigation.eventUrl('event', this.eventId))
  },
  previewImage(event) {
    const moment = this.data.moments.find(item => item.id === event.currentTarget.dataset.id)
    wx.previewImage({ current: event.currentTarget.dataset.src, urls: moment?.images || [event.currentTarget.dataset.src] })
  },
  async toggleLike(event) {
    if (await store.toggleMomentLike(this.eventId, event.currentTarget.dataset.id, store.getState().user.id)) this.load()
  },
  addComment(event) { momentActions.openComments(this.eventId, event.currentTarget.dataset.id) }
})
