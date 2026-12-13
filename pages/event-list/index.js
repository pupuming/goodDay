const store = require('../../utils/store')
const date = require('../../utils/date')
const system = require('../../utils/system')

Page({
  data: { events: [], visibleEvents: [], filter: 'upcoming', topInset: 32, themeClass: '' },
  onLoad() { this.setData({ topInset: system.topInset() }) },
  onShow() { this.setData({ themeClass: store.getSettings().theme === 'dark' ? 'dark-theme' : '' }); this.load(); this.getTabBar()?.setTheme(this.data.themeClass) },
  load() {
    const state = store.getState()
    const events = store.getEvents().map(event => ({
      ...event,
      memberNames: event.memberIds.map(id => id === state.user.id ? state.user.name : state.companions.find(item => item.id === id)?.name).filter(Boolean).join('、'),
      dateRange: date.durationLabel(event.startAt, event.endAt),
      route: (event.stops || []).map(stop => stop.name).join(' → ') || '地点待添加',
      phaseLabel: ({ before: '事前准备 · 共同期待', during: '相聚进行中', after: '已珍藏 · 随时回看' })[date.phaseFor(event)]
    })).sort((left, right) => left.startAt - right.startAt)
    this.setData({ events })
    this.filterEvents()
  },
  setFilter(event) { this.setData({ filter: event.currentTarget.dataset.filter }); this.filterEvents() },
  filterEvents() {
    const now = Date.now()
    const visibleEvents = this.data.events.filter(event => this.data.filter === 'upcoming' ? event.endAt > now : event.endAt <= now)
    this.setData({ visibleEvents })
  },
  openEvent(event) { store.setActiveEventId(event.currentTarget.dataset.id); wx.switchTab({ url: '/pages/event/index' }) },
  createEvent() { wx.navigateTo({ url: '/pages/event-form/index' }) }
})
