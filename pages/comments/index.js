const navigation = require('../../utils/navigation')
const system = require('../../utils/system')

Page({
  data: { loading: true, retryable: false, topInset: 32 },
  onLoad({ id, eventId, momentId }) {
    const ownerId = eventId || id
    this.setData({ topInset: system.contentTopInset(), retryable: Boolean(ownerId && momentId) })
    if (!ownerId || !momentId) return this.setData({ loading: false })
    this.target = navigation.momentUrl(ownerId, momentId, true)
    this.openComments()
  },
  openComments() {
    this.setData({ loading: true })
    wx.redirectTo({ url: this.target, fail: () => this.setData({ loading: false }) })
  },
  goBack() { navigation.back('/pages/dynamic/index') }
})
