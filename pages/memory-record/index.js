const store = require('../../utils/store')
const memoryData = require('../../utils/memory-data')
const system = require('../../utils/system')
const date = require('../../utils/date')
const navigation = require('../../utils/navigation')
const { chooseEventPlace, hasCoordinates } = require('../../utils/places')
const { choosePhotos, newRequestId } = require('../../utils/moment-actions')

const MEMORIES = '/pages/memories/index'

function dateLabel(memory) {
  const label = day => day.replace(/-/g, '.')
  return memory.startDate === memory.endDate ? label(memory.startDate) : label(memory.startDate) + ' 至 ' + label(memory.endDate)
}

Page({
  data: {
    mode: 'loading', editing: false, busy: false, choosing: false, uncertain: false, conflict: false,
    title: '', note: '', placeName: '', locatedPlace: null, startDate: '', endDate: '', today: '', range: false,
    draftPhotos: [], photos: [], message: '', themeClass: '', topInset: 72
  },

  onLoad(options) {
    this.memoryId = options.id || newRequestId()
    this.setData({
      topInset: system.contentTopInset(),
      themeClass: store.getSettings().theme === 'dark' ? 'dark-theme' : '',
      today: date.businessDay()
    })
    if (options.id) {
      this.load()
    } else {
      const yesterday = date.businessDay(date.businessDateTime(this.data.today, '00:00:00') - 1)
      this.setData({ mode: 'form', startDate: yesterday, endDate: yesterday })
    }
  },

  onShow() {
    if (this.data.mode === 'detail') this.load()
    if (this.data.mode === 'form') this.setData({ today: date.businessDay() })
  },

  onUnload() { this.closed = true },

  async load() {
    const token = this.loadToken = {}
    try {
      const memory = await memoryData.get(this.memoryId)
      if (!this.closed && this.loadToken === token) this.showDetail(memory)
    } catch (error) {
      if (!this.closed && this.loadToken === token) this.setData({
        mode: error.code === 'MEMORY_GONE' ? 'gone' : 'error', memory: null, photos: [],
        message: error.message || '暂时无法读取记忆'
      })
    }
  },

  showDetail(memory) {
    this.memory = memory
    this.submission = null
    this.setData({
      mode: 'detail', editing: false, memory, dateLabel: dateLabel(memory),
      message: '', uncertain: false, conflict: false, draftPhotos: [],
      photos: memory.photoIds.map(id => ({ id, key: id, src: '' }))
    })
    this.loadPhotos(memory)
  },

  async loadPhotos(memory) {
    const photos = await Promise.all(memory.photoIds.map(async id => {
      try { return { id, key: id, src: await memoryData.photo(memory.id, memory.revision, id) } }
      catch (_) { return { id, key: id, src: '' } }
    }))
    if (this.closed || this.memory !== memory) return
    if (this.data.mode === 'detail') this.setData({ photos })
    if (this.data.mode === 'form' && this.data.editing) {
      const byId = new Map(photos.map(photo => [photo.id, photo.src]))
      this.setData({ draftPhotos: this.data.draftPhotos.map(photo => photo.id && byId.has(photo.id) ? { ...photo, src: byId.get(photo.id) } : photo) })
    }
  },

  retryPhotos() { if (this.memory) this.loadPhotos(this.memory) },

  edit() {
    this.loadToken = null
    const { title, note, startDate, endDate, place } = this.memory
    this.setData({
      mode: 'form', editing: true, title, note, startDate, endDate, range: startDate !== endDate,
      today: date.businessDay(), placeName: place?.name || '',
      locatedPlace: hasCoordinates(place) ? place : null, draftPhotos: this.data.photos, message: ''
    })
  },

  goBack() {
    if (this.data.busy || this.data.choosing) return
    if (this.data.mode === 'form' && this.data.editing) {
      this.showDetail(this.memory)
      this.load()
    } else {
      navigation.back(MEMORIES)
    }
  },

  field(event) {
    const key = event.currentTarget.dataset.field
    const value = event.detail.value
    const update = { [key]: value, message: '' }
    if (key === 'placeName' && value !== this.data.locatedPlace?.name) update.locatedPlace = null
    if (key === 'startDate' && value > this.data.endDate) update.endDate = value
    this.setData(update)
  },

  setRange(event) {
    const range = event.currentTarget.dataset.range === 'range'
    this.setData({ range, endDate: range && this.data.endDate >= this.data.startDate ? this.data.endDate : this.data.startDate, message: '' })
  },

  choosePlace() {
    if (this.data.choosing || this.data.busy || this.data.uncertain) return
    this.setData({ choosing: true })
    chooseEventPlace(this.data.locatedPlace,
      place => { if (!this.closed) this.setData({ locatedPlace: place, placeName: place.name, message: '' }) },
      () => { if (!this.closed) this.setData({ choosing: false }) })
  },

  addPhotos() {
    const count = 9 - this.data.draftPhotos.length
    if (count <= 0 || this.data.choosing || this.data.busy || this.data.uncertain) return
    this.setData({ choosing: true })
    choosePhotos({
      count, mediaType: ['image'], sourceType: ['album', 'camera'],
      success: result => {
        if (this.closed) return
        const files = result.tempFiles.map(file => ({ src: file.tempFilePath, id: '', key: newRequestId() }))
        this.setData({ draftPhotos: [...this.data.draftPhotos, ...files].slice(0, 9), message: '' })
      },
      complete: () => { if (!this.closed) this.setData({ choosing: false }) }
    })
  },

  removePhoto(event) {
    const index = Number(event.currentTarget.dataset.index)
    this.setData({ draftPhotos: this.data.draftPhotos.filter((_, i) => i !== index), message: '' })
  },

  preview(event) {
    const photos = this.data.mode === 'form' ? this.data.draftPhotos : this.data.photos
    const current = photos[Number(event.currentTarget.dataset.index)]?.src
    if (current) wx.previewImage({ current, urls: photos.map(photo => photo.src).filter(Boolean) })
    else this.retryPhotos()
  },

  async save() {
    if (this.data.busy || this.data.choosing || this.data.conflict) return
    const { startDate, range, note, locatedPlace, draftPhotos } = this.data
    const title = this.data.title.trim()
    const placeName = this.data.placeName.trim()
    const endDate = range ? this.data.endDate : startDate
    const today = date.businessDay()
    if (!title) return this.setData({ message: '请输入标题' })
    if (draftPhotos.length > 9) return this.setData({ message: '最多保存 9 张照片，请移除多余照片' })
    if (!startDate || !endDate || startDate > endDate || endDate > today) return this.setData({ message: '请选择有效的发生日期，结束日期不能早于开始日期或晚于今天' })
    this.setData({ busy: true, message: '' })
    let saving = false
    try {
      if (!this.submission) {
        const photoIds = []
        for (const photo of draftPhotos) photoIds.push(photo.id || await memoryData.upload(this.memoryId, photo.src))
        const place = locatedPlace ? { name: locatedPlace.name, address: locatedPlace.address, latitude: locatedPlace.latitude, longitude: locatedPlace.longitude } : placeName ? { name: placeName } : null
        this.submission = {
          memoryId: this.memoryId, requestId: newRequestId(), expectedRevision: this.memory?.revision || 0,
          title, startDate, endDate, place, note, photoIds: [...new Set(photoIds)]
        }
      }
      saving = true
      const memory = await memoryData.save(this.submission)
      if (this.closed) return
      if (this.data.editing) {
        this.showDetail(memory)
      } else {
        wx.redirectTo({
          url: navigation.eventUrl('memory-record', memory.id),
          fail: () => { if (!this.closed) this.showDetail(memory) }
        })
      }
    } catch (error) {
      if (this.closed) return
      const uncertain = saving && !error.publicMessage
      if (!uncertain) this.submission = null
      this.setData({
        uncertain, conflict: error.code === 'MEMORY_CONFLICT',
        message: uncertain ? '暂时无法确认保存结果，点下方按钮重试确认。' : error.message || '保存失败，请重试'
      })
    } finally {
      if (!this.closed) this.setData({ busy: false })
    }
  },

  async refreshRevision() {
    if (this.data.busy) return
    this.setData({ busy: true })
    try {
      const latest = await memoryData.get(this.memoryId)
      if (this.closed) return
      const original = this.memory
      this.memory = latest
      const draft = this.data.draftPhotos
      const kept = draft.filter(photo => !photo.id || latest.photoIds.includes(photo.id))
      const newlyAdded = latest.photoIds.filter(id => !original.photoIds.includes(id))
      const combined = [...kept, ...newlyAdded.map(id => ({ id, key: id, src: '' }))]
      const unchangedDates = this.data.startDate === original.startDate &&
        (this.data.range ? this.data.endDate : this.data.startDate) === original.endDate
      const unchangedPlace = this.data.placeName === (original.place?.name || '') &&
        this.data.locatedPlace?.latitude === original.place?.latitude &&
        this.data.locatedPlace?.longitude === original.place?.longitude
      this.setData({
        title: this.data.title === original.title ? latest.title : this.data.title,
        note: this.data.note === original.note ? latest.note : this.data.note,
        ...(unchangedDates ? { startDate: latest.startDate, endDate: latest.endDate, range: latest.startDate !== latest.endDate } : {}),
        ...(unchangedPlace ? { placeName: latest.place?.name || '', locatedPlace: hasCoordinates(latest.place) ? latest.place : null } : {}),
        draftPhotos: combined, conflict: false,
        message: combined.length > 9 ? '已载入最新照片。请移除部分照片后再保存，最多 9 张。' : '已载入最新版本，已保留你的草稿。请核对后再保存。'
      })
      this.loadPhotos(latest)
    } catch (error) {
      if (!this.closed) this.setData({ message: error.message || '暂时无法载入最新版本' })
    } finally { if (!this.closed) this.setData({ busy: false }) }
  },

  deleteMemory() {
    if (this.data.busy) return
    wx.showModal({
      title: '删除这条记忆？', content: '记忆及照片会从列表和地图移除。', confirmText: '删除', confirmColor: '#ED4956',
      success: async result => {
        if (!result.confirm || this.closed || this.data.busy) return
        this.setData({ busy: true })
        try {
          await memoryData.remove(this.memoryId)
          if (!this.closed) navigation.back(MEMORIES)
        } catch (error) {
          if (!this.closed) {
            this.setData({ message: error.message || '删除失败，请重试' })
            if (!error.publicMessage) this.load()
          }
        } finally { if (!this.closed) this.setData({ busy: false }) }
      }
    })
  }
})
