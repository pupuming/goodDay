const { loadGallery, galleryError } = require('../../utils/cover-gallery')
const deletion = require('../../utils/event-deletion')
const invitation = require('../../utils/invitation')
const store = require('../../utils/store')
const themeManager = require('../../utils/theme-manager')
const date = require('../../utils/date')
const system = require('../../utils/system')
const flow = require('../../utils/flow')
const navigation = require('../../utils/navigation')
const momentActions = require('../../utils/moment-actions')
const commentView = require('../../utils/comment-view')
const { renderEmoji, firstGrapheme } = require('../../utils/emoji')
const ai = require('../../utils/ai')

const PHASES = [
  { key: 'before', label: '事前准备', caption: '一起期待', action: '记录一件期待的事', placeholder: '写下期待、准备，或想和大家商量的事…' },
  { key: 'during', label: '见面中', caption: '此刻正在发生', action: '记录此刻', placeholder: '写下此刻看到的、听到的，或一起做的事…' },
  { key: 'after', label: '事后回味', caption: '把能量收好', action: '留下这次的回味', placeholder: '这次相聚给你留下了什么？' }
]

function formatMomentTime(timestamp) {
  const year = date.businessDay(timestamp).slice(0, 4)
  const currentYear = date.businessDay().slice(0, 4)
  return [date.formatDate(timestamp, { year: year !== currentYear }), date.businessTime(timestamp)].join(' ')
}

