const store = require('../../utils/store')
const date = require('../../utils/date')
const system = require('../../utils/system')

Page({
  data: { memories: [], filteredMemories: [], memoryPhotos: [], selectedCompanion: '', activeMemory: null, selectedPlaceIndex: 0, center: { latitude: 39.5, longitude: 97.5 }, scale: 5, markers: [], polylines: [], topInset: 32, themeClass: '' },
  onLoad() { this.setData({ topInset: system.topInset() }) },
  onShow() { this.setData({ themeClass: store.getSettings().theme === 'dark' ? 'dark-theme' : '' }); this.load(); this.getTabBar()?.setSelected(3); this.getTabBar()?.setTheme(this.data.themeClass) },
  load() {
    const state = store.getState()
    const completedEvents = store.getEvents().filter(event => event.endAt <= Date.now()).map(event => {
      const stops = (event.stops || []).filter(stop => Number.isFinite(stop.latitude) && Number.isFinite(stop.longitude))
      if (!stops.length) return null
      const names = event.memberIds.map(id => id === state.user.id ? state.user.name : state.companions.find(item => item.id === id)?.name).filter(Boolean)
      return { id: `memory-${event.id}`, eventId: event.id, title: event.title, companionNames: names.filter(name => name !== state.user.name).join('、'), places: stops.map(stop => stop.name), startAt: event.startAt, endAt: event.endAt, coordinates: stops.map(stop => ({ latitude: stop.latitude, longitude: stop.longitude })) }
    }).filter(Boolean)
    const completedByEventId = new Map(completedEvents.map(item => [item.eventId, item]))
    const savedMemories = store.getMemories().map(item => ({ ...item, eventId: item.eventId || item.id }))
    const memories = [...savedMemories.filter(item => !completedByEventId.has(item.eventId)), ...completedEvents].map(item => {
      const event = store.getEvent(item.eventId)
      const photos = (event?.moments || []).filter(moment => !moment.deletedAt).flatMap(moment => (moment.images || []).map(src => ({ src, eventId: event.id, momentId: moment.id, phase: moment.phaseAtCreation })))
      return { ...item, dateRange: date.durationLabel(item.startAt, item.endAt), placesLabel: item.places.join(' → '), coordinates: item.coordinates || [], photos }
    })
    const selectedCompanion = this.data.selectedCompanion
    const filteredMemories = selectedCompanion ? memories.filter(item => item.companionNames === selectedCompanion) : memories
    const activeMemory = filteredMemories.find(item => item.eventId === this.data.activeMemory?.eventId) || filteredMemories[0] || null
    const defaultPhotos = [
      { src: '/assets/travel/desert-dunes.jpg', eventId: activeMemory?.eventId || '' },
      { src: '/assets/travel/mountain-memory.jpg', eventId: activeMemory?.eventId || '' },
      { src: '/assets/travel/ocean-memory.jpg', eventId: activeMemory?.eventId || '' },
      { src: '/assets/travel/travel-hero.jpg', eventId: activeMemory?.eventId || '' },
      { src: '/assets/travel/desert-dunes.jpg', eventId: activeMemory?.eventId || '' },
      { src: '/assets/travel/mountain-memory.jpg', eventId: activeMemory?.eventId || '' }
    ]
    const memoryPhotos = activeMemory?.photos?.length ? activeMemory.photos : defaultPhotos
    this.setData({ memories, filteredMemories, activeMemory, memoryPhotos, selectedPlaceIndex: 0 })
    this.updateMap()
  },
  updateMap() {
    const memory = this.data.activeMemory
    if (!memory || !memory.coordinates.length) { this.setData({ markers: [], polylines: [] }); return }
    const markers = memory.coordinates.map((point, index) => ({ id: index + 1, latitude: point.latitude, longitude: point.longitude, title: memory.places[index] || '', iconPath: memory.photos?.[index]?.src || '/assets/travel/desert-dunes.jpg', width: 42, height: 50, callout: { content: memory.places[index] || '', display: 'ALWAYS', padding: 8, borderRadius: 12, bgColor: '#fff', color: '#333', fontSize: 12 } }))
    const points = memory.coordinates.map(point => ({ latitude: point.latitude, longitude: point.longitude }))
    const polylines = points.length > 1 ? [{ points, color: '#d97862', width: 5, arrowLine: true, borderColor: '#fff6ed', borderWidth: 9, dottedLine: false }] : []
    this.setData({ markers, polylines, center: points[Math.floor(points.length / 2)], scale: points.length === 1 ? 9 : 5 })
  },
  openMarker(event) {
    const memory = this.data.activeMemory
    const index = event.detail.markerId - 1
    const marker = memory?.coordinates[index]
    if (!marker) return
    this.setData({ center: marker, scale: 8, selectedPlaceIndex: index })
    wx.showModal({
      title: memory.places[index] || memory.title,
      content: `和${memory.companionNames || '重要的人'}一起走过 · ${memory.title}`,
      confirmText: '打开动态',
      success: result => { if (result.confirm) { store.setActiveEventId(memory.eventId); wx.switchTab({ url: '/pages/event/index' }) } }
    })
  },
  selectPlace(event) {
    const index = Number(event.currentTarget.dataset.index)
    const point = this.data.activeMemory?.coordinates?.[index]
    if (!point) return
    this.setData({ selectedPlaceIndex: index, center: point, scale: 8 })
  },
  toggleFilter() {
    const companions = [...new Set(this.data.memories.map(item => item.companionNames).filter(Boolean))]
    const options = ['全部搭子', ...companions]
    wx.showActionSheet({ itemList: options, success: result => { const value = options[result.tapIndex]; this.setData({ selectedCompanion: value === '全部搭子' ? '' : value }); this.load() } })
  },
  zoomIn() { this.setData({ scale: Math.min(18, this.data.scale + 1) }) },
  zoomOut() { this.setData({ scale: Math.max(3, this.data.scale - 1) }) },
  openMemory(event) {
    const memory = this.data.memories.find(item => item.id === event.currentTarget.dataset.id)
    if (!memory) return
    this.setData({ activeMemory: memory, memoryPhotos: memory.photos?.length ? memory.photos : this.data.memoryPhotos, selectedPlaceIndex: 0 })
    this.updateMap()
  },
  openMemoryTimeline() {
    const memory = this.data.activeMemory
    if (!memory) return
    const eventRecord = store.getEvent(memory.eventId) || store.getEvents().find(item => item.title === memory.title)
    if (eventRecord) { store.setActiveEventId(eventRecord.id); wx.switchTab({ url: '/pages/event/index' }) }
  },
  previewMemoryPhoto(event) {
    const photo = this.data.memoryPhotos[Number(event.currentTarget.dataset.index)]
    if (!photo) return
    const urls = this.data.memoryPhotos.map(item => item.src)
    wx.previewImage({ current: photo.src, urls })
  },
  newEvent() { wx.navigateTo({ url: '/pages/event-form/index' }) }
})
