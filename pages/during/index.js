const store = require('../../utils/store')
const date = require('../../utils/date')
const system = require('../../utils/system')

function timeLabel(timestamp) {
  const value = new Date(timestamp)
  return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`
}

Page({
  data: { event: {}, moments: [], members: [], dayNumber: 1, dateLabel: '', activeStopName: '相聚中', distanceLabel: '2100 km', topInset: 32, themeClass: '', composerOpen: false, draftText: '', draftImages: [], selectedMood: '', moods: ['开心', '期待', '平静', '感动'], selectedStopIndex: 0, submitting: false },
  onLoad() { this.setData({ topInset: system.topInset() }) },
  onShow() {
    this.eventId = store.getActiveEventId() || store.getEvents()[0]?.id
    this.setData({ themeClass: store.getSettings().theme === 'dark' ? 'dark-theme' : '' })
    this.getTabBar()?.setSelected(2)
    this.getTabBar()?.setTheme(this.data.themeClass)
    this.load()
  },
  load() {
    const event = store.getEvent(this.eventId)
    if (!event) { this.setData({ event: {}, moments: [] }); return }
    const state = store.getState()
    const members = event.memberIds.map(id => id === state.user.id ? state.user : state.companions.find(item => item.id === id)).filter(Boolean)
    const dayNumber = Math.max(1, Math.floor((Math.min(Date.now(), event.endAt) - event.startAt) / 86400000) + 1)
    const moments = (event.moments || []).filter(item => item.phaseAtCreation === 'during' && !item.deletedAt).sort((a, b) => b.createdAt - a.createdAt).map(item => ({ ...item, images: item.images || [], liked: (item.likedBy || []).includes(state.user.id), likeCount: (item.likedBy || []).length, commentCount: (item.comments || []).length, timeLabel: timeLabel(item.createdAt), lastComment: (item.comments || []).slice(-1)[0] || null }))
    const selectedStopIndex = Math.max(0, (event.stops || []).length - 1)
    this.setData({ event, members, dayNumber, moments, dateLabel: date.formatDate(Date.now(), { year: true }), selectedStopIndex, activeStopName: event.stops?.[selectedStopIndex]?.name || '相聚中' })
  },
  openTimeline() { wx.switchTab({ url: '/pages/event/index' }) },
  openComposer() { this.setData({ composerOpen: true }) },
  closeComposer() { this.setData({ composerOpen: false, draftText: '', draftImages: [], selectedMood: '' }) },
  onDraftInput(event) { this.setData({ draftText: event.detail.value }) },
  selectMood(event) { this.setData({ selectedMood: event.currentTarget.dataset.mood }) },
  selectStop(event) {
    const selectedStopIndex = Number(event.detail.value)
    this.setData({ selectedStopIndex, activeStopName: this.data.event.stops?.[selectedStopIndex]?.name || '相聚中' })
  },
  choosePhotos() {
    wx.chooseMedia({ count: Math.max(1, 9 - this.data.draftImages.length), mediaType: ['image'], sourceType: ['album', 'camera'], success: result => this.setData({ draftImages: this.data.draftImages.concat(result.tempFiles.map(file => file.tempFilePath)).slice(0, 9) }) })
  },
  clearPhotos() { this.setData({ draftImages: [] }) },
  async publishMoment() {
    if (this.data.submitting) return
    const text = this.data.draftText.trim()
    if (!text && !this.data.draftImages.length) { wx.showToast({ title: '写点文字或添加照片吧', icon: 'none' }); return }
    this.setData({ submitting: true })
    let images
    try {
      images = await Promise.all(this.data.draftImages.map(filePath => {
        if (filePath.indexOf(wx.env.USER_DATA_PATH) === 0) return Promise.resolve(filePath)
        return new Promise((resolve, reject) => wx.saveFile({ tempFilePath: filePath, success: result => resolve(result.savedFilePath), fail: reject }))
      }))
    } catch (error) {
      this.setData({ submitting: false })
      wx.showToast({ title: '照片保存失败，请重试', icon: 'none' })
      return
    }
    const state = store.getState()
    const event = store.getEvent(this.eventId)
    const stop = (event?.stops || [])[this.data.selectedStopIndex]
    const moment = { id: `moment-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, authorId: state.user.id, authorName: state.user.name, text, mood: this.data.selectedMood, stopId: stop?.id || '', locationName: stop?.name || '', phaseAtCreation: 'during', createdAt: Date.now(), images, likedBy: [], comments: [] }
    const saved = store.addMoment(this.eventId, moment, state.user.id)
    this.setData({ submitting: false })
    if (!saved) { wx.showToast({ title: '保存失败，请重试', icon: 'none' }); return }
    this.closeComposer()
    this.load()
    wx.showToast({ title: '已记录这一刻', icon: 'success' })
  },
  previewImage(event) {
    const moment = this.data.moments.find(item => item.id === event.currentTarget.dataset.id)
    wx.previewImage({ current: event.currentTarget.dataset.src, urls: moment?.images || [event.currentTarget.dataset.src] })
  },
  noop() {},
  toggleLike(event) {
    if (store.toggleMomentLike(this.eventId, event.currentTarget.dataset.id, store.getState().user.id)) this.load()
  },
  addComment(event) {
    const momentId = event.currentTarget.dataset.id
    wx.showModal({ title: '留下一句回应', editable: true, placeholderText: '写一句温柔的话', confirmText: '发送', success: result => {
      if (!result.confirm) return
      if (store.addMomentComment(this.eventId, momentId, store.getState().user, result.content || '')) this.load()
      else if ((result.content || '').trim()) wx.showToast({ title: '暂时无法保存', icon: 'none' })
    } })
  }
})
