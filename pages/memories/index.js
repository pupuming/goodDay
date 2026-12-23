const invitation = require('../../utils/invitation')
const store = require('../../utils/store')
const themeManager = require('../../utils/theme-manager')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')
const memoryMap = require('../../utils/memory-map')
const memoryData = require('../../utils/memory-data')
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
    aiRecap: null
  },

  onLoad() {
    this.setData({ topInset: system.contentTopInset() })
  },

  onReady() {
    this.mapContext = wx.createMapContext('memory-map', this)
    this.fitMap()
  },

  async onPullDownRefresh() {
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },
  async onShow() {
    const { themeClass } = themeManager.applyPageTheme(this)
    const tabBar = this.getTabBar()
    tabBar?.setSelected(2)
    const token = this.refreshToken = {}
    const [shared, personal] = await Promise.allSettled([store.refresh(), memoryData.list()])
    const stack = getCurrentPages()
    if (stack[stack.length - 1] !== this || token !== this.refreshToken) return
    const synced = shared.status === 'fulfilled' && shared.value

    const state = store.getState()
    const events = memoryMap.mergeMemoryEvents(
      synced ? memoryMap.buildMemoryEvents(store.getEvents(), state?.user?.id) : [],
      personal.status === 'fulfilled' ? personal.value : []).map(decorateMemoryEvent)
    const sharedEvents = events.filter(event => !event.memoryId)
    const selectedEvent = sharedEvents.find(event => event.id === this.data.selectedEventId)
      || sharedEvents.find(event => event.id === memoryMap.defaultSelectedEvent(sharedEvents))
      || null
    const { markers, polylines, circles, eventForMarker, pointsByEvent } = memoryMap.toMapOverlays(events)
    this.eventForMarker = eventForMarker
    this.pointsByEvent = pointsByEvent

    this.setData({
      themeClass, events, markers, polylines, circles, syncFailed: !synced || personal.status === 'rejected',
      mapOverview: this.data.mapOverview || selectedEvent?.id !== this.data.selectedEventId,
      ...this.selectionData(selectedEvent)
    }, () => this.fitMap())
    invitation.prepare(this, selectedEvent?.id || '')
    this.loadSelectedPhotos(selectedEvent)
    this.loadMemoryCovers(events, token)
  },

  async loadMemoryCovers(events, token) {
    const cards = events.filter(event => event.coverPhotoId)
    for (const card of cards) {
      if (this.refreshToken !== token || getCurrentPages().slice(-1)[0] !== this) return
      try {
        const src = await memoryData.photo(card.memoryId, card.revision, card.coverPhotoId)
        if (this.refreshToken !== token || getCurrentPages().slice(-1)[0] !== this) return
        const index = this.data.events.findIndex(event => event.id === card.id)
        if (index >= 0) this.setData({ ['events[' + index + '].coverSrc']: src })
      } catch (_) { /* Keep the text card if its thumbnail is unavailable. */ }
    }
  },

  addMemory() { navigation.openPage('/pages/memory-record/index') },

  loadSelectedPhotos(event) {
    if (!event?.completed) return
    const source = store.getMemberEvent(event.id)
    if (!source) return
    const token = this.refreshToken
    store.loadPhotos(this, source.moments, () => {
      if (this.refreshToken !== token || this.data.selectedEventId !== event.id) return
      const [rawUpdated] = memoryMap.buildMemoryEvents([source], store.getState().user.id)
      const updated = decorateMemoryEvent(rawUpdated)
      const events = this.data.events.map(item => item.id === event.id ? updated : item)
      if (getCurrentPages().slice(-1)[0] === this) this.setData({ events, selectedEvent: updated })
    })
  },

  selectionData(event) {
    return {
      selectedEventId: event?.id || '',
      selectedEvent: event,
      mapNote: memoryMap.eventMapNote(event),
      ...(event?.id !== this.data.selectedEventId ? {
        aiRecap: null,
        aiRecapLoading: false
      } : {})
    }
  },

  selectEvent(eventId, scrollToMap = false) {
    const event = this.data.events.find(item => item.id === eventId)
    if (!event) return
    if (event.memoryId) return navigation.openPage(navigation.eventUrl('memory-record', event.memoryId))
    invitation.prepare(this, event.id)
    this.loadSelectedPhotos(event)
    this.setData({ ...this.selectionData(event), mapOverview: false }, () => {
      this.fitMap()
      if (scrollToMap) wx.pageScrollTo({ scrollTop: 0, duration: 250 })
    })
  },

  selectCard(event) {
    const id = event.currentTarget.dataset.id
    if (id && id === this.data.selectedEventId) {
      this.openEvent()
      return
    }
    this.selectEvent(id, false)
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

  openAICompanion() {
    this.getTabBar()?.openAssistant?.()
  },

  refreshMemoryRecap() {
    this.generateMemoryRecap(true)
  }
})
