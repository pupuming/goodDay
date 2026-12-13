const store = require('../../utils/store')
const system = require('../../utils/system')

Page({
  data: { themeClass: '', darkMode: false, topInset: 32, user: {} },
  onLoad() { this.setData({ topInset: system.topInset() }) },
  onShow() {
    const settings = store.getSettings()
    const darkMode = settings.theme === 'dark'
    this.setData({ themeClass: darkMode ? 'dark-theme' : '', darkMode, user: store.getState()?.user || {} })
    this.getTabBar()?.setTheme(darkMode ? 'dark-theme' : '')
  },
  toggleDarkMode(event) {
    const darkMode = !!event.detail.value
    const theme = darkMode ? 'dark' : 'light'
    if (!store.saveSettings({ theme })) {
      wx.showToast({ title: '设置未能保存', icon: 'none' })
      return
    }
    getApp().globalData.theme = theme
    this.setData({ darkMode, themeClass: darkMode ? 'dark-theme' : '' })
    this.getTabBar()?.setTheme(darkMode ? 'dark-theme' : '')
    wx.showToast({ title: darkMode ? '已切换深色模式' : '已切换浅色模式', icon: 'none' })
  },
  openCompanions() { wx.navigateTo({ url: '/pages/companions/index' }) },
  showAbout() { wx.showModal({ title: '拾光 · 本地演示版', content: '这段演示数据保存在当前设备。邀请、登录和成员间同步尚未接入。', showCancel: false, confirmText: '知道了' }) },
  goBack() { wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/index' }) }) }
})
