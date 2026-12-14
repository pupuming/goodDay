const deletion = require('../../utils/event-deletion')
const store = require('../../utils/store')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')
const { chooseEventPlace, samePlace, destinationImage } = require('../../utils/places')
const PENDING_INVITE_KEY = 'shiguang-pending-invite-event'

function pad(value) { return String(value).padStart(2, '0') }
function dateString(timestamp) { const date = new Date(timestamp); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` }
function timeString(timestamp) { const date = new Date(timestamp); return `${pad(date.getHours())}:${pad(date.getMinutes())}` }
function combineDateTime(date, time) { return new Date(`${date}T${time}:00`).getTime() }

Page({
  deleteEvent: deletion.request,
  verifyDeletion: deletion.verify,
  data: { title: '', stops: [], startDate: '', startTime: '00:00', endDate: '', endTime: '23:59', dateError: '', editing: false, saving: false, topInset: 32, themeClass: '', memberCount: 1, choosingPlace: false },
  onShow() { if (this.data.deleteStage === 'pending') this.verifyDeletion() },
  onUnload() { deletion.dispose(this) },
  onEditKeyboard(event) { this.setData({ keyboardHeight: event.detail.height || 0 }) },
  async onLoad(options) {
    if (!store.getState() && !await store.refresh()) { this.setData({ unavailable: true }); return }
    this.eventId = options.id || ''
    this.setData({ topInset: system.contentTopInset() })
    this.setData({ themeClass: store.getSettings().theme === 'dark' ? 'dark-theme' : '' })
    const now = new Date()
    const defaultStart = new Date(now.getTime() + 86400000)
    const defaultEnd = new Date(defaultStart.getTime() + 86400000)
    const event = this.eventId ? store.getMemberEvent(this.eventId) : null
    if (this.eventId && event?.creatorId !== store.getState()?.user?.id) {
      this.setData({ unavailable: true })
      return
    }
    if (event) {
      this.setData({
        editing: true,
        title: event.title,
        stops: event.stops?.length ? [...event.stops].sort((first, second) => (first.order ?? 0) - (second.order ?? 0)) : event.location ? [event.location] : [],
        startDate: dateString(event.startAt),
        startTime: timeString(event.startAt),
        endDate: dateString(event.endAt),
        endTime: timeString(event.endAt),
        memberCount: event.memberIds.length
      })
    } else {
      this.setData({ startDate: dateString(defaultStart.getTime()), endDate: dateString(defaultEnd.getTime()) })
    }
  },
  onTitleInput(event) { this.setData({ title: event.detail.value }) },
  onStartDate(event) {
    const startDate = event.detail.value
    this.setData({ startDate, startTime: startDate === this.data.startDate ? this.data.startTime : '00:00', dateError: this.data.endDate < startDate ? '结束日期不能早于开始日期' : '' })
  },
  onEndDate(event) {
    const endDate = event.detail.value
    this.setData({ endDate, endTime: endDate === this.data.endDate ? this.data.endTime : '23:59', dateError: endDate < this.data.startDate ? '结束日期不能早于开始日期' : '' })
  },
  choosePlace(event) {
    if (this.data.choosingPlace || this.data.saving || this.data.unavailable) return
    const index = Number(event?.currentTarget?.dataset?.index ?? -1)
    const previous = this.data.stops[index]
    if (index >= 0 && !previous) return
    this.setData({ choosingPlace: true })
    chooseEventPlace(previous, place => {
      const stops = [...this.data.stops]
      const replaceIndex = previous ? stops.findIndex(stop => stop.id === previous.id) : -1
      if (previous && replaceIndex < 0) return
      if (stops.some((stop, stopIndex) => stopIndex !== replaceIndex && samePlace(stop, place))) {
        wx.showToast({ title: '这个地点已在路线中', icon: 'none' })
        return
      }
      if (replaceIndex < 0) stops.push(place)
      else stops[replaceIndex] = place
      this.setData({ stops })
    }, () => this.setData({ choosingPlace: false }))
  },
  removePlace(event) {
    const index = Number(event.currentTarget.dataset.index)
    this.setData({ stops: this.data.stops.filter((_, stopIndex) => stopIndex !== index) })
  },
  movePlace(event) {
    const index = Number(event.currentTarget.dataset.index)
    const destination = index + Number(event.currentTarget.dataset.direction)
    const stops = [...this.data.stops]
    if (!stops[index] || !stops[destination]) return
    const [stop] = stops.splice(index, 1)
    stops.splice(destination, 0, stop)
    this.setData({ stops })
  },
  async saveEvent() {
    if (this.data.deleteStage || this.data.saving || this.data.unavailable) return
    const title = this.data.title.trim()
    if (!title) { wx.showToast({ title: '先给这场相聚起个名字', icon: 'none' }); return }
    if (!this.data.startDate || !this.data.endDate) { wx.showToast({ title: '请选择开始和结束日期', icon: 'none' }); return }
    if (this.data.endDate < this.data.startDate) { this.setData({ dateError: '结束日期不能早于开始日期' }); return }
    const previous = this.eventId ? store.getMemberEvent(this.eventId) : null
    const user = store.getState()?.user
    if (!user || (this.eventId && previous?.creatorId !== user.id)) {
      this.setData({ unavailable: true })
      return
    }
    const unchangedStart = previous && this.data.startDate === dateString(previous.startAt) && this.data.startTime === timeString(previous.startAt)
    const unchangedEnd = previous && this.data.endDate === dateString(previous.endAt) && this.data.endTime === timeString(previous.endAt)
    const startAt = unchangedStart ? previous.startAt : combineDateTime(this.data.startDate, this.data.startTime)
    const endAt = unchangedEnd ? previous.endAt : new Date(this.data.endDate + 'T23:59:59').getTime()
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt)) { wx.showToast({ title: '日期格式有误', icon: 'none' }); return }
    if (endAt < startAt) { this.setData({ dateError: '结束时间不能早于开始时间' }); return }
    this.setData({ saving: true })
    const stops = this.data.stops.map((stop, index) => ({ ...stop, order: index }))
    const subtitle = previous?.subtitle && previous.subtitle !== previous.title ? previous.subtitle : title
    const coverImage = previous?.coverImage && previous.coverImage !== destinationImage(previous)
      ? previous.coverImage
      : destinationImage({ title, stops })
    const event = {
      ...(previous || {}),
      id: previous ? previous.id : `event-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      title,
      subtitle,
      creatorId: previous?.creatorId || user.id,
      memberIds: previous?.memberIds || [user.id],
      startAt,
      endAt,
      visibility: 'members',
      stops,
      location: stops[0] || null,
      coverImage,
      createdAt: previous?.createdAt || Date.now(),
      updatedAt: Date.now(),
      moments: previous?.moments || []
    }
    const saved = await store.upsertEvent(event, user.id)
    if (!saved) { this.setData({ saving: false }); wx.showToast({ title: '事件保存失败，请重试', icon: 'none' }); return }
    if (previous) {
      wx.showToast({ title: '事件已更新', icon: 'success' })
      navigation.back()
    } else {
      store.setActiveEventId(event.id)
      wx.setStorageSync(PENDING_INVITE_KEY, event.id)
      wx.switchTab({ url: '/pages/home/index' })
    }
  },
  goBack() {
    if (!this.data.saving && !this.data.choosingPlace) navigation.back()
  }
})
