function requirePrivacyAuthorization() {
  if (typeof wx.requirePrivacyAuthorize !== 'function') return Promise.resolve(true)
  return new Promise(resolve => {
    wx.requirePrivacyAuthorize({
      success: () => resolve(true),
      fail: () => resolve(false)
    })
  })
}

async function setClipboardData(options) {
  const allowed = await requirePrivacyAuthorization()
  if (!allowed) {
    wx.showToast({ title: '同意隐私保护指引后才能复制邀请码', icon: 'none' })
    return false
  }
  wx.setClipboardData(options)
  return true
}

module.exports = { requirePrivacyAuthorization, setClipboardData }
