const invitation = require('../../utils/invitation')
const store = require('../../utils/store')
const date = require('../../utils/date')
const system = require('../../utils/system')
const flow = require('../../utils/flow')
const navigation = require('../../utils/navigation')
const momentActions = require('../../utils/moment-actions')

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
  retryInvite: invitation.retry,
  onShareAppMessage: invitation.share,
  data: { event: {}, phases: PHASES, selectedPhase: 'before', filteredMoments: [], composerOpen: false, draftText: '', draftImages: [], moods: ['期待', '开心', '平静', '感动'], selectedMood: '', selectedStopId: '', selectedStopName: '', stopOptions: [], editingMomentId: '', submitting: false, isCreator: false, currentUserId: '', memberNames: '', eventRange: '', routeLabel: '', countdownText: '', phaseCaption: '', composerPlaceholder: '', recordAction: '', actualPhase: '', topInset: 32, themeClass: '' },
  onLoad(options) {
    this.eventId = options.id || ''
    this.setData({ topInset: system.contentTopInset() })
  },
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

    this.setData({ themeClass: store.getSettings().theme === 'dark' ? 'dark-theme' : '' })
    if (!this.eventId) this.eventId = flow.resolveEventId('', store.getActiveEventId(), store.getMemberEvents())
    this.loadEvent()
    invitation.prepare(this, this.eventId)
  },
  onHide() { this.stopTimer() },
  onUnload() { this.stopTimer() },
  loadEvent() {
    const event = store.getMemberEvent(this.eventId)
    if (!event) {
      this.setData({ event: {}, filteredMoments: [] })
      return
    }
    const phase = date.phaseFor(event)
    const userId = store.getState().user.id
    const memberNames = store.getEventMembers(event).map(member => member.name).join('、')
    const selectedPhase = this.data.event.id && this.data.selectedPhase !== this.data.actualPhase ? this.data.selectedPhase : phase
    this.setData({
      event: { ...event, moments: [] }, isCreator: event.creatorId === userId, memberNames,
      eventRange: [event.startAt, event.endAt].map(value => date.formatDate(value, { year: true })).join(' — '),
      place: event.location || event.stops?.[0] || null,
      routeLabel: (event.stops || []).map(stop => stop.name).join(' → '),
      stopOptions: ['不关联地点', ...(event.stops || []).map(stop => stop.name)],
      selectedPhase, actualPhase: phase
    })
    this.refreshPhase()
    this.refreshMoments()
    this.stopTimer()
    this.timer = setInterval(() => { this.refreshPhase(); this.refreshMoments() }, 60000)
  },
  refreshPhase() {
    const event = store.getMemberEvent(this.eventId)
    if (!event) return
    const key = date.phaseFor(event)
    const countdown = date.countdown(event.startAt)
    const countdownText = key === 'before' ? (countdown.days ? `还有 ${countdown.days} 天` : `还有 ${countdown.hours} 小时`) : key === 'during' ? '正在一起创造记忆' : '这段相聚已经收好'
    const selectedPhase = !this.data.actualPhase || this.data.selectedPhase === this.data.actualPhase ? key : this.data.selectedPhase
    const phase = PHASES.find(item => item.key === selectedPhase)
    this.setData({ phaseCaption: phase.caption, recordAction: phase.action, composerPlaceholder: phase.placeholder, countdownText, actualPhase: key, selectedPhase })
  },
  refreshMoments() {
    const event = store.getMemberEvent(this.eventId)
    if (!event) return
    const userId = store.getState().user.id
    const moments = (event.moments || []).filter(item => item.phaseAtCreation === this.data.selectedPhase && !item.deletedAt).sort((a, b) => b.createdAt - a.createdAt).map(item => ({ ...item, canEdit: item.authorId === userId, liked: (item.likedBy || []).includes(userId), likeCount: (item.likedBy || []).length, commentCount: (item.comments || []).length, timeLabel: formatMomentTime(item.createdAt), images: item.images || [] }))
    this.setData({ event: { ...event, moments: [] }, filteredMoments: moments })
    store.loadPhotos(this, moments, () => this.refreshMoments())
  },
  stopTimer() { if (this.timer) clearInterval(this.timer) },
  selectPhase(event) {
    if (this.data.composerOpen) return
    const phase = event.currentTarget.dataset.phase
    this.setData({ selectedPhase: phase, composerOpen: false, draftText: '', draftImages: [], selectedMood: '' })
    this.refreshMoments()
    const meta = PHASES.find(item => item.key === phase)
    this.setData({ phaseCaption: meta.caption, recordAction: meta.action, composerPlaceholder: meta.placeholder })
  },
  onDraftInput(event) { this.setData({ draftText: event.detail.value }) },
  selectMood(event) { this.setData({ selectedMood: event.currentTarget.dataset.mood }) },
  selectStop(event) {
    const index = Number(event.detail.value) - 1
    const stop = index >= 0 ? this.data.event.stops[index] : null
    this.setData({ selectedStopId: stop?.id || '', selectedStopName: stop?.name || '' })
  },
  openComposer() {
    this.setData({ composerOpen: true, editingMomentId: '', draftText: '', draftImages: [], selectedMood: '', selectedStopId: '', selectedStopName: '' })
  },
  manageMoment(event) {
    const moment = this.data.filteredMoments.find(item => item.id === event.currentTarget.dataset.id)
    if (!moment?.canEdit) return
    wx.showActionSheet({
      itemList: ['编辑这条动态', '删除这条动态'],
      success: async result => {
        if (result.tapIndex === 0) {
          if (moment.imagesPending || moment.imageLoadFailed) return wx.showToast({ title: '请等照片加载完成后再编辑', icon: 'none' })
          this.setData({
            composerOpen: true, editingMomentId: moment.id, draftText: moment.text || '', draftImages: moment.images || [],
            selectedMood: moment.mood || '', selectedStopId: moment.stopId || '', selectedStopName: moment.locationName || ''
          }, () => wx.pageScrollTo({ selector: '#timeline-composer', duration: 200 }))
        } else if (result.tapIndex === 1) {
          momentActions.confirmDeleteMoment(this.eventId, moment.id, () => this.refreshMoments())
        }
      }
    })
  },
  choosePhotos() {
    const count = 9 - this.data.draftImages.length
    if (count < 1 || this.data.submitting) return
    momentActions.choosePhotos({
      count, mediaType: ['image'], sourceType: ['album', 'camera'],
      success: async result => this.setData({ draftImages: this.data.draftImages.concat(result.tempFiles.map(file => file.tempFilePath)).slice(0, 9) })
    })
  },
  removePhoto(event) {
    if (this.data.submitting) return
    const index = Number(event.currentTarget.dataset.index)
    this.setData({ draftImages: this.data.draftImages.filter((_, photoIndex) => photoIndex !== index) })
  },
  async publishMoment() {
    if (this.data.submitting) return
    const text = this.data.draftText.trim()
    if (!text && !this.data.draftImages.length) {
      wx.showToast({ title: '写点文字或添加照片吧', icon: 'none' })
      return
    }
    const event = store.getMemberEvent(this.eventId)
    const user = store.getState()?.user
    const editingId = this.data.editingMomentId
    const editingMoment = event?.moments?.find(item => item.id === editingId && !item.deletedAt && item.authorId === user?.id)
    if (!event || (editingId && !editingMoment)) {
      wx.showToast({ title: '这条动态已不可编辑', icon: 'none' })
      return
    }
    const stop = (event.stops || []).find(item => item.id === this.data.selectedStopId)
    const mood = this.data.selectedMood
    this.setData({ submitting: true })
    let images
    try {
      images = await momentActions.saveImages(event.id, this.data.draftImages, editingMoment?.images)
    } catch (error) {
      this.setData({ submitting: false })
      wx.showToast({ title: '照片保存失败，请重试', icon: 'none' })
      return
    }
    const createdAt = Date.now()
    const content = { text, mood, stopId: stop?.id || '', locationName: stop?.name || '', images }
    const phaseAtCreation = editingMoment?.phaseAtCreation || date.phaseFor(event, createdAt)
    const saved = editingId
      ? await store.updateMoment(event.id, editingId, content, user.id)
      : await store.addMoment(event.id, {
          ...content, id: 'moment-' + createdAt + '-' + Math.random().toString(36).slice(2, 7),
          authorId: user.id, authorName: user.name, phaseAtCreation, createdAt, likedBy: [], comments: []
        }, user.id)
    this.setData({ submitting: false })
    if (!saved) {
      wx.showToast({ title: '动态保存失败，请重试', icon: 'none' })
      return
    }
    this.cancelComposer()
    this.setData({ selectedPhase: phaseAtCreation })
    this.refreshPhase()
    this.refreshMoments()
    wx.showToast({ title: editingId ? '修改已保存' : '已发布动态', icon: 'success' })
  },
  async togglePreparation(event) {
    if (await store.togglePreparation(this.eventId, event.currentTarget.dataset.id)) this.refreshMoments()
    else wx.showToast({ title: '准备事项更新失败', icon: 'none' })
  },
  managePreparation(event) {
    const id = event.currentTarget.dataset.id
    const item = (this.data.event.prepItems || []).find(entry => entry.id === id)
    if (!item) {
      this.writePreparation()
      return
    }
    wx.showActionSheet({
      itemList: ['编辑准备事项', '删除准备事项'],
      success: async result => {
        if (result.tapIndex === 0) this.writePreparation(item)
        else wx.showModal({
          title: '删除这项准备？',
          confirmText: '删除',
          success: async confirmation => {
            if (!confirmation.confirm) return
            if (await store.deletePreparation(this.eventId, id, store.getState()?.user?.id)) this.refreshMoments()
            else wx.showToast({ title: '准备事项删除失败', icon: 'none' })
          }
        })
      }
    })
  },
  writePreparation(item) {
    wx.showModal({
      title: item ? '编辑准备事项' : '添加准备事项',
      editable: true,
      content: item?.title || '',
      placeholderText: '输入准备事项',
      confirmText: '保存',
      success: async result => {
        if (!result.confirm) return
        const title = (result.content || '').trim()
        if (!title || title.length > 60) {
          wx.showToast({ title: '请输入 1 至 60 字', icon: 'none' })
          return
        }
        if (await store.savePreparation(this.eventId, item?.id, title, store.getState()?.user?.id)) this.refreshMoments()
        else wx.showToast({ title: '准备事项保存失败', icon: 'none' })
      }
    })
  },
  previewImage(event) {
    const moment = this.data.filteredMoments.find(item => item.id === event.currentTarget.dataset.moment)
    wx.previewImage({ current: event.currentTarget.dataset.current, urls: moment?.images || [event.currentTarget.dataset.current] })
  },
  async toggleLike(event) {
    const saved = await store.toggleMomentLike(this.eventId, event.currentTarget.dataset.id, store.getState().user.id)
    if (saved) this.refreshMoments()
  },
  addComment(event) { momentActions.openComments(this.eventId, event.currentTarget.dataset.id) },
  cancelComposer() {
    if (!this.data.submitting) this.setData({ composerOpen: false, draftText: '', draftImages: [], selectedMood: '', selectedStopId: '', selectedStopName: '', editingMomentId: '' })
  },
  openDuring() { navigation.openPage(navigation.eventUrl('during', this.eventId)) },
  goBack() {
    if (this.data.composerOpen) this.cancelComposer()
    else navigation.back()
  },
  editEvent() { navigation.openPage(navigation.eventUrl('event-form', this.eventId)) },
  openInvite() { navigation.openPage(navigation.eventUrl('invite', this.eventId)) },
  deleteEvent() {
    if (!this.data.isCreator) return
    wx.showModal({
      title: '删除这场相聚？',
      content: '这场相聚的倒计时、动态、回应和记忆会一起移除。',
      confirmText: '删除',
      confirmColor: '#ad2b55',
      success: async result => {
        if (!result.confirm) return
        if (await store.deleteEvent(this.eventId, store.getState()?.user?.id)) {
          wx.showToast({ title: '事件已删除', icon: 'success' })
          navigation.back()
        } else {
          wx.showToast({ title: '事件删除失败', icon: 'none' })
        }
      }
    })
  }
})
