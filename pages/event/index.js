const store = require('../../utils/store')
const date = require('../../utils/date')
const system = require('../../utils/system')

const PHASES = [
  { key: 'before', label: '事前准备', caption: '一起期待', action: '记录一件期待的事', placeholder: '写下期待、准备，或想和大家商量的事…' },
  { key: 'during', label: '见面中', caption: '此刻正在发生', action: '记录此刻', placeholder: '写下此刻看到的、听到的，或一起做的事…' },
  { key: 'after', label: '事后回味', caption: '把能量收好', action: '留下这次的回味', placeholder: '这次相聚给你留下了什么？' }
]

function formatMomentTime(timestamp) {
  const current = new Date(timestamp)
  const now = new Date()
  const datePart = current.getFullYear() === now.getFullYear() ? `${current.getMonth() + 1}月${current.getDate()}日` : `${current.getFullYear()}年${current.getMonth() + 1}月${current.getDate()}日`
  return `${datePart} ${String(current.getHours()).padStart(2, '0')}:${String(current.getMinutes()).padStart(2, '0')}`
}

Page({
  data: { event: {}, phases: PHASES, selectedPhase: 'before', filteredMoments: [], composerOpen: false, draftText: '', draftImages: [], moods: ['期待', '开心', '平静', '感动'], selectedMood: '', selectedStopId: '', selectedStopName: '', stopOptions: [], editingMomentId: '', submitting: false, isCreator: false, currentUserId: '', memberNames: '', eventRange: '', routeLabel: '', countdownText: '', phaseCaption: '', composerPlaceholder: '', recordAction: '', topInset: 32, themeClass: '' },
  onLoad(options) { this.eventId = options.id || store.getActiveEventId() || store.getEvents()[0]?.id; this.setData({ topInset: system.topInset() }) },
  onShow() {
    this.eventId = store.getActiveEventId() || this.data.event.id || this.eventId || store.getEvents()[0]?.id
    this.setData({ themeClass: store.getSettings().theme === 'dark' ? 'dark-theme' : '' })
    if (this.eventId) this.loadEvent()
    this.getTabBar()?.setSelected(1)
    this.getTabBar()?.setTheme(this.data.themeClass)
  },
  onUnload() { this.stopTimer() },
  loadEvent() {
    const event = store.getEvent(this.eventId)
    if (!event) { wx.showToast({ title: '没有找到这场事件', icon: 'none' }); wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) }); return }
    const phase = date.phaseFor(event)
    const state = store.getState()
    const memberNames = (event.memberIds || []).map(id => id === state.user.id ? state.user.name : (state.companions || []).find(item => item.id === id)?.name).filter(Boolean).join('、')
    this.setData({ event, isCreator: event.creatorId === state.user.id, currentUserId: state.user.id, memberNames, eventRange: date.durationLabel(event.startAt, event.endAt), routeLabel: (event.stops || []).map(stop => stop.name).join(' → ') || '地点待添加', stopOptions: ['不关联地点', ...(event.stops || []).map(stop => stop.name)], selectedPhase: phase, actualPhase: phase })
    this.refreshMoments()
    this.refreshPhase()
    this.stopTimer()
    this.timer = setInterval(() => { this.refreshPhase(); this.refreshMoments() }, 60000)
  },
  refreshPhase() {
    const event = store.getEvent(this.eventId)
    if (!event) return
    const key = date.phaseFor(event)
    const phase = PHASES.find(item => item.key === key)
    const countdown = date.countdown(event.startAt)
    const countdownText = key === 'before' ? (countdown.days ? `还有 ${countdown.days} 天` : `还有 ${countdown.hours} 小时`) : key === 'during' ? '正在一起创造记忆' : '这段相聚已经收好'
    const shouldFollowCurrentPhase = !this.data.actualPhase || this.data.selectedPhase === this.data.actualPhase
    this.setData({ phaseCaption: phase.caption, recordAction: phase.action, composerPlaceholder: phase.placeholder, countdownText, actualPhase: key, ...(shouldFollowCurrentPhase ? { selectedPhase: key } : {}) }, () => {
      if (shouldFollowCurrentPhase) this.refreshMoments()
    })
  },
  refreshMoments() {
    const event = store.getEvent(this.eventId)
    if (!event) return
    const userId = store.getState().user.id
    const moments = (event.moments || []).filter(item => item.phaseAtCreation === this.data.selectedPhase && !item.deletedAt).sort((a, b) => b.createdAt - a.createdAt).map(item => ({ ...item, canEdit: item.authorId === userId, liked: (item.likedBy || []).includes(userId), likeCount: (item.likedBy || []).length, commentCount: (item.comments || []).length, timeLabel: formatMomentTime(item.createdAt), images: item.images || [] }))
    this.setData({ event, filteredMoments: moments })
  },
  stopTimer() { if (this.timer) clearInterval(this.timer) },
  selectPhase(event) {
    const phase = event.currentTarget.dataset.phase
    this.setData({ selectedPhase: phase, composerOpen: false, draftText: '', draftImages: [], selectedMood: '' })
    this.refreshMoments()
    const meta = PHASES.find(item => item.key === phase)
    this.setData({ phaseCaption: meta.caption, recordAction: meta.action, composerPlaceholder: meta.placeholder })
  },
  openComposer() {
    const currentPhase = date.phaseFor(this.data.event)
    if (currentPhase !== this.data.selectedPhase) {
      this.setData({ selectedPhase: currentPhase })
      const phase = PHASES.find(item => item.key === currentPhase)
      this.setData({ phaseCaption: phase.caption, recordAction: phase.action, composerPlaceholder: phase.placeholder })
      this.refreshMoments()
    }
    this.setData({ composerOpen: true })
  },
  onDraftInput(event) { this.setData({ draftText: event.detail.value }) },
  selectMood(event) { this.setData({ selectedMood: event.currentTarget.dataset.mood }) },
  selectStop(event) {
    const index = Number(event.detail.value) - 1
    const stop = index >= 0 ? this.data.event.stops[index] : null
    this.setData({ selectedStopId: stop?.id || '', selectedStopName: stop?.name || '' })
  },
  manageMoment(event) {
    const momentId = event.currentTarget.dataset.id
    const moment = this.data.filteredMoments.find(item => item.id === momentId)
    if (!moment || !moment.canEdit) return
    wx.showActionSheet({ itemList: ['编辑这条动态', '删除这条动态'], success: result => {
      if (result.tapIndex === 0) {
        this.setData({ composerOpen: true, editingMomentId: moment.id, draftText: moment.text || '', draftImages: moment.images || [], selectedMood: moment.mood || '', selectedStopId: moment.stopId || '', selectedStopName: moment.locationName || '' })
      } else if (result.tapIndex === 1) {
        wx.showModal({ title: '删除这条动态？', content: '这条内容会从共同时间线中移除。', success: confirmation => {
          if (confirmation.confirm && store.deleteMoment(this.eventId, moment.id, store.getState().user.id)) {
            this.refreshMoments()
            wx.showToast({ title: '已删除', icon: 'success' })
          }
        } })
      }
    } })
  },
  choosePhotos() {
    const count = Math.max(1, 9 - this.data.draftImages.length)
    wx.chooseMedia({ count, mediaType: ['image'], sourceType: ['album', 'camera'], success: result => this.setData({ draftImages: this.data.draftImages.concat(result.tempFiles.map(file => file.tempFilePath)).slice(0, 9) }) })
  },
  clearPhotos() { this.setData({ draftImages: [] }) },
  async publishMoment() {
    if (this.data.submitting) return
    const text = this.data.draftText.trim()
    if (!text && !this.data.draftImages.length) { wx.showToast({ title: '写点文字或添加一张照片吧', icon: 'none' }); return }
    const state = store.getState()
    const event = store.getEvent(this.eventId)
    if (!event || !event.memberIds.includes(state.user.id)) { wx.showToast({ title: '你不是这场事件的成员', icon: 'none' }); return }
    this.setData({ submitting: true })
    let savedImages
    try {
      const userDataPath = wx.env.USER_DATA_PATH
      savedImages = await Promise.all(this.data.draftImages.map(filePath => {
        if (userDataPath && filePath.indexOf(userDataPath) === 0) return Promise.resolve(filePath)
        return new Promise((resolve, reject) => {
          wx.saveFile({ tempFilePath: filePath, success: result => resolve(result.savedFilePath), fail: reject })
        })
      }))
    } catch (error) {
      this.setData({ submitting: false })
      wx.showToast({ title: '照片保存失败，请重试', icon: 'none' })
      return
    }
    const editingMoment = this.data.editingMomentId ? (event.moments || []).find(item => item.id === this.data.editingMomentId) : null
    const stop = (event.stops || []).find(item => item.id === this.data.selectedStopId)
    const moment = editingMoment ? { ...editingMoment, text, mood: this.data.selectedMood, stopId: stop?.id || '', locationName: stop?.name || '', images: savedImages } : { id: `moment-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, authorId: state.user.id, authorName: state.user.name, text, mood: this.data.selectedMood, stopId: stop?.id || '', locationName: stop?.name || '', phaseAtCreation: date.phaseFor(event), createdAt: Date.now(), images: savedImages }
    const saved = editingMoment ? store.updateMoment(event.id, editingMoment.id, moment, state.user.id) : store.addMoment(event.id, moment, state.user.id)
    this.setData({ submitting: false })
    if (!saved) { wx.showToast({ title: '保存空间不足，请清理后重试', icon: 'none' }); return }
    this.setData({ composerOpen: false, draftText: '', draftImages: [], selectedMood: '', selectedStopId: '', selectedStopName: '', editingMomentId: '', selectedPhase: moment.phaseAtCreation })
    const phase = PHASES.find(item => item.key === moment.phaseAtCreation)
    this.setData({ phaseCaption: phase.caption, recordAction: phase.action, composerPlaceholder: phase.placeholder })
    this.refreshMoments()
    wx.showToast({ title: '已放进共同记忆', icon: 'success' })
  },
  previewImage(event) {
    const moment = this.data.filteredMoments.find(item => item.id === event.currentTarget.dataset.moment)
    wx.previewImage({ current: event.currentTarget.dataset.current, urls: moment?.images || [event.currentTarget.dataset.current] })
  },
  toggleLike(event) {
    const saved = store.toggleMomentLike(this.eventId, event.currentTarget.dataset.id, store.getState().user.id)
    if (saved) this.refreshMoments()
  },
  addComment(event) {
    const momentId = event.currentTarget.dataset.id
    wx.showModal({ title: '留下一句回应', editable: true, placeholderText: '写一句温柔的话', confirmText: '发送', success: result => {
      if (!result.confirm) return
      const state = store.getState()
      if (store.addMomentComment(this.eventId, momentId, state.user, result.content || '')) {
        this.refreshMoments()
        wx.showToast({ title: '已回应', icon: 'success' })
      } else if ((result.content || '').trim()) wx.showToast({ title: '暂时无法保存', icon: 'none' })
    } })
  },
  cancelComposer() { this.setData({ composerOpen: false, draftText: '', draftImages: [], selectedMood: '', selectedStopId: '', selectedStopName: '', editingMomentId: '' }) },
  openDuring() { store.setActiveEventId(this.eventId); wx.switchTab({ url: '/pages/during/index' }) },
  goBack() { wx.switchTab({ url: '/pages/home/index' }) },
  editEvent() { wx.navigateTo({ url: `/pages/event-form/index?id=${this.eventId}` }) }
})
