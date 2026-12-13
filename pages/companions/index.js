const store = require('../../utils/store')
const system = require('../../utils/system')

Page({
  data: { companions: [], topInset: 32, themeClass: '' },
  onLoad() { this.setData({ topInset: system.topInset() }) },
  onShow() { this.setData({ themeClass: store.getSettings().theme === 'dark' ? 'dark-theme' : '' }); this.load(); this.getTabBar()?.setTheme(this.data.themeClass) },
  load() {
    const events = store.getEvents()
    const companions = store.getCompanions().map(item => ({ ...item, eventCount: events.filter(event => event.memberIds.includes(item.id)).length }))
    this.setData({ companions })
  },
  inviteCompanion() {
    wx.showModal({ title: '邀请搭子', content: '当前是本地演示版本。接入微信登录和云端服务后，这里会生成可分享的邀请卡片。', showCancel: false, confirmText: '知道了' })
  },
  showPrivacy() {
    wx.showModal({ title: '共同约定', content: '每段事件只对该事件成员可见。所有成员都可以发布动态。创建者负责管理事件信息。', showCancel: false, confirmText: '知道了' })
  }
})
