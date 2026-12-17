const HOME = '/pages/home/index'

function back(fallback = HOME) {
  if (getCurrentPages().length > 1) {
    wx.navigateBack({ fail: () => wx.switchTab({ url: fallback }) })
  } else {
    wx.switchTab({ url: fallback })
  }
}

function openPage(url) {
  wx.navigateTo({ url, fail: () => wx.showToast({ title: '暂时无法打开，请重试', icon: 'none' }) })
}

function eventUrl(page, eventId) {
  return '/pages/' + page + '/index?id=' + encodeURIComponent(eventId)
}

function momentUrl(eventId, momentId, focusComments = false) {
  return '/pages/moment-detail/index?eventId=' + encodeURIComponent(eventId) +
    '&momentId=' + encodeURIComponent(momentId) + (focusComments ? '&focusComments=1' : '')
}

module.exports = { back, openPage, eventUrl, momentUrl }
