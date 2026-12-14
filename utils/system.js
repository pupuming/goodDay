function topInset() {
  try {
    const info = wx.getSystemInfoSync()
    return Math.max(0, Number(info.statusBarHeight) || 0) + 8
  } catch (error) {
    return 32
  }
}

function contentTopInset() {
  const fallback = topInset() + 38
  try {
    const bottom = wx.getMenuButtonBoundingClientRect().bottom
    return bottom > 0 ? bottom + 10 : fallback
  } catch (error) {
    return fallback
  }
}

module.exports = { topInset, contentTopInset }
