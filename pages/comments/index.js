const store = require('../../utils/store')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')

Page({
  ...require('../../utils/comment-panel'),
  data: { topInset: 72, themeClass: '', comments: [] },

  onLoad(options) {
    this.setData({ commentEventId: options.id, commentMomentId: options.momentId, topInset: system.contentTopInset() })
  },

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
  },

  load() { this.refreshComments() },
  closeComments() { if (!this.data.commentBusy) navigation.back('/pages/dynamic/index') }
})
