const store = require('../../utils/store')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')

Page({
  data: { themeClass: '', darkMode: false, topInset: 32, user: {}, accountStatus: '正在连接', accountNumber: '' },
  onLoad() { this.setData({ topInset: system.contentTopInset() }) },
  onShow() {
    this.refreshAccount()
    const settings = store.getSettings()
    const darkMode = settings.theme === 'dark'
    this.setData({ themeClass: darkMode ? 'dark-theme' : '', darkMode, user: store.getState()?.user || {} })
    this.getTabBar()?.setTheme(darkMode ? 'dark-theme' : '')
  },
  async refreshAccount() {
    try {
      const id = await getApp().loginToCloud()
      this.setData({ user: store.getState()?.user || { name: '搭子' + id.slice(0, 4) }, accountStatus: '已登录', accountNumber: id.slice(0, 12) })
    } catch (error) {
      this.setData({ accountStatus: '连接失败，点此重试', accountNumber: '' })
    }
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
  openCompanions() { navigation.openPage('/pages/companions/index') },
  showAbout() { wx.showModal({ title: '关于拾光', content: '微信账号通过云开发登录。相聚、动态和照片保存在云端，加入相聚的成员可以查看。收藏与主题保存在本机。', showCancel: false, confirmText: '知道了' }) },
  goBack() { navigation.back() }
})
