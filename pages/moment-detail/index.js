const store = require('../../utils/store')
const themeManager = require('../../utils/theme-manager')
const date = require('../../utils/date')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')
const momentActions = require('../../utils/moment-actions')
const commentView = require('../../utils/comment-view')
const { renderEmoji, firstGrapheme } = require('../../utils/emoji')
const ai = require('../../utils/ai')

Page({
  data: { loading: true, syncFailed: false, event: {}, moment: {}, comments: [], profileAvatars: {}, commentCount: 0, imageIndex: 0, topInset: 32, themeClass: '', commentDraft: '', canSend: false, commentMode: '', commentTarget: '', targetLabel: '', commentFocus: false, keyboardHeight: 0, commentBusy: false },
  onLoad(options) {
    this.eventId = options.eventId || options.id || ''
    this.momentId = options.momentId || ''
    this.focusComments = options.focusComments === '1'
    this.setData({ topInset: system.contentTopInset() })
  },
  async onPullDownRefresh() {
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },
  async onShow() {
    const synced = await store.refresh()
    if (getCurrentPages().slice(-1)[0] !== this) return
    if (!synced) return this.setData({ loading: false, syncFailed: true })
    this.setData({ syncFailed: false, loading: false, themeClass: themeManager.getThemeClass() })
    this.loadMoment()
    if (this.focusComments && !this.didFocusComments) {
      this.didFocusComments = true
      wx.nextTick(() => {
        wx.pageScrollTo({ selector: '#comments-section', duration: 220 })
        if (this.data.moment.id) this.setData({ commentFocus: true })
      })
    }
  },
  onUnload() {},
  loadMoment() {
    const event = store.getMemberEvent(this.eventId)
    const source = event?.moments?.find(item => item.id === this.momentId && !item.deletedAt)
    if (!event || !source) return this.setData({ event: event || {}, moment: {}, comments: [], commentCount: 0 })
    const userId = store.getState()?.user?.id
    const previousIndex = this.data.imageIndex
    const authorName = renderEmoji(source.authorName || '朋友')
    const moment = {
      ...source,
      text: renderEmoji(source.text || ''),
      authorName,
      locationName: renderEmoji(source.locationName || ''),
      images: source.images || [],
      avatarLabel: firstGrapheme(authorName, '友'),
      timeLabel: Number.isFinite(source.createdAt) ? date.formatDate(source.createdAt, { year: true, time: true }) : '',
      canEdit: source.authorId === userId, liked: (source.likedBy || []).includes(userId), likeCount: (source.likedBy || []).length
    }
    const comments = commentView.commentRows(source, userId)
    this.setData({ event: { ...event, title: renderEmoji(event.title || '') }, moment, comments, commentCount: commentView.visibleCommentCount(source), imageIndex: Math.min(previousIndex, Math.max(0, moment.images.length - 1)) })
    store.showAvatars?.(this, [moment.authorId].concat(comments.filter(item => item.authorId && !item.authorRemoved).map(item => item.authorId)))
    store.loadPhotos(this, [moment], () => this.loadMoment())
  },
  onCommentInput(event) {
    const commentDraft = event.detail.value
    this.setData({ commentDraft, canSend: Boolean(commentDraft.trim()) })
  },
  onKeyboardHeightChange(event) { this.setData({ keyboardHeight: event.detail.height || 0 }) },
  onCommentBlur() { this.setData({ keyboardHeight: 0, commentFocus: false }) },
  chooseCommentTarget(event) {
    if (this.data.commentBusy) return
    const id = event.currentTarget.dataset.id
    const mode = event.currentTarget.dataset.mode
    const comment = this.data.comments.find(item => item.id === id)
    if (!comment || comment.deletedAt || (mode === 'edit' && !comment.mine) || (mode === 'reply' && comment.mine)) return
    this.commentRequestId = ''
    this.setData({ commentTarget: id, commentMode: mode, targetLabel: comment.authorName, commentDraft: mode === 'edit' ? comment.text : '', canSend: mode === 'edit', commentFocus: true })
  },
  resetCommentInput() {
    this.commentRequestId = ''
    this.setData({ commentDraft: '', canSend: false, commentMode: '', commentTarget: '', targetLabel: '', commentFocus: false })
  },
  async submitComment() {
    const text = (this.data.commentDraft || '').trim()
    if (!text || this.data.commentBusy || !this.data.moment.id) return
    const user = store.getState()?.user
    if (!user) return
    const requestId = this.commentRequestId ||= momentActions.newRequestId()
    this.setData({ commentBusy: true })
    try {
      const saved = this.data.commentMode === 'edit'
        ? await store.updateMomentComment(this.eventId, this.momentId, this.data.commentTarget, user.id, text)
        : await store.addMomentComment(this.eventId, this.momentId, { id: user.id, name: user.name }, text, this.data.commentTarget || '', requestId)
      if (saved) {
        this.resetCommentInput()
        this.loadMoment()
        if (this.data.commentMode !== 'edit' && this.eventId) {
          ai.claimHeartTask({ eventId: this.eventId, taskType: 'social' }).catch(() => {})
        }
      }
      else wx.showToast({ title: '评论未能保存，请重试', icon: 'none' })
    } finally { this.setData({ commentBusy: false }) }
  },
  async likeComment(event) {
    if (this.likingComment) return
    const comment = this.data.comments.find(item => item.id === event.currentTarget.dataset.id)
    if (!comment || comment.deletedAt) return
    this.likingComment = true
    try {
      if (await store.setCommentLike(this.eventId, this.momentId, comment.id, !comment.liked)) this.loadMoment()
    } finally { this.likingComment = false }
  },
  deleteComment(event) {
    const id = event.currentTarget.dataset.id
    const comment = this.data.comments.find(item => item.id === id)
    if (!comment?.mine || comment.deletedAt || this.data.commentBusy) return
    const confirmColor = themeManager.isDarkMode() ? '#FF6672' : '#ED4956'
    wx.showModal({ title: '删除这条评论？', confirmText: '删除', confirmColor, success: async result => {
      if (!result.confirm || this.data.commentBusy) return
      this.setData({ commentBusy: true })
      try {
        if (await store.deleteMomentComment(this.eventId, this.momentId, id, store.getState()?.user?.id)) {
          if (id === this.data.commentTarget) this.resetCommentInput()
          this.loadMoment()
        } else wx.showToast({ title: '删除失败，请重试', icon: 'none' })
      } finally { this.setData({ commentBusy: false }) }
    } })
  },
  async toggleMomentLike() {
    const moment = this.data.moment
    await momentActions.setMomentLike(this, this.eventId, moment, () => this.loadMoment())
  },
  changePhoto(event) { this.setData({ imageIndex: event.detail.current }) },
  previewPhoto(event) { wx.previewImage({ current: event.currentTarget.dataset.src, urls: this.data.moment.images || [] }) },
  manageMoment() {
    if (!this.data.moment.canEdit) return
    wx.showActionSheet({ itemList: ['编辑', '删除'], success: result => {
      if (result.tapIndex === 0) navigation.openPage(`${navigation.eventUrl('event', this.eventId)}&editMomentId=${encodeURIComponent(this.momentId)}`)
      else if (result.tapIndex === 1) momentActions.confirmDeleteMoment(this.eventId, this.momentId, () => navigation.back())
    } })
  },
  openEvent() { navigation.openPage(navigation.eventUrl('event', this.eventId)) },
  goBack() { navigation.back('/pages/dynamic/index') }
})
