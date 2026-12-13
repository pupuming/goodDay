function topInset() {
  try {
    const info = wx.getSystemInfoSync()
    return Math.max(0, Number(info.statusBarHeight) || 0) + 8
  } catch (error) {
    return 32
  }
}

module.exports = { topInset }
