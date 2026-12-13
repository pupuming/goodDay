const store = require('../../utils/store')
const system = require('../../utils/system')

function pad(value) { return String(value).padStart(2, '0') }
function dateString(timestamp) { const date = new Date(timestamp); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` }
function timeString(timestamp) { const date = new Date(timestamp); return `${pad(date.getHours())}:${pad(date.getMinutes())}` }
function combineDateTime(date, time) { return new Date(`${date}T${time}:00`).getTime() }

Page({
  data: { title: '', companions: [], selectedIds: [], stops: [], today: '', startDate: '', startTime: '10:00', endDate: '', endTime: '18:00', editing: false, saving: false, topInset: 32, themeClass: '' },
  onLoad(options) {
    this.eventId = options.id || ''
    this.setData({ topInset: system.topInset() })
    this.setData({ themeClass: store.getSettings().theme === 'dark' ? 'dark-theme' : '' })
    const now = new Date()
    const today = dateString(now.getTime())
    const defaultStart = new Date(now.getTime() + 86400000)
    const defaultEnd = new Date(defaultStart.getTime() + 86400000)
    const companions = store.getCompanions().map(item => ({ ...item, selected: false }))
    const event = this.eventId ? store.getEvent(this.eventId) : null
    if (this.eventId && !event) {
      wx.showToast({ title: '没有找到这场事件', icon: 'none' })
      wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) })
      return
    }
    if (this.eventId && event && event.creatorId !== store.getState().user.id) {
      wx.showToast({ title: '只有创建者可以管理事件信息', icon: 'none' })
      wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) })
      return
    }
    if (event) {
      const selectedIds = event.memberIds.filter(id => id !== 'local-user')
      this.setData({ editing: true, title: event.title, companions: companions.map(item => ({ ...item, selected: selectedIds.includes(item.id) })), selectedIds, stops: event.stops || [], startDate: dateString(event.startAt), startTime: timeString(event.startAt), endDate: dateString(event.endAt), endTime: timeString(event.endAt), today })
    } else {
      this.setData({ companions, today, startDate: dateString(defaultStart.getTime()), endDate: dateString(defaultEnd.getTime()) })
    }
  },
  onTitleInput(event) { this.setData({ title: event.detail.value }) },
  toggleMember(event) {
    if (this.data.editing) { wx.showToast({ title: '创建后由创建者管理成员', icon: 'none' }); return }
    const id = event.currentTarget.dataset.id
    const selectedIds = this.data.selectedIds.includes(id) ? this.data.selectedIds.filter(item => item !== id) : this.data.selectedIds.concat(id)
    this.setData({ selectedIds, companions: this.data.companions.map(item => ({ ...item, selected: selectedIds.includes(item.id) })) })
  },
  inviteCompanion() { wx.showModal({ title: '邀请搭子', content: '请先保存当前事件草稿，再到「搭子」页通过微信分享邀请。微信登录和服务端关联接入后，成员可从邀请卡片直接加入。', showCancel: false, confirmText: '知道了' }) },
  onStartDate(event) { this.setData({ startDate: event.detail.value, endDate: this.data.endDate < event.detail.value ? event.detail.value : this.data.endDate }) },
  onStartTime(event) { this.setData({ startTime: event.detail.value }) },
  onEndDate(event) { this.setData({ endDate: event.detail.value }) },
  onEndTime(event) { this.setData({ endTime: event.detail.value }) },
  addStop() {
    wx.chooseLocation({
      success: result => {
        const stops = this.data.stops.concat({ id: `stop-${Date.now()}`, name: result.name || result.address, address: result.address, latitude: result.latitude, longitude: result.longitude })
        this.setData({ stops })
      },
      fail: error => { if (!/cancel/i.test(error.errMsg || '')) wx.showToast({ title: '暂时无法选择地点', icon: 'none' }) }
    })
  },
  removeStop(event) { this.setData({ stops: this.data.stops.filter(item => item.id !== event.currentTarget.dataset.id) }) },
  moveStop(event) {
    const index = Number(event.currentTarget.dataset.index)
    const nextIndex = event.currentTarget.dataset.direction === 'up' ? index - 1 : index + 1
    if (nextIndex < 0 || nextIndex >= this.data.stops.length) return
    const stops = this.data.stops.slice()
    ;[stops[index], stops[nextIndex]] = [stops[nextIndex], stops[index]]
    this.setData({ stops })
  },
  saveEvent() {
    if (this.data.saving) return
    const title = this.data.title.trim()
    if (!title) { wx.showToast({ title: '先给这场相聚起个名字', icon: 'none' }); return }
    if (!this.data.editing && !this.data.selectedIds.length) { wx.showToast({ title: '至少邀请一位搭子', icon: 'none' }); return }
    if (!this.data.startDate || !this.data.endDate) { wx.showToast({ title: '请选择开始和结束日期', icon: 'none' }); return }
    const startAt = combineDateTime(this.data.startDate, this.data.startTime)
    const endAt = combineDateTime(this.data.endDate, this.data.endTime)
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) { wx.showToast({ title: '结束时间需要晚于开始时间', icon: 'none' }); return }
    this.setData({ saving: true })
    const state = store.getState()
    const previous = this.eventId ? store.getEvent(this.eventId) : null
    const event = {
      ...(previous || {}),
      id: previous ? previous.id : `event-${Date.now()}`,
      title,
      subtitle: previous?.subtitle || title,
      creatorId: previous?.creatorId || state.user.id,
      memberIds: previous?.memberIds || [state.user.id, ...this.data.selectedIds],
      startAt,
      endAt,
      visibility: 'members',
      stops: this.data.stops.map((stop, index) => ({ ...stop, order: index })),
      createdAt: previous?.createdAt || Date.now(),
      updatedAt: Date.now(),
      moments: previous?.moments || []
    }
    const saved = store.upsertEvent(event, state.user.id)
    this.setData({ saving: false })
    if (!saved) { wx.showToast({ title: '事件保存失败，请重试', icon: 'none' }); return }
    store.setActiveEventId(event.id)
    wx.switchTab({ url: '/pages/event/index' })
  },
  goBack() { wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) }) }
})
