const store = require('../../utils/store')
const themeManager = require('../../utils/theme-manager')
const system = require('../../utils/system')
const date = require('../../utils/date')
const flow = require('../../utils/flow')
const navigation = require('../../utils/navigation')
const momentActions = require('../../utils/moment-actions')
const commentView = require('../../utils/comment-view')
const { renderEmoji, splitGraphemes, firstGrapheme } = require('../../utils/emoji')
const ai = require('../../utils/ai')

const PHASE_LABELS = { before: '期待中', during: '见面中', after: '回味中' }
const BOOKMARKS_KEY = 'shiguang-bookmarked-moments'

function bookmarkStorageKey(userId) {
  return BOOKMARKS_KEY + ':' + userId
}

function formatTime(timestamp) {
  const minutes = Math.floor((Date.now() - timestamp) / 60000)
  if (!Number.isFinite(minutes)) return ''
  if (minutes >= 0 && minutes < 60) return minutes < 1 ? '刚刚' : `${minutes}分钟前`
  if (minutes >= 60 && minutes < 1440) return `${Math.floor(minutes / 60)}小时前`
  return date.formatDate(timestamp, { time: true })
}

function summarizeText(text) {
  const trimmed = renderEmoji((text || '').trim())
  const singleLine = trimmed.replace(/\s+/g, ' ')
  const characters = splitGraphemes(singleLine)
  const hasLongText = characters.length > 36 || trimmed.split('\n').length > 3
  return { hasLongText, textPreview: hasLongText ? `${characters.slice(0, 36).join('')}…` : trimmed }
}

