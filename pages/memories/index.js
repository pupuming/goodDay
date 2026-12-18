const invitation = require('../../utils/invitation')
const store = require('../../utils/store')
const themeManager = require('../../utils/theme-manager')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')
const memoryMap = require('../../utils/memory-map')
const { renderEmoji } = require('../../utils/emoji')
const ai = require('../../utils/ai')

function decorateMemoryEvent(event) {
  if (!event) return event
  return {
    ...event,
    title: renderEmoji(event.title || ''),
    placesLabel: renderEmoji(event.placesLabel || ''),
    reflection: event.reflection ? {
      ...event.reflection,
      text: renderEmoji(event.reflection.text || ''),
      authorName: renderEmoji(event.reflection.authorName || '')
    } : null
  }
}

const DEFAULT_SCALE = 4
const MAP_PADDING = [54, 64, 58, 54]

Page({
  retryInvite: invitation.retry,
  onShareAppMessage(event) {
    if (event?.from === 'menu' || !this.data.canInvite) return { title: 'gooddays', path: '/pages/home/index' }
    if (!this.data.shareExpiresAt || this.data.shareExpiresAt <= Date.now()) {
      wx.showToast({ title: '邀请码已过期，正在更新', icon: 'none' })
      invitation.prepare(this, this.data.selectedEventId)
      return { title: 'gooddays', path: '/pages/home/index' }
    }
    return invitation.share.call(this, event)
  },
  data: {
    events: [],
    selectedEventId: '',
    selectedEvent: null,
    mapOverview: true,
    mapNote: '',
    center: memoryMap.DEFAULT_CENTER,
    scale: DEFAULT_SCALE,
    markers: [],
    polylines: [],
    circles: [],
    topInset: 72,
    themeClass: '',
    aiRecapLoading: false,
    aiRecapTone: 'editorial',
    aiRecapTones: ai.RECAP_TONE_OPTIONS,
    aiRecap: null,
    voicePresets: ai.VOICE_OPTIONS,
    voiceKey: 'warm_female',
    voiceLoading: false,
    voicePlaying: false,
    voiceDuration: ''
  },

  onLoad() {
    this.setData({ topInset: system.contentTopInset() })
  },

  onReady() {
    this.mapContext = wx.createMapContext('memory-map', this)
    this.fitMap()
  },

  onHide() {
    this.stopMemoryVoice()
  },

  onUnload() {
    this.destroyMemoryVoice()
  },

  async onPullDownRefresh() {
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },
  async onShow() {
    const { themeClass } = themeManager.applyPageTheme(this)
    const tabBar = this.getTabBar()
    tabBar?.setSelected(2)
    const synced = await store.refresh()
    const stack = getCurrentPages()
    if (stack[stack.length - 1] !== this) return
    this.setData({ syncFailed: !synced, themeClass })
    if (!synced) {
      if (this.stopTimer) this.stopTimer()
      return
    }

    const state = store.getState()
    const events = memoryMap.buildMemoryEvents(store.getEvents(), state?.user?.id).map(decorateMemoryEvent)
    const selectedEvent = events.find(event => event.id === this.data.selectedEventId)
      || events.find(event => event.id === memoryMap.defaultSelectedEvent(events))
      || null
    const { markers, polylines, circles, eventForMarker, pointsByEvent } = memoryMap.toMapOverlays(events)
    this.eventForMarker = eventForMarker
    this.pointsByEvent = pointsByEvent

    this.setData({
      themeClass, events, markers, polylines, circles,
      mapOverview: this.data.mapOverview || selectedEvent?.id !== this.data.selectedEventId,
      ...this.selectionData(selectedEvent)
    }, () => this.fitMap())
    invitation.prepare(this, selectedEvent?.id || '')
    this.loadSelectedPhotos(selectedEvent)
  },

  loadSelectedPhotos(event) {
    if (!event?.completed) return
    const source = store.getMemberEvent(event.id)
    if (!source) return
    store.loadPhotos(this, source.moments, () => {
      if (this.data.selectedEventId !== event.id) return
      const [rawUpdated] = memoryMap.buildMemoryEvents([source], store.getState().user.id)
      const updated = decorateMemoryEvent(rawUpdated)
      const events = this.data.events.map(item => item.id === event.id ? updated : item)
      this.setData({ events, selectedEvent: updated })
    })
  },

  selectionData(event) {
    return {
      selectedEventId: event?.id || '',
      selectedEvent: event,
      mapNote: memoryMap.eventMapNote(event),
      ...(event?.id !== this.data.selectedEventId ? {
        aiRecap: null,
        aiRecapLoading: false,
        voicePlaying: false,
        voiceLoading: false,
        voiceDuration: ''
      } : {})
    }
  },

  selectEvent(eventId, scrollToMap = false) {
    const event = this.data.events.find(item => item.id === eventId)
    if (!event) return
    if (event.id !== this.data.selectedEventId) this.stopMemoryVoice()
    invitation.prepare(this, event.id)
    this.loadSelectedPhotos(event)
    this.setData({ ...this.selectionData(event), mapOverview: false }, () => {
      this.fitMap()
      if (scrollToMap) wx.pageScrollTo({ scrollTop: 0, duration: 250 })
    })
  },

  selectCard(event) {
    this.selectEvent(event.currentTarget.dataset.id, false)
  },

  selectMapEvent(event) {
    this.selectEvent(this.eventForMarker?.[event.detail.markerId])
  },

  showOverview() {
    this.setData({ mapOverview: true }, () => this.fitMap())
  },

  fitMap() {
    if (!this.mapContext || !this.pointsByEvent) return
    const selectedPoints = this.pointsByEvent[this.data.selectedEventId] || []
    const allPoints = Object.values(this.pointsByEvent).flat()
    const points = this.data.mapOverview || selectedPoints.length === 0 ? allPoints : selectedPoints

    if (!points.length) {
      this.setData({ center: memoryMap.DEFAULT_CENTER, scale: DEFAULT_SCALE })
      return
    }
    // Give co-located markers a useful neighborhood-scale viewport.
    const first = points[0]
    const samePoint = points.every(point => point.latitude === first.latitude && point.longitude === first.longitude)
    const fitPoints = samePoint
      ? [first, {
          latitude: first.latitude < 89.95 ? first.latitude + 0.04 : first.latitude - 0.04,
          longitude: first.longitude < 179.95 ? first.longitude + 0.04 : first.longitude - 0.04
        }, {
          latitude: first.latitude > -89.95 ? first.latitude - 0.04 : first.latitude + 0.04,
          longitude: first.longitude > -179.95 ? first.longitude - 0.04 : first.longitude + 0.04
        }]
      : points

    this.mapContext.includePoints({ points: fitPoints, padding: MAP_PADDING })
  },

  onMapRegionChange(event) {
    if (event.type === 'end' && Number.isFinite(event.detail?.scale)) {
      this.currentScale = event.detail.scale
    }
  },

  zoomIn() { this.zoomBy(1) },
  zoomOut() { this.zoomBy(-1) },

  zoomBy(delta) {
    if (!this.mapContext) return
    const applyZoom = scale => {
      const nextScale = Math.max(3, Math.min(20, Math.round(scale) + delta))
      this.currentScale = nextScale
      this.setData({ scale: nextScale })
    }
    this.mapContext.getScale({
      success: async result => applyZoom(result.scale),
      fail: () => applyZoom(this.currentScale ?? this.data.scale)
    })
  },

  openEvent() {
    const { selectedEventId } = this.data
    if (!selectedEventId) return
    navigation.openPage(navigation.eventUrl('event', selectedEventId))
  },

  previewMemoryPhoto(event) {
    const photos = this.data.selectedEvent?.photos || []
    const photo = photos[Number(event.currentTarget.dataset.index)]
    if (photo) wx.previewImage({ current: photo.src, urls: photos.map(item => item.src) })
  },

  async generateMemoryRecap(forceRefresh = false) {
    const eventId = this.data.selectedEventId
    if (!eventId || this.data.aiRecapLoading) return
    this.stopMemoryVoice()
    this.setData({ aiRecapLoading: true })
    const res = await ai.getEventRecap({
      eventId,
      tone: this.data.aiRecapTone || 'editorial',
      forceRefresh: forceRefresh === true
    })
    if (this.data.selectedEventId !== eventId) return
    if (!res.ok) {
      this.setData({ aiRecapLoading: false })
      wx.showToast({ title: res.error || 'AI 手记生成失败', icon: 'none' })
      return
    }
    this.setData({ aiRecapLoading: false, aiRecap: res.data })
  },

  switchMemoryTone(event) {
    const tone = event.currentTarget.dataset.tone
    if (!tone || tone === this.data.aiRecapTone || this.data.aiRecapLoading) return
    this.setData({ aiRecapTone: tone }, () => this.generateMemoryRecap(false))
  },

  refreshMemoryRecap() {
    this.generateMemoryRecap(true)
  },

  selectVoicePreset(event) {
    const key = event.currentTarget.dataset.key
    if (!key || key === this.data.voiceKey) return
    const wasPlaying = this.data.voicePlaying
    this.stopMemoryVoice()
    this.setData({ voiceKey: key, voiceDuration: '' }, () => {
      if (wasPlaying) this.toggleMemoryVoice()
    })
  },

  async toggleMemoryVoice() {
    const eventId = this.data.selectedEventId
    const text = this.data.aiRecap?.text || this.data.selectedEvent?.reflection?.text || ''
    if (!eventId || !text || this.data.voiceLoading) return
    if (this.data.voicePlaying) {
      this.stopMemoryVoice()
      return
    }
    this.setData({ voiceLoading: true })
    const res = await ai.getRecapVoice({
      eventId,
      text,
      voiceKey: this.data.voiceKey || 'warm_female'
    })
    if (this.data.selectedEventId !== eventId) return
    if (!res.ok) {
      this.setData({ voiceLoading: false })
      wx.showToast({ title: res.error || '有声明信片合成失败', icon: 'none' })
      return
    }
    const src = await ai.resolvePlayableAudioSrc(res.data)
    if (!src || typeof wx.createInnerAudioContext !== 'function') {
      this.setData({ voiceLoading: false })
      wx.showToast({ title: '当前设备暂不支持播放语音', icon: 'none' })
      return
    }
    this.destroyMemoryVoice()
    const audio = wx.createInnerAudioContext()
    audio.src = src
    audio.onPlay(() => this.setData({ voicePlaying: true, voiceLoading: false }))
    audio.onEnded(() => this.setData({ voicePlaying: false }))
    audio.onStop(() => this.setData({ voicePlaying: false }))
    audio.onError(() => {
      this.setData({ voicePlaying: false, voiceLoading: false })
      wx.showToast({ title: '语音播放失败，请重试', icon: 'none' })
    })
    this.memoryAudio = audio
    this.setData({ voiceDuration: ai.formatDuration(res.data?.durationMs) })
    audio.play()
  },

  stopMemoryVoice() {
    try { this.memoryAudio?.stop() } catch (_) {}
    if (this.data.voicePlaying || this.data.voiceLoading) {
      this.setData({ voicePlaying: false, voiceLoading: false })
    }
  },

  destroyMemoryVoice() {
    try { this.memoryAudio?.stop(); this.memoryAudio?.destroy() } catch (_) {}
    this.memoryAudio = null
  }
})
