const { coverStyle, systemCover, FALLBACK_COVER } = require('../../utils/event-cover')
const store = require('../../utils/store')
const themeManager = require('../../utils/theme-manager')
const date = require('../../utils/date')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')
const { renderEmoji } = require('../../utils/emoji')

Page({
  data: { events: [], visibleEvents: [], filter: 'all', loaded: false, topInset: 32, themeClass: '' },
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
    themeManager.applyPageTheme(this)
    this.load()
    this.setData({ loaded: true })
  },
  load() {
    const now = Date.now()
    const phaseRank = { during: 0, before: 1, after: 2 }
    const events = store.getMemberEvents().map(event => {
      const phase = date.phaseFor(event, now)
      return {
        ...event, title: renderEmoji(event.title || ''), moments: [], coverSrc: systemCover(event), coverStyle: '',
        memberNames: store.getEventMembers(event).map(member => renderEmoji(member.name)).join('、'),
        dateRange: date.durationLabel(event.startAt, event.endAt),
        route: (event.stops || []).map(stop => renderEmoji(stop.name)).join(' → ') || renderEmoji(event.location?.name || '') || '地点待添加',
        phase,
        phaseLabel: ({ before: '期待中', during: '进行中', after: '已完成' })[phase]
      }
    }).sort((left, right) => {
      if (phaseRank[left.phase] !== phaseRank[right.phase]) return phaseRank[left.phase] - phaseRank[right.phase]
      return left.phase === 'after' ? right.endAt - left.endAt : left.startAt - right.startAt
    })
    this.setData({ events })
    this.filterEvents()
    events.forEach(event => store.showEventCover?.(this, event, image => {
      if (!image.src) return
      const nextEvents = this.data.events.map(item => item.id === event.id
        ? { ...item, coverSrc: image.src, coverStyle: coverStyle(image.crop) }
        : item)
      this.setData({ events: nextEvents })
      this.filterEvents()
    }))
  },
  onEventCoverError(event) {
    const id = event.currentTarget.dataset.id
    const item = this.data.events.find(entry => entry.id === id)
    if (!item) return
    const coverSrc = item.coverStyle ? systemCover(item) : FALLBACK_COVER
    if (coverSrc === item.coverSrc) return
    this.setData({ events: this.data.events.map(entry => entry.id === id ? { ...entry, coverSrc, coverStyle: '' } : entry) })
    this.filterEvents()
  },
  setFilter(event) { this.setData({ filter: event.currentTarget.dataset.filter }); this.filterEvents() },
  filterEvents() {
    const { events, filter } = this.data
    const visibleEvents = filter === 'all' ? events : events.filter(event => event.phase === filter)
    this.setData({ visibleEvents })
  },
  createEvent() { navigation.openPage('/pages/event-form/index') },
  openEvent(event) { navigation.openPage(navigation.eventUrl('event', event.currentTarget.dataset.id)) },
  goBack() { navigation.back() }
})
