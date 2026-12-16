const navigation = require('../../utils/navigation')
const system = require('../../utils/system')

Page({
  data: { loading: true, retryable: false, topInset: 32 },
  onLoad({ id, momentId }) {
    this.setData({ topInset: system.contentTopInset(), retryable: Boolean(id && momentId) })
    if (!id || !momentId) return this.setData({ loading: false })
    this.target = navigation.eventUrl('event', id) + '&commentId=' + encodeURIComponent(momentId)
    this.openComments()
  },
  openComments() {
    this.setData({ loading: true })
    wx.redirectTo({ url: this.target, fail: () => this.setData({ loading: false }) })
  },
  goBack() { navigation.back('/pages/dynamic/index') }
})