Page({
  data: {
    hydrated: false,
    groups: [], selectedGroupId: '', onlyBookmarks: false, moments: [],
    topInset: 32, menuHeight: 32, menuLeft: 0, themeClass: '',
    composerOpen: false, composerKeyboardHeight: 0, editingMomentId: '', draftText: '', draftImages: [],
    selectedMood: '', moods: ['期待', '开心', '平静', '感动'], submitting: false,
    targetEventId: '', targetEventIndex: 0, targetTitle: '选择一场相聚', targetPhaseLabel: '',
    targetOptions: [], stopOptions: [], selectedStopIndex: 0, selectedStopId: '', historicalStop: null,
    selfAvatarId: '', selfAvatarLabel: '我',
    commentSheetOpen: false, commentSheetEventId: '', commentSheetMomentId: '', commentSheetCount: 0,
    commentThreads: [], expandedThreads: {}, commentDraft: '', commentCanSend: false,
    commentTargetId: '', commentMode: '', commentTargetLabel: '', commentFocus: false,
    commentBusy: false, commentKeyboardHeight: 0,
    quickEmojis: ['😊', '🥰', '😂', '🥹', '👏', '✨']
  },
  onLoad() {
    this.updateHeaderLayout()
    this.hydrateFromCache()
  },
  onResize() { this.updateHeaderLayout() },
  hydrateFromCache() {
    if (store.getState()?.user?.id) {
      themeManager.applyPageTheme(this)
      this.load()
    }
  },
  openAICompanion() {
    this.getTabBar()?.openAssistant?.()
  },
  updateHeaderLayout() {
    let menu
    try { menu = wx.getMenuButtonBoundingClientRect() } catch (_) {}
    this.setData({
      topInset: menu?.top > 0 ? menu.top : system.topInset(),
      menuHeight: menu?.height > 0 ? menu.height : 32,
      menuLeft: menu?.left > 0 ? menu.left : 0
    })
  },
  onReady() { this.syncTabBarCover() },
  async onPullDownRefresh() {
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },
  async onShow() {
    this.getTabBar()?.setSelected(1)
    this.hydrateFromCache()
    const synced = await store.refresh()
    const stack = getCurrentPages()
    if (stack[stack.length - 1] !== this) return
    this.setData({ syncFailed: !synced, hydrated: true })
    if (!synced) {
      if (this.stopTimer) this.stopTimer()
      return
    }

    themeManager.applyPageTheme(this)
    this.load()
    this.getTabBar()?.setSelected(1)
    this.syncTabBarCover()
    const app = getApp()
    const action = app.globalData.pendingAddAction
    if (action?.type === 'moment') {
      app.globalData.pendingAddAction = null
      this.handleAddAction(action)
    }
  },
  syncTabBarCover() { this.getTabBar()?.setCovered(Boolean(this.data.composerOpen || this.data.commentSheetOpen)) },
  load() {
    const state = store.getState() || { user: {}, companions: [] }
    const events = store.getMemberEvents(state.user.id)
    const groups = events.map(event => ({ id: event.id, name: renderEmoji(event.title || '') }))
    const selectedGroupId = groups.some(group => group.id === this.data.selectedGroupId) ? this.data.selectedGroupId : ''
    const targetOptions = [{ id: '', title: '选择一场相聚' }, ...events.map(event => {
      const phase = date.phaseFor(event)
      return { id: event.id, title: renderEmoji(event.title || ''), phaseLabel: PHASE_LABELS[phase] }
    })]
    const resolvedTargetId = flow.resolveComposerTarget(events, this.data.targetEventId, '')
    const target = targetOptions.find(event => event.id === resolvedTargetId)
    const displayState = new Map(this.data.moments.map(moment => [moment.key, moment]))
    const bookmarks = new Set(state.user.id ? wx.getStorageSync(bookmarkStorageKey(state.user.id)) || [] : [])
    const moments = events
      .filter(event => !selectedGroupId || event.id === selectedGroupId)
      .flatMap(event => (event.moments || []).filter(moment => !moment.deletedAt).map(moment => {
        const key = `${event.id}:${moment.id}`
        const previous = displayState.get(key)
        const images = moment.images || []
        const commentRows = commentView.commentRows(moment, state.user.id)
        const authorName = renderEmoji(moment.authorName || '搭子')
        const renderedText = renderEmoji(moment.text || '')
        return {
          ...moment,
          rawText: moment.text || '',
          text: renderedText,
          authorName,
          canEdit: moment.authorId === state.user.id,
          key,
          eventId: event.id,
          groupName: renderEmoji(event.title || ''),
          locationName: renderEmoji(moment.locationName || ''),
          avatarLabel: firstGrapheme(authorName, '友'),
          images,
          liked: (moment.likedBy || []).includes(state.user.id),
          likeCount: (moment.likedBy || []).length,
          commentCount: commentView.visibleCommentCount(moment),
          commentRows: commentView.commentRows(moment, state.user.id),
          previewComments: commentRows.slice(0, 2),
          timeLabel: formatTime(moment.createdAt),
          ...summarizeText(renderedText),
          imageIndex: Math.min(previous?.imageIndex || 0, Math.max(0, images.length - 1)),
          expanded: previous?.expanded || false,
          bookmarked: bookmarks.has(key)
        }
      }))
      .filter(moment => !this.data.onlyBookmarks || moment.bookmarked)
      .sort((left, right) => right.createdAt - left.createdAt)
    const stops = events.find(event => event.id === resolvedTargetId)?.stops || []
    const stopOptions = [{ id: '', name: '不关联地点' }, ...stops]
    const historicalStop = this.data.historicalStop
    if (historicalStop && !stops.some(stop => stop.id === historicalStop.id)) stopOptions.push(historicalStop)
    const stopIndex = stopOptions.findIndex(stop => stop.id === this.data.selectedStopId)
    const selfName = renderEmoji(state.user?.name || '我')
    this.setData({
      hydrated: true,
      groups, selectedGroupId, moments, targetOptions, stopOptions,
      targetEventId: resolvedTargetId,
      targetEventIndex: targetOptions.findIndex(event => event.id === resolvedTargetId),
      targetTitle: target.title,
      targetPhaseLabel: target.phaseLabel || '',
      selectedStopIndex: Math.max(0, stopIndex),
      selfAvatarId: state.user?.id || '',
      selfAvatarLabel: firstGrapheme(selfName, '我')
    })
    const avatarIds = [state.user?.id].filter(Boolean)
    moments.forEach(moment => {
      if (!moment.authorRemoved && moment.authorId) avatarIds.push(moment.authorId)
      ;(moment.commentRows || []).forEach(c => { if (!c.deletedAt && !c.authorRemoved && c.authorId) avatarIds.push(c.authorId) })
    })
    store.showAvatars?.(this, [...new Set(avatarIds)])
    store.loadPhotos(this, moments, () => this.load())
    if (this.data.commentSheetOpen) this.refreshCommentSheet()
  },
  toggleBookmarkFilter() {
    this.setData({ onlyBookmarks: !this.data.onlyBookmarks })
    this.load()
  },
  selectGroup(event) {
    const selectedGroupId = event.currentTarget.dataset.id || ''
    if (selectedGroupId === this.data.selectedGroupId) return
    this.setData({ selectedGroupId })
    this.load()
    wx.pageScrollTo({ scrollTop: 0, duration: 0 })
  },
  selectTarget(event) {
    const targetEventId = this.data.targetOptions[Number(event.detail.value)]?.id || ''
    this.setData({ targetEventId, selectedStopIndex: 0, selectedStopId: '' })
    this.load()
  },
  selectStop(event) {
    const selectedStopIndex = Number(event.detail.value)
    this.setData({ selectedStopIndex, selectedStopId: this.data.stopOptions[selectedStopIndex]?.id || '' })
  },
  openEvent(event) { this.openEventFor(event.currentTarget.dataset.eventId) },
  openEventFor(eventId) {
    navigation.openPage(navigation.eventUrl('event', eventId))
  },
  handleAddAction(action) {
    if (action.type !== 'moment') return
    this.composerReturnTab = action.returnTab || ''
    this.momentRequestId = momentActions.newRequestId()
    this.setData({ composerOpen: true, targetEventId: action.eventId || '', selectedStopIndex: 0, selectedStopId: '', historicalStop: null })
    this.syncTabBarCover()
    this.load()
  },
  closeComposer() {
    if (this.data.submitting) return
    const returnTab = this.composerReturnTab
    this.resetComposer()
    if (returnTab) wx.switchTab({ url: returnTab })
  },
  resetComposer() {
    this.composerReturnTab = ''
    this.setData({ composerOpen: false, composerKeyboardHeight: 0, editingMomentId: '', draftText: '', draftImages: [], selectedMood: '', targetEventId: '', selectedStopIndex: 0, selectedStopId: '', historicalStop: null })
    this.syncTabBarCover()
  },
  onComposerKeyboardChange(event) {
    if (this.data.composerOpen) this.setData({ composerKeyboardHeight: event.detail.height || 0 })
  },
  onComposerBlur() { this.setData({ composerKeyboardHeight: 0 }) },
  onDraftInput(event) { this.setData({ draftText: event.detail.value }) },
  selectMood(event) {
    const mood = event.currentTarget.dataset.mood
    this.setData({ selectedMood: this.data.selectedMood === mood ? '' : mood })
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
    const event = store.getMemberEvent(this.data.targetEventId)
    if (!event) { wx.showToast({ title: '请先选择要记录的相聚', icon: 'none' }); return }
    const text = this.data.draftText.trim()
    if (!text && !this.data.draftImages.length) { wx.showToast({ title: '写点文字或添加照片吧', icon: 'none' }); return }
    const user = store.getState().user
    const editingId = this.data.editingMomentId
    const existing = event.moments?.find(item => item.id === editingId && !item.deletedAt && item.authorId === user.id)
    if (editingId && !existing) { wx.showToast({ title: '这条动态已不可编辑', icon: 'none' }); return }
    const stopId = this.data.selectedStopId || ''
    if (stopId && stopId !== existing?.stopId && !event.stops?.some(stop => stop.id === stopId)) {
      wx.showToast({ title: '地点已变更，请重新选择', icon: 'none' })
      return
    }
    const requestId = this.momentRequestId ||= momentActions.newRequestId()
    const mood = this.data.selectedMood
    this.setData({ submitting: true })
    let images = this.data.draftImages.filter(path => typeof path === 'string' && path.startsWith('cloud://'))
    if (images.length !== this.data.draftImages.length) {
      try {
        images = await momentActions.saveImages(event.id, this.data.draftImages, requestId)
      } catch (error) {
        this.setData({ submitting: false })
        momentActions.publishError(error.publicMessage ? new Error(error.publicMessage) : error)
        return
      }
    }
    const createdAt = Date.now()
    const content = { text, mood, stopId, locationName: this.data.stopOptions.find(stop => stop.id === stopId)?.name || '', images }
    const saved = editingId
      ? await store.updateMoment(event.id, editingId, content, user.id)
      : await store.addMoment(event.id, {
        ...content, id: requestId,
        authorId: user.id, authorName: user.name, phaseAtCreation: date.phaseFor(event, createdAt), createdAt, likedBy: [], comments: []
      }, user.id)
    this.setData({ submitting: false })
    if (!saved) return
    this.resetComposer()
    if (!editingId) this.setData({ onlyBookmarks: false })
    if (this.data.selectedGroupId) this.setData({ selectedGroupId: event.id })
    this.load()
    if (!editingId) {
      wx.pageScrollTo({ scrollTop: 0, duration: 0 })
      ai.claimHeartTask({ eventId: event.id, taskType: 'social' }).catch(() => {})
    }
    if (!saved.refreshRequired || saved.state) wx.showToast({ title: editingId ? '修改已保存' : '已发布动态', icon: 'none' })
  },
  changePhoto(event) {
    const index = this.data.moments.findIndex(moment => moment.key === event.currentTarget.dataset.key)
    if (index >= 0 && this.data.moments[index].imageIndex !== event.detail.current) {
      this.setData({ [`moments[${index}].imageIndex`]: event.detail.current })
    }
  },
  previewPhoto(event) {
    const { key, src } = event.currentTarget.dataset
    const moment = this.data.moments.find(item => item.key === key)
    if (moment) wx.previewImage({ current: src, urls: moment.images })
  },
  toggleText(event) {
    const index = this.data.moments.findIndex(moment => moment.key === event.currentTarget.dataset.key)
    if (index >= 0) this.setData({ [`moments[${index}].expanded`]: !this.data.moments[index].expanded })
  },
  toggleBookmark(event) {
    const key = event.currentTarget.dataset.key
    const index = this.data.moments.findIndex(moment => moment.key === key)
    if (index < 0) return
    const userId = store.getState()?.user?.id
    if (!userId) return
    const storageKey = bookmarkStorageKey(userId)
    const bookmarks = new Set(wx.getStorageSync(storageKey) || [])
    const saved = !bookmarks.has(key)
    if (saved) bookmarks.add(key)
    else bookmarks.delete(key)
    try {
      wx.setStorageSync(storageKey, [...bookmarks])
      this.load()
      wx.showToast({ title: saved ? '已收藏到本机' : '已取消收藏', icon: 'none' })
    } catch {
      wx.showToast({ title: '保存失败，请重试', icon: 'none' })
    }
  },
  openPostMenu(event) {
    const moment = this.data.moments.find(item => item.key === event.currentTarget.dataset.key)
    if (!moment || moment.authorId !== store.getState()?.user?.id) return
    const actions = [
      { label: '编辑', run: () => this.editMoment(moment) },
      { label: '删除', run: () => momentActions.confirmDeleteMoment(moment.eventId, moment.id, () => this.load()) }
    ]
    wx.showActionSheet({ itemList: actions.map(action => action.label), success: async result => actions[result.tapIndex]?.run() })
  },
  editMoment(moment) {
    if (moment.imagesPending || moment.imageLoadFailed) return wx.showToast({ title: '请等照片加载完成后再编辑', icon: 'none' })
    this.composerReturnTab = ''
    this.momentRequestId = momentActions.newRequestId()
    this.setData({
      composerOpen: true, targetEventId: moment.eventId, editingMomentId: moment.id,
      draftText: moment.rawText ?? moment.text ?? '', draftImages: moment.images || [], selectedMood: moment.mood || '',
      selectedStopId: moment.stopId || '', historicalStop: moment.stopId ? { id: moment.stopId, name: moment.locationName || '原地点' } : null
    })
    this.load()
    this.syncTabBarCover()
  },
  async toggleLike(event) {
    const { eventId, id } = event.currentTarget.dataset
    const moment = this.data.moments.find(item => item.id === id && item.eventId === eventId)
    const wasLiked = Boolean(moment?.liked)
    await momentActions.setMomentLike(this, eventId, moment, () => this.load())
    if (!wasLiked && eventId) ai.claimHeartTask({ eventId, taskType: 'social' }).catch(() => {})
  },
  addComment(event) {
    this.openCommentSheet(event)
  },
  openCommentSheet(event) {
    const { eventId, id, focus } = event.currentTarget.dataset
    if (!eventId || !id) return
    this.commentRequestId = ''
    this.setData({
      commentSheetOpen: true,
      commentSheetEventId: eventId,
      commentSheetMomentId: id,
      expandedThreads: {},
      commentDraft: '',
      commentCanSend: false,
      commentTargetId: '',
      commentMode: '',
      commentTargetLabel: '',
      commentKeyboardHeight: 0,
      commentFocus: Boolean(focus)
    })
    this.refreshCommentSheet()
    this.syncTabBarCover()
  },
  refreshCommentSheet() {
    const { commentSheetEventId, commentSheetMomentId } = this.data
    const state = store.getState() || { user: {} }
    const event = store.getMemberEvent(commentSheetEventId)
    const moment = event?.moments?.find(item => item.id === commentSheetMomentId && !item.deletedAt)
    if (!moment) {
      this.closeCommentSheet()
      return
    }
    const threads = commentView.commentThreads(moment, state.user?.id)
    const count = commentView.visibleCommentCount(moment)
    this.setData({ commentThreads: threads, commentSheetCount: count })
    const ids = []
    threads.forEach(t => {
      if (!t.deletedAt && !t.authorRemoved && t.authorId) ids.push(t.authorId)
      ;(t.replies || []).forEach(r => { if (!r.authorRemoved && r.authorId) ids.push(r.authorId) })
    })
    if (ids.length) store.showAvatars?.(this, [...new Set(ids)])
  },
  closeCommentSheet() {
    if (this.data.commentBusy) return
    this.commentRequestId = ''
    this.setData({
      commentSheetOpen: false,
      commentFocus: false,
      commentKeyboardHeight: 0,
      commentDraft: '',
      commentCanSend: false,
      commentTargetId: '',
      commentMode: '',
      commentTargetLabel: ''
    })
    this.syncTabBarCover()
  },
  toggleThreadExpand(event) {
    const id = event.currentTarget.dataset.id
    if (!id) return
    const next = { ...(this.data.expandedThreads || {}), [id]: !this.data.expandedThreads?.[id] }
    this.setData({ expandedThreads: next })
  },
  findSheetComment(commentId) {
    for (const thread of (this.data.commentThreads || [])) {
      if (thread.id === commentId) return thread
      const reply = (thread.replies || []).find(item => item.id === commentId)
      if (reply) return reply
    }
    return null
  },
  chooseSheetCommentTarget(event) {
    if (this.data.commentBusy) return
    const { id, mode } = event.currentTarget.dataset
    const comment = this.findSheetComment(id)
    if (!comment || comment.deletedAt || (mode === 'edit' && !comment.mine) || (mode === 'reply' && comment.mine)) return
    this.commentRequestId = ''
    this.setData({
      commentTargetId: id,
      commentMode: mode,
      commentTargetLabel: comment.authorName,
      commentDraft: mode === 'edit' ? (comment.text || comment.displayText || '') : '',
      commentCanSend: mode === 'edit',
      commentFocus: true
    })
  },
  resetSheetCommentInput() {
    this.commentRequestId = ''
    this.setData({ commentDraft: '', commentCanSend: false, commentTargetId: '', commentMode: '', commentTargetLabel: '', commentFocus: false })
  },
  onSheetCommentInput(event) {
    const value = event.detail.value
    this.setData({ commentDraft: value, commentCanSend: Boolean((value || '').trim()) })
  },
  appendQuickEmoji(event) {
    if (this.data.commentBusy) return
    const emoji = event.currentTarget.dataset.emoji || ''
    if (!emoji) return
    const next = (this.data.commentDraft || '') + emoji
    if (next.length > 500) return
    this.setData({ commentDraft: next, commentCanSend: Boolean(next.trim()) })
  },
  onSheetKeyboardChange(event) {
    if (this.data.commentSheetOpen) this.setData({ commentKeyboardHeight: event.detail.height || 0 })
  },
  onSheetCommentBlur() {
    this.setData({ commentKeyboardHeight: 0, commentFocus: false })
  },
  async submitSheetComment() {
    const text = (this.data.commentDraft || '').trim()
    const { commentSheetEventId, commentSheetMomentId, commentMode, commentTargetId, commentBusy } = this.data
    if (!text || commentBusy || !commentSheetEventId || !commentSheetMomentId) return
    const user = store.getState()?.user
    if (!user) return
    const requestId = this.commentRequestId ||= momentActions.newRequestId()
    this.setData({ commentBusy: true })
    try {
      const saved = commentMode === 'edit'
        ? await store.updateMomentComment(commentSheetEventId, commentSheetMomentId, commentTargetId, user.id, text)
        : await store.addMomentComment(commentSheetEventId, commentSheetMomentId, { id: user.id, name: user.name }, text, commentTargetId || '', requestId)
      if (saved) {
        this.resetSheetCommentInput()
        this.load()
        if (commentMode !== 'edit' && commentSheetEventId) {
          ai.claimHeartTask({ eventId: commentSheetEventId, taskType: 'social' }).catch(() => {})
        }
      } else {
        wx.showToast({ title: '评论未能保存，请重试', icon: 'none' })
      }
    } finally {
      this.setData({ commentBusy: false })
    }
  },
  async likeSheetComment(event) {
    if (this.likingSheetComment) return
    const comment = this.findSheetComment(event.currentTarget.dataset.id)
    if (!comment || comment.deletedAt) return
    this.likingSheetComment = true
    try {
      if (await store.setCommentLike(this.data.commentSheetEventId, this.data.commentSheetMomentId, comment.id, !comment.liked)) {
        this.load()
      }
    } finally {
      this.likingSheetComment = false
    }
  },
  deleteSheetComment(event) {
    const id = event.currentTarget.dataset.id
    const comment = this.findSheetComment(id)
    if (!comment?.mine || comment.deletedAt || this.data.commentBusy) return
    const confirmColor = themeManager.isDarkMode() ? '#FF6672' : '#ED4956'
    wx.showModal({
      title: '删除这条评论？',
      confirmText: '删除',
      confirmColor,
      success: async result => {
        if (!result.confirm || this.data.commentBusy) return
        this.setData({ commentBusy: true })
        try {
          if (await store.deleteMomentComment(this.data.commentSheetEventId, this.data.commentSheetMomentId, id, store.getState()?.user?.id)) {
            if (id === this.data.commentTargetId) this.resetSheetCommentInput()
            this.load()
          } else {
            wx.showToast({ title: '删除失败，请重试', icon: 'none' })
          }
        } finally {
          this.setData({ commentBusy: false })
        }
      }
    })
  },
  openMomentDetail(event) {
    const { eventId, id } = event.currentTarget.dataset
    this.openMoment(eventId, id)
  },
  openMoment(eventId, momentId, focusComments = false) { navigation.openPage(navigation.momentUrl(eventId, momentId, focusComments)) },
  noop() {}
})
