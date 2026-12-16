const store = require('../../utils/store')
const date = require('../../utils/date')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')

Page({
  data: { events: [], visibleEvents: [], filter: 'all', topInset: 32, themeClass: '' },
  onLoad() { this.setData({ topInset: system.contentTopInset() }) },
  async onPullDownRefresh() {
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },
  async onShow() {
    const synced = await store.refresh()
    const stack = getCurrentPages()
    if (stack[stack.length - 1] !== this) return
    this.setData({ syncFailed: !synced })
    if (!synced) {
      if (this.stopTimer) this.stopTimer()
      return
    }
    this.setData({ themeClass: store.getSettings().theme === 'dark' ? 'dark-theme' : '' })
    this.load()
    this.getTabBar()?.setTheme(this.data.themeClass)
  },
  load() {
    const now = Date.now()
    const events = store.getMemberEvents().map(event => {
      const phase = date.phaseFor(event, now)
      return {
        ...event, moments: [],
        memberNames: store.getEventMembers(event).map(member => member.name).join('、'),
        dateRange: date.durationLabel(event.startAt, event.endAt),
        route: (event.stops || []).map(stop => stop.name).join(' → ') || event.location?.name || '地点待添加',
        phase,
        phaseLabel: ({ before: '期待中', during: '进行中', after: '已完成' })[phase]
      }
    }).sort((left, right) => left.startAt - right.startAt)
    this.setData({ events })
    this.filterEvents()
    events.forEach(event => store.showEventCover?.(this, event, image => {
      if (!image.src) return
      const nextEvents = this.data.events.map(item => item.id === event.id
        ? { ...item, coverSrc: image.src, coverStyle: 'object-position:' + image.crop.x + '% ' + image.crop.y + '%;transform:scale(' + image.crop.zoom + ')' }
        : item)
      this.setData({ events: nextEvents })
      this.filterEvents()
    }))
  },
  setFilter(event) { this.setData({ filter: event.currentTarget.dataset.filter }); this.filterEvents() },
  filterEvents() {
    const { events, filter } = this.data
    const visibleEvents = filter === 'all' ? events : events.filter(event => event.phase === filter)
    this.setData({ visibleEvents })
  },
  openEvent(event) { navigation.openPage(navigation.eventUrl('event', event.currentTarget.dataset.id)) },
  goBack() { navigation.back() }
})
