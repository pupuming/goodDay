const store = require('../../utils/store')
const system = require('../../utils/system')
const date = require('../../utils/date')
const navigation = require('../../utils/navigation')
const { renderEmoji, firstGrapheme } = require('../../utils/emoji')

const BOOKMARKS_KEY = 'shiguang-bookmarked-moments'

function bookmarkStorageKey(userId) {
  return BOOKMARKS_KEY + ':' + userId
}

Page({
  data: { moments: [], profileAvatars: {}, loaded: false, syncFailed: false, topInset: 32, themeClass: '' },
  onLoad() { this.setData({ topInset: system.contentTopInset() }) },
  async onPullDownRefresh() {
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },
  async onShow() {
    const dark = store.getSettings().theme === 'dark'
    this.setData({ themeClass: dark ? 'dark-theme' : '' })
    const synced = await store.refresh()
    const stack = getCurrentPages()
    if (stack[stack.length - 1] !== this) return
    this.setData({ syncFailed: !synced })
    if (!synced) return
    this.load()
    this.setData({ loaded: true })
  },
  load() {
    const state = store.getState() || { user: {} }
    const userId = state.user?.id
    const bookmarks = new Set(userId ? wx.getStorageSync(bookmarkStorageKey(userId)) || [] : [])
    const events = store.getMemberEvents(userId)
    const moments = events.flatMap(event => (event.moments || []).filter(moment => !moment.deletedAt).map(moment => {
      const key = `${event.id}:${moment.id}`
      if (!bookmarks.has(key)) return null
      const authorName = renderEmoji(moment.authorName || '朋友')
      return {
        ...moment,
        key,
        eventId: event.id,
        groupName: renderEmoji(event.title || ''),
        authorName,
        avatarLabel: firstGrapheme(authorName, '友'),
        locationName: renderEmoji(moment.locationName || ''),
        text: renderEmoji(moment.text || ''),
        images: moment.images || [],
        timeLabel: Number.isFinite(moment.createdAt) ? date.formatDate(moment.createdAt, { year: true, time: true }) : ''
      }
    }).filter(Boolean)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    this.setData({ moments })
    store.showAvatars?.(this, moments.filter(moment => !moment.authorRemoved).map(moment => moment.authorId))
    store.loadPhotos(this, moments, () => this.load())
  },
  removeBookmark(event) {
    const key = event.currentTarget.dataset.key
    const userId = store.getState()?.user?.id
    if (!userId || !key) return
    const storageKey = bookmarkStorageKey(userId)
    const bookmarks = new Set(wx.getStorageSync(storageKey) || [])
    bookmarks.delete(key)
    try {
      wx.setStorageSync(storageKey, [...bookmarks])
      this.load()
      wx.showToast({ title: '已取消收藏', icon: 'none' })
    } catch (_) {
      wx.showToast({ title: '操作失败，请重试', icon: 'none' })
    }
  },
  previewPhoto(event) {
    const { key, src } = event.currentTarget.dataset
    const moment = this.data.moments.find(item => item.key === key)
    if (moment) wx.previewImage({ current: src, urls: moment.images })
  },
  openEvent(event) { navigation.openPage(navigation.eventUrl('event', event.currentTarget.dataset.eventId)) },
  openMomentDetail(event) {
    const { eventId, id } = event.currentTarget.dataset
    navigation.openPage(navigation.momentUrl(eventId, id))
  },
  goBack() { navigation.back() }
})
