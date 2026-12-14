const store = require('./utils/store')

App({
  onLaunch() {
    if (wx.cloud) {
      wx.cloud.init({ env: 'nonline-d5gidzvdec12faa19' })
      this.loginToCloud().catch(() => console.warn('暂未连接云端账号'))
    }
    store.useCloud()
    this.globalData.theme = store.getSettings().theme
  },
  loginToCloud() {
    if (this.accountRequest) return this.accountRequest
    this.accountRequest = wx.cloud.callFunction({ name: 'shiguangAccount' }).then(({ result }) => {
      if (!result || !result.userId) throw new Error('账号读取失败')
      this.globalData.currentUserId = result.userId
      return result.userId
    }).catch(error => {
      this.accountRequest = null
      throw error
    })
    return this.accountRequest
  },
  globalData: {
    currentUserId: '',
    theme: 'light',
    pendingAddAction: null
  }
})