Page({
  deleteEvent: deletion.request,
  verifyDeletion: deletion.verify,
  dismissPendingDeletion: deletion.dismiss,
  retryInvite: invitation.retry,
  onShareAppMessage(event) {
    if (!this.data.shareExpiresAt || this.data.shareExpiresAt <= Date.now()) {
      wx.showToast({ title: '邀请码已过期，正在更新', icon: 'none' })
      invitation.prepare(this, this.eventId)
      return { title: 'gooddays', path: '/pages/home/index' }
    }
    return invitation.share.call(this, event)
  },
  data: {
    loadState: 'loading', event: {}, phases: PHASES, selectedPhase: 'before', filteredMoments: [], composerOpen: false, draftText: '', draftImages: [], moods: ['期待', '开心', '平静', '感动'], selectedMood: '', selectedStopId: '', stopOptions: [], editingMomentId: '', submitting: false, isCreator: false, currentUserId: '', memberNames: '', eventRange: '', routeLabel: '', countdownText: '', phaseCaption: '', composerPlaceholder: '', recordAction: '', actualPhase: '', topInset: 32, themeClass: '',
    aiPrepLoading: false, aiPrepOpen: false, aiPrepItems: [], aiPrepSelected: {}, aiPrepSaving: false, aiChallenges: [],
    aiCaptionLoading: false, aiCaptionIdeas: [],
    aiRecapOpen: false, aiRecapLoading: false, aiRecapTone: 'editorial', aiRecapTones: ai.RECAP_TONE_OPTIONS, aiRecap: null,
    aiVoiceLoading: false, aiVoicePlaying: false, aiVoiceKey: 'warm_female', aiVoiceDuration: ''
  },
  onLoad(options) {
    this.eventId = options.id || ''
    this.pendingCommentId = this.eventId && options.commentId
    this.pendingEditMomentId = options.editMomentId || ''
    this.setData({ topInset: system.contentTopInset() })
  },
  onEventCoverError: galleryError,
  async onPullDownRefresh() {
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },
  async onShow() {
    this.coverHidden = false
    if (this.gallery?.retry) this.gallery = null
    if (this.data.deleteStage) return this.verifyDeletion()
    if (this.data.loadState === 'error') this.setData({ loadState: 'loading' })
    const synced = await store.refresh()
    const stack = getCurrentPages()
    if (stack[stack.length - 1] !== this) return
    if (!synced) {
      this.setData({ loadState: 'error' })
      this.stopTimer()
      return
    }

    themeManager.applyPageTheme(this)
    if (!this.eventId) this.eventId = flow.resolveEventId('', store.getActiveEventId(), store.getMemberEvents())
    this.loadEvent()
    this.setData({ loadState: 'ready' })
    invitation.prepare(this, this.eventId)
  },
  onHide() { this.coverHidden = true; this.stopTimer(); this.stopEventVoice() },
  onUnload() { deletion.dispose(this); this.stopTimer(); this.destroyEventVoice() },
  loadEvent() {
    const event = store.getMemberEvent(this.eventId)
    if (!event) {
      this.setData({ event: {}, filteredMoments: [] })
      return
    }
    const phase = date.phaseFor(event)
    const userId = store.getState().user.id
    const memberNames = store.getEventMembers(event).map(member => renderEmoji(member.name)).join('、')
    const selectedPhase = this.data.event.id && this.data.selectedPhase !== this.data.actualPhase ? this.data.selectedPhase : phase
    this.setData({
      event: {
        ...event,
        title: renderEmoji(event.title || ''),
        subtitle: event.subtitle && event.subtitle !== event.title ? renderEmoji(event.subtitle) : '',
        moments: []
      },
      isCreator: event.creatorId === userId,
      memberNames,
      eventRange: [event.startAt, event.endAt].map(value => date.formatDate(value, { year: true })).join(' — '),
      place: event.location || event.stops?.[0] || null,
      routeLabel: (event.stops || []).map(stop => renderEmoji(stop.name)).join(' → '),

      selectedPhase, actualPhase: phase,
      aiChallenges: ai.getSavedChallenges(event.id)
    })
    this.loadStopOptions(event)
    loadGallery(this, event)
    this.refreshPhase()
    this.refreshMoments()
    this.stopTimer()
    this.timer = setInterval(() => { this.refreshPhase(); this.refreshMoments() }, 60000)
  },
  refreshPhase(preferredPhase) {
    const event = store.getMemberEvent(this.eventId)
    if (!event) return
    const key = date.phaseFor(event)
    const countdown = date.countdown(event.startAt)
    const countdownText = key === 'before' ? (countdown.days ? `还有 ${countdown.days} 天` : `还有 ${countdown.hours} 小时`) : key === 'during' ? '正在一起创造记忆' : '这段相聚已经收好'
    const selectedPhase = preferredPhase || (!this.data.actualPhase || this.data.selectedPhase === this.data.actualPhase ? key : this.data.selectedPhase)
    const phase = PHASES.find(item => item.key === selectedPhase)
    this.setData({ phaseCaption: phase.caption, recordAction: phase.action, composerPlaceholder: phase.placeholder, countdownText, actualPhase: key, selectedPhase })
  },
  refreshMoments() {
    const event = store.getMemberEvent(this.eventId)
    if (!event) return
    const userId = store.getState().user.id
    const previousImages = new Map(this.data.filteredMoments.map(item => [item.id, item.imageIndex]))
    const moments = (event.moments || []).filter(item => item.phaseAtCreation === this.data.selectedPhase && !item.deletedAt).sort((a, b) => b.createdAt - a.createdAt).map(item => {
      const commentRows = commentView.commentRows(item, userId)
      const authorName = renderEmoji(item.authorName || '朋友')
      return {
        ...item,
        rawText: item.text || '',
        text: renderEmoji(item.text || ''),
        authorName,
        locationName: renderEmoji(item.locationName || ''),
        avatarLabel: firstGrapheme(authorName, '友'),
        canEdit: item.authorId === userId,
        liked: (item.likedBy || []).includes(userId),
        likeCount: (item.likedBy || []).length,
        commentCount: commentView.visibleCommentCount(item),
        commentRows,
        previewComments: commentRows.slice(0, 2),
        timeLabel: formatMomentTime(item.createdAt),
        images: item.images || [],
        imageIndex: previousImages.get(item.id) || 0
      }
    })
    this.setData({
      event: {
        ...event,
        title: renderEmoji(event.title || ''),
        subtitle: event.subtitle && event.subtitle !== event.title ? renderEmoji(event.subtitle) : '',
        moments: []
      },
      filteredMoments: moments
    })
    store.showAvatars?.(this, moments.filter(moment => !moment.authorRemoved).map(moment => moment.authorId))
    store.loadPhotos(this, moments, () => this.refreshMoments())
    if (this.pendingEditMomentId) {
      const target = moments.find(item => item.id === this.pendingEditMomentId && item.canEdit)
      if (target && !target.imagesPending && !target.imageLoadFailed) {
        this.pendingEditMomentId = ''
        this.startEditMoment(target)
      }
    }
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
  selectMood(event) {
    const mood = event.currentTarget.dataset.mood
    this.setData({ selectedMood: this.data.selectedMood === mood ? '' : mood })
  },
  loadStopOptions(event = this.data.event) {
    const stops = event.stops || []
    const options = [{ id: '', name: '不关联地点' }, ...stops]
    const historicalStop = this.historicalStop
    if (historicalStop && !stops.some(stop => stop.id === historicalStop.id)) options.push(historicalStop)
    const index = options.findIndex(option => option.id === this.data.selectedStopId)
    this.setData({ stopOptions: options, selectedStopIndex: Math.max(0, index) })
  },
  selectStop(event) {
    const selectedStopIndex = Number(event.detail.value)
    this.setData({ selectedStopIndex, selectedStopId: this.data.stopOptions[selectedStopIndex]?.id || '' })
  },
  openComposer() {
    this.historicalStop = null
    this.momentRequestId = momentActions.newRequestId()
    this.setData({ composerOpen: true, editingMomentId: '', draftText: '', draftImages: [], selectedMood: '', selectedStopId: '' })
    this.loadStopOptions()
  },
  startEditMoment(moment) {
    if (moment.imagesPending || moment.imageLoadFailed) return wx.showToast({ title: '请等照片加载完成后再编辑', icon: 'none' })
    this.momentRequestId = momentActions.newRequestId()
    this.historicalStop = moment.stopId ? { id: moment.stopId, name: moment.locationName || '原地点' } : null
    this.setData({
      composerOpen: true, editingMomentId: moment.id, draftText: moment.rawText ?? moment.text ?? '', draftImages: moment.images || [],
      selectedMood: moment.mood || '', selectedStopId: moment.stopId || ''
    }, () => wx.pageScrollTo({ selector: '#timeline-composer', duration: 200 }))
    this.loadStopOptions()
  },
  manageMoment(event) {
    const moment = this.data.filteredMoments.find(item => item.id === event.currentTarget.dataset.id)
    if (!moment?.canEdit) return
    wx.showActionSheet({
      itemList: ['编辑', '删除'],
      success: async result => {
        if (result.tapIndex === 0) {
          this.startEditMoment(moment)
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
    const stopId = this.data.selectedStopId || ''
    if (stopId && stopId !== editingMoment?.stopId && !event.stops?.some(stop => stop.id === stopId)) {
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
    const phaseAtCreation = editingMoment?.phaseAtCreation || date.phaseFor(event, createdAt)
    const saved = editingId
      ? await store.updateMoment(event.id, editingId, content, user.id)
      : await store.addMoment(event.id, {
          ...content, id: requestId,
          authorId: user.id, authorName: user.name, phaseAtCreation, createdAt, likedBy: [], comments: []
        }, user.id)
    this.setData({ submitting: false })
    if (!saved) return
    this.cancelComposer()
    this.refreshPhase(saved.phaseAtCreation || phaseAtCreation)
    this.refreshMoments()
    if (!saved.refreshRequired || saved.state) wx.showToast({ title: editingId ? '修改已保存' : '已发布动态', icon: 'none' })
  },
  async togglePreparation(event) {
    const id = event.currentTarget.dataset.id
    if (this.preparationBusy?.has(id)) return
    if (!this.preparationBusy) this.preparationBusy = new Set()
    this.preparationBusy.add(id)
    try {
      if (await store.togglePreparation(this.eventId, id)) this.refreshMoments()
      else wx.showToast({ title: '准备事项更新失败', icon: 'none' })
    } finally { this.preparationBusy.delete(id) }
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
  changePhoto(event) {
    const id = event.currentTarget.dataset.id
    const index = this.data.filteredMoments.findIndex(moment => moment.id === id)
    if (index >= 0) this.setData({ [`filteredMoments[${index}].imageIndex`]: event.detail.current })
  },
  previewImage(event) {
    const moment = this.data.filteredMoments.find(item => item.id === event.currentTarget.dataset.moment)
    wx.previewImage({ current: event.currentTarget.dataset.current, urls: moment?.images || [event.currentTarget.dataset.current] })
  },
  async toggleLike(event) {
    const moment = this.data.filteredMoments.find(item => item.id === event.currentTarget.dataset.id)
    await momentActions.setMomentLike(this, this.eventId, moment, () => this.refreshMoments())
  },
  openMomentDetail(event) { navigation.openPage(navigation.momentUrl(this.eventId, event.currentTarget.dataset.id)) },
  cancelComposer() {
    if (!this.data.submitting) this.setData({ composerOpen: false, draftText: '', draftImages: [], selectedMood: '', selectedStopId: '', editingMomentId: '', aiCaptionIdeas: [], aiCaptionLoading: false })
  },
  async requestPrepAI(event) {
    const forceRefresh = event?.currentTarget?.dataset?.force === '1'
    if (!this.eventId || this.data.aiPrepLoading) return
    this.setData({ aiPrepOpen: true, aiPrepLoading: true })
    const res = await ai.getPrepSuggest({ eventId: this.eventId, forceRefresh })
    if (!res.ok) {
      this.setData({ aiPrepLoading: false })
      wx.showToast({ title: res.error || '暂时无法获取 AI 建议', icon: 'none' })
      return
    }
    const items = Array.isArray(res.data?.items) ? res.data.items : []
    const aiPrepSelected = {}
    items.forEach((_, idx) => { aiPrepSelected[idx] = true })
    const savedChallenges = Array.isArray(res.data?.challenges) && res.data.challenges.length
      ? ai.saveChallenges(this.eventId, res.data.challenges)
      : this.data.aiChallenges
    this.setData({
      aiPrepLoading: false,
      aiPrepItems: items,
      aiPrepSelected,
      aiChallenges: savedChallenges
    })
  },
  closePrepAI() {
    this.setData({ aiPrepOpen: false })
  },
  toggleAIPrepChoice(event) {
    const idx = Number(event.currentTarget.dataset.index)
    if (!Number.isInteger(idx)) return
    this.setData({ [`aiPrepSelected.${idx}`]: !this.data.aiPrepSelected[idx] })
  },
  async applySelectedAIPrep() {
    if (this.data.aiPrepSaving || !this.eventId) return
    const chosen = (this.data.aiPrepItems || []).filter((_, idx) => this.data.aiPrepSelected[idx])
    if (!chosen.length) {
      wx.showToast({ title: '请先勾选想加入的事项', icon: 'none' })
      return
    }
    this.setData({ aiPrepSaving: true })
    const userId = store.getState()?.user?.id
    let added = 0
    for (const title of chosen) {
      const ok = await store.savePreparation(this.eventId, '', title, userId)
      if (ok) added += 1
    }
    this.setData({ aiPrepSaving: false, aiPrepOpen: false, aiPrepItems: [] })
    if (added > 0) {
      this.refreshMoments()
      wx.showToast({ title: `已加入 ${added} 项准备`, icon: 'none' })
    } else {
      wx.showToast({ title: '加入失败，请稍后重试', icon: 'none' })
    }
  },
  toggleAIChallenge(event) {
    const id = event.currentTarget.dataset.id
    if (!id || !this.eventId) return
    const aiChallenges = ai.toggleChallengeDone(this.eventId, id)
    this.setData({ aiChallenges })
  },
  async requestCaptionAI() {
    if (this.data.aiCaptionLoading) return
    this.setData({ aiCaptionLoading: true })
    const stopName = this.data.stopOptions.find(s => s.id === this.data.selectedStopId)?.name || this.data.routeLabel || ''
    const res = await ai.getCaptionIdeas({
      eventId: this.eventId,
      mood: this.data.selectedMood || '',
      placeName: stopName,
      seedText: this.data.draftText || ''
    })
    if (!res.ok) {
      this.setData({ aiCaptionLoading: false })
      wx.showToast({ title: res.error || '暂时没有想到灵感', icon: 'none' })
      return
    }
    this.setData({ aiCaptionLoading: false, aiCaptionIdeas: res.data?.ideas || [] })
  },
  applyCaptionIdea(event) {
    const text = event.currentTarget.dataset.text || ''
    if (!text) return
    this.setData({ draftText: text })
  },
  async openRecapAI(forceRefresh = false) {
    if (!this.eventId || this.data.aiRecapLoading) return
    const tone = this.data.aiRecapTone || 'editorial'
    this.stopEventVoice()
    this.setData({ aiRecapOpen: true, aiRecapLoading: true })
    const res = await ai.getEventRecap({ eventId: this.eventId, tone, forceRefresh: forceRefresh === true })
    if (!res.ok) {
      this.setData({ aiRecapLoading: false })
      wx.showToast({ title: res.error || '回顾手记生成失败', icon: 'none' })
      return
    }
    this.setData({ aiRecapLoading: false, aiRecap: res.data })
  },
  switchRecapTone(event) {
    const tone = event.currentTarget.dataset.tone
    if (!tone || tone === this.data.aiRecapTone || this.data.aiRecapLoading) return
    this.setData({ aiRecapTone: tone }, () => this.openRecapAI(false))
  },
  refreshRecapAI() {
    this.openRecapAI(true)
  },
  closeRecapAI() {
    this.stopEventVoice()
    this.setData({ aiRecapOpen: false })
  },
  useRecapAsMoment() {
    const text = this.data.aiRecap?.text || ''
    if (!text) return
    this.historicalStop = null
    this.momentRequestId = momentActions.newRequestId()
    this.setData({
      composerOpen: true,
      editingMomentId: '',
      draftText: text,
      draftImages: [],
      selectedMood: '感动',
      selectedStopId: ''
    }, () => wx.pageScrollTo({ selector: '#timeline-composer', duration: 200 }))
    this.loadStopOptions()
  },
  async playEventRecapVoice() {
    const text = this.data.aiRecap?.text || ''
    if (!text || !this.eventId || this.data.aiVoiceLoading) return
    if (this.data.aiVoicePlaying) {
      this.stopEventVoice()
      return
    }
    this.setData({ aiVoiceLoading: true })
    const res = await ai.getRecapVoice({ eventId: this.eventId, text, voiceKey: this.data.aiVoiceKey })
    if (!res.ok) {
      this.setData({ aiVoiceLoading: false })
      wx.showToast({ title: res.error || '语音合成失败', icon: 'none' })
      return
    }
    const src = await ai.resolvePlayableAudioSrc(res.data)
    if (!src || typeof wx.createInnerAudioContext !== 'function') {
      this.setData({ aiVoiceLoading: false })
      wx.showToast({ title: '当前设备暂不支持播放语音', icon: 'none' })
      return
    }
    this.destroyEventVoice()
    const audio = wx.createInnerAudioContext()
    audio.src = src
    audio.onPlay(() => this.setData({ aiVoicePlaying: true, aiVoiceLoading: false }))
    audio.onEnded(() => this.setData({ aiVoicePlaying: false }))
    audio.onStop(() => this.setData({ aiVoicePlaying: false }))
    audio.onError(() => {
      this.setData({ aiVoicePlaying: false, aiVoiceLoading: false })
      wx.showToast({ title: '语音播放失败，请重试', icon: 'none' })
    })
    this.eventAudio = audio
    this.setData({ aiVoiceDuration: ai.formatDuration(res.data?.durationMs) })
    audio.play()
  },
  stopEventVoice() {
    try { this.eventAudio?.stop() } catch (_) {}
    if (this.data.aiVoicePlaying || this.data.aiVoiceLoading) {
      this.setData({ aiVoicePlaying: false, aiVoiceLoading: false })
    }
  },
  destroyEventVoice() {
    try { this.eventAudio?.stop(); this.eventAudio?.destroy() } catch (_) {}
    this.eventAudio = null
  },
  openDuring() { navigation.openPage(navigation.eventUrl('during', this.eventId)) },
  goBack() {
    if (this.data.composerOpen) this.cancelComposer()
    else navigation.back()
  },
  editEvent() { navigation.openPage(navigation.eventUrl('event-form', this.eventId)) },
  openInvite() { navigation.openPage(navigation.eventUrl('invite', this.eventId)) }
})
