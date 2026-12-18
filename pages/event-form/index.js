const date = require('../../utils/date')
const deletion = require('../../utils/event-deletion')
const store = require('../../utils/store')
const themeManager = require('../../utils/theme-manager')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')
const { chooseEventPlace, samePlace, destinationImage } = require('../../utils/places')
const PENDING_INVITE_KEY = 'shiguang-pending-invite-event'

Page({
  deleteEvent: deletion.request,
  verifyDeletion: deletion.verify,
  dismissPendingDeletion: deletion.dismiss,
  data: { title: '', stops: [], startDate: '', startTime: '00:00', endDate: '', endTime: '23:59', dateError: '', editing: false, saving: false, topInset: 32, themeClass: '', memberCount: 1, choosingPlace: false, unavailableReason: '' },
  onShow() { if (this.data.deleteStage === 'pending') this.verifyDeletion() },
  retryLoad() {
    this.setData({ unavailable: false, retryable: false, unavailableReason: '' })
    this.onLoad(this.options || {})
  },
  onUnload() { deletion.dispose(this) },
  onEditKeyboard(event) { this.setData({ keyboardHeight: event.detail.height || 0 }) },
  onEditBlur() { this.setData({ keyboardHeight: 0 }) },
  async onLoad(options) {
    this.options = options || {}
    this.eventId = this.options.id || ''
    this.setData({ topInset: system.contentTopInset(), themeClass: themeManager.getThemeClass(), editing: Boolean(this.eventId) })
    if (!store.getState() && !await store.refresh()) { this.setData({ unavailable: true, retryable: true, unavailableReason: '连接失败，这场相聚暂时无法编辑。' }); return }
    const now = new Date()
    const defaultStart = new Date(now.getTime() + 86400000)
    const defaultEnd = new Date(defaultStart.getTime() + 86400000)
    const event = this.eventId ? store.getMemberEvent(this.eventId) : null
    if (this.eventId && event?.creatorId !== store.getState()?.user?.id) {
      this.setData({ unavailable: true, retryable: false, unavailableReason: '这场相聚不存在或仅创建者可编辑。' })
      return
    }
    if (event) {
      this.setData({
        editing: true,
        title: event.title,
        stops: event.stops?.length ? [...event.stops].sort((first, second) => (first.order ?? 0) - (second.order ?? 0)) : event.location ? [event.location] : [],
        startDate: date.businessDay(event.startAt),
        startTime: date.businessTime(event.startAt),
        endDate: date.businessDay(event.endAt),
        endTime: date.businessTime(event.endAt),
        memberCount: event.memberIds.length
      })
    } else {
      this.setData({ startDate: date.businessDay(defaultStart.getTime()), endDate: date.businessDay(defaultEnd.getTime()) })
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
    const unchangedStart = previous && this.data.startDate === date.businessDay(previous.startAt) && this.data.startTime === date.businessTime(previous.startAt)
    const unchangedEnd = previous && this.data.endDate === date.businessDay(previous.endAt) && this.data.endTime === date.businessTime(previous.endAt)
    const startAt = unchangedStart ? previous.startAt : date.businessDateTime(this.data.startDate, this.data.startTime + ':00')
    const endAt = unchangedEnd ? previous.endAt : date.businessDateTime(this.data.endDate, '23:59:59')
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt)) { wx.showToast({ title: '日期格式有误', icon: 'none' }); return }
    if (endAt < startAt) { this.setData({ dateError: '结束时间不能早于开始时间' }); return }
    this.setData({ saving: true })
    const stops = this.data.stops.map((stop, index) => ({ ...stop, order: index }))
    const subtitle = previous?.subtitle && previous.subtitle !== previous.title ? previous.subtitle : title
    const coverImage = destinationImage({ title, stops })
    const event = {
      ...(previous || {}),
      id: previous ? previous.id : (this.createEventId ||= `event-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`),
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
    const saved = await store.upsertEvent(event, user.id, !previous)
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
  openInvite() {
    if (this.eventId) navigation.openPage(navigation.eventUrl('invite', this.eventId))
  },
  goBack() {
    if (!this.data.saving && !this.data.choosingPlace) navigation.back()
  }
})
