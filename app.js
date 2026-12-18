const store = require('./utils/store')

App({
  onLaunch() {
    if (typeof wx.onNeedPrivacyAuthorization === 'function') {
      wx.onNeedPrivacyAuthorization(resolve => {
        const askConsent = () => wx.showModal({
          title: '隐私保护授权',
          content: '请确认已阅读并同意微信隐私保护指引，再使用此功能。',
          confirmText: '同意',
          cancelText: '拒绝',
          success: result => resolve({ event: result.confirm ? 'agree' : 'disagree' }),
          fail: () => resolve({ event: 'disagree' })
        })
        if (typeof wx.openPrivacyContract !== 'function') return askConsent()
        wx.showModal({ title: '隐私保护提示', content: '继续前请先查看微信隐私保护指引。', confirmText: '查看指引', cancelText: '取消', success: result => {
          if (!result.confirm) return resolve({ event: 'disagree' })
          wx.openPrivacyContract({ success: askConsent, fail: () => resolve({ event: 'disagree' }) })
        }, fail: () => resolve({ event: 'disagree' }) })
      })
    }
    if (wx.cloud) {
      wx.cloud.init({ env: 'nonline-d5gidzvdec12faa19' })
      this.loginToCloud().catch(() => console.warn('暂未连接云端账号'))
    }
    store.ensureSeedData()
    store.useCloud()
    const settings = store.getSettings()
    this.globalData.theme = settings.theme
    this.globalData.skin = settings.skin || 'default'
  },
  loginToCloud() {
    if (this.globalData.signedOut) return Promise.reject(new Error('当前设备已退出登录'))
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
    skin: 'default',
    pendingAddAction: null
  }
})
