const store = require('../../utils/store')
const themeManager = require('../../utils/theme-manager')
const date = require('../../utils/date')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')
const momentActions = require('../../utils/moment-actions')
const commentView = require('../../utils/comment-view')
const { renderEmoji, firstGrapheme } = require('../../utils/emoji')

Page({
  data: { loading: true, event: {}, moments: [], members: [], dayNumber: 1, dayPillText: '见面中 · 第 1 天', dateLabel: '', activeStopName: '相聚中', topInset: 32, themeClass: '', actualPhase: 'during', phaseLabel: '见面中' },
  onLoad(options) { this.eventId = options.id || store.getActiveEventId() || store.getMemberEvents()[0]?.id; this.setData({ topInset: system.contentTopInset() }) },
  async onPullDownRefresh() {
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },
  async onShow() {
    const synced = await store.refresh()
    const stack = getCurrentPages()
    if (stack[stack.length - 1] !== this) return
    this.setData({ syncFailed: !synced, loading: false })
    if (!synced) {
      if (this.stopTimer) this.stopTimer()
      return
    }

    this.eventId = this.eventId || store.getActiveEventId() || store.getMemberEvents()[0]?.id
    themeManager.applyPageTheme(this)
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
    const countdown = date.countdown(event.startAt)
    const dayPillText = actualPhase === 'before'
      ? (countdown.days ? `还有 ${countdown.days} 天` : `还有 ${countdown.hours} 小时`)
      : actualPhase === 'during'
        ? `见面中 · 第 ${dayNumber} 天`
        : '这段相聚已收好'
    const previousImages = new Map(this.data.moments.map(item => [item.id, item.imageIndex]))
    const moments = (event.moments || []).filter(item => item.phaseAtCreation === actualPhase && !item.deletedAt).sort((a, b) => b.createdAt - a.createdAt).map(item => {
      const commentRows = commentView.commentRows(item, state.user.id)
      const authorName = renderEmoji(item.authorName || '朋友')
      return {
        ...item,
        text: renderEmoji(item.text || ''),
        authorName,
        locationName: renderEmoji(item.locationName || ''),
        avatarLabel: firstGrapheme(authorName, '友'),
        images: item.images || [],
        canEdit: item.authorId === state.user.id,
        liked: (item.likedBy || []).includes(state.user.id),
        likeCount: (item.likedBy || []).length,
        commentCount: commentView.visibleCommentCount(item),
        commentRows,
        previewComments: commentRows.slice(0, 2),
        timeLabel: date.businessTime(item.createdAt),
        imageIndex: previousImages.get(item.id) || 0
      }
    })
    this.setData({ event: { ...event, title: renderEmoji(event.title || ''), moments: [] }, members: members.map(m => ({ ...m, name: renderEmoji(m.name), initial: firstGrapheme(m.name, '友') })), dayNumber, dayPillText, moments, actualPhase, phaseLabel })
    store.showAvatars?.(this, members.map(member => member.id).concat(moments.filter(moment => !moment.authorRemoved).map(moment => moment.authorId)))
    store.loadPhotos(this, moments, () => this.load())
  },
  goBack() { navigation.back() },
  openTimeline() {
    const previous = getCurrentPages().slice(-2, -1)[0]
    if (previous?.route === 'pages/event/index' && previous.eventId === this.eventId) navigation.back()
    else navigation.openPage(navigation.eventUrl('event', this.eventId))
  },
  changePhoto(event) {
    const id = event.currentTarget.dataset.id
    const index = this.data.moments.findIndex(moment => moment.id === id)
    if (index >= 0) this.setData({ [`moments[${index}].imageIndex`]: event.detail.current })
  },
  previewImage(event) {
    const moment = this.data.moments.find(item => item.id === event.currentTarget.dataset.moment)
    wx.previewImage({ current: event.currentTarget.dataset.current, urls: moment?.images || [event.currentTarget.dataset.current] })
  },
  async toggleLike(event) {
    const moment = this.data.moments.find(item => item.id === event.currentTarget.dataset.id)
    await momentActions.setMomentLike(this, this.eventId, moment, () => this.load())
  },
  manageMoment(event) {
    const moment = this.data.moments.find(item => item.id === event.currentTarget.dataset.id)
    if (!moment?.canEdit) return
    wx.showActionSheet({ itemList: ['编辑', '删除'], success: result => {
      if (result.tapIndex === 1) momentActions.confirmDeleteMoment(this.eventId, moment.id, () => this.load())
      else if (result.tapIndex === 0) navigation.openPage(`${navigation.eventUrl('event', this.eventId)}&editMomentId=${encodeURIComponent(moment.id)}`)
    } })
  },
  openMomentDetail(event) { navigation.openPage(navigation.momentUrl(this.eventId, event.currentTarget.dataset.id)) }
})
