const store = require('./store')

function leave(page, message) {
  clearListener(page)
  wx.switchTab({
    url: '/pages/home/index',
    success: () => wx.showToast({ title: message, icon: 'none' }),
    fail: () => wx.reLaunch({
      url: '/pages/home/index',
      success: () => wx.showToast({ title: message, icon: 'none' }),
      fail: () => page.setData({ deleteStage: 'pending' })
    })
  })
}

function dismiss() {
  if (this.data.deleteStage !== 'pending') return
  clearListener(this)
  this.setData({ deleteStage: '' })
  wx.switchTab({ url: '/pages/home/index', fail: () => wx.navigateBack({ fail: () => {} }) })
}

function clearListener(page) {
  if (page.onDeleteReconnect) {
    wx.offNetworkStatusChange(page.onDeleteReconnect)
    page.onDeleteReconnect = null
  }
}

async function verify() {
  if (this.data.deleteStage !== 'pending') return
  this.setData({ deleteStage: 'checking' })
  const synced = await store.refresh().catch(() => false)
  if (this.deleteDisposed) return
  if (!synced) {
    this.setData({ deleteStage: 'pending' })
    if (!this.onDeleteReconnect && wx.onNetworkStatusChange) {
      this.onDeleteReconnect = status => {
        if (status.isConnected && getCurrentPages().slice(-1)[0] === this) verify.call(this)
      }
      wx.onNetworkStatusChange(this.onDeleteReconnect)
    }
    return
  }
  clearListener(this)
  if (store.getState()?.user?.id !== this.deleteActor) return leave(this, '账号已变更')
  if (!store.getMemberEvent(this.eventId)) return leave(this, '事件已删除')
  this.setData({ deleteStage: '' })
  wx.showToast({ title: '事件仍存在，可重新删除', icon: 'none' })
}

function request() {
  if (this.data.deleteStage || this.data.saving || this.data.submitting || this.data.choosingPlace) return
  const event = store.getMemberEvent(this.eventId)
  const actor = store.getState()?.user?.id
  if (!actor || event?.creatorId !== actor) return
  this.setData({ deleteStage: 'confirming' })
  wx.showModal({
    title: '删除整个事件？',
    content: '删除「' + event.title + '」后，所有成员都将无法查看这场相聚及其中的动态和照片。',
    confirmText: '确认删除',
    confirmColor: '#ED4956',
    fail: () => this.setData({ deleteStage: '' }),
    success: async result => {
      if (this.deleteDisposed) return
      if (!result.confirm) return this.setData({ deleteStage: '' })
      this.deleteActor = actor
      this.setData({ deleteStage: 'deleting' })
      let deleted
      try { deleted = await store.deleteEvent(this.eventId, actor) } catch (_) { deleted = false }
      if (this.deleteDisposed) return
      if (deleted) return leave(this, '事件已删除')
      this.setData({ deleteStage: 'pending' })
      await verify.call(this)
    }
  })
}

function dispose(page) {
  page.deleteDisposed = true
  clearListener(page)
}

module.exports = { request, verify, dispose, dismiss }
