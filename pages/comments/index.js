const store = require('../../utils/store')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')

Page({
  data: { topInset: 72, themeClass: '', comments: [], momentText: '', eventTitle: '', ready: false },

  onLoad(options) {
    this.eventId = options.id
    this.momentId = options.momentId
    this.setData({ topInset: system.contentTopInset() })
  },

  async onPullDownRefresh() {
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },
  async onShow() {
    const synced = await store.refresh()
    const stack = getCurrentPages()
    if (stack[stack.length - 1] !== this) return
    this.setData({ syncFailed: !synced })
    if (!synced) {
      if (this.stopTimer) this.stopTimer()
      return
    }

    this.setData({ themeClass: store.getSettings().theme === 'dark' ? 'dark-theme' : '' })
    this.load()
  },

  load() {
    const userId = store.getState()?.user?.id
    const event = store.getMemberEvent(this.eventId)
    const moment = event?.moments?.find(item => item.id === this.momentId && !item.deletedAt)
    this.setData({
      ready: Boolean(moment), eventTitle: event?.title || '', momentText: moment?.text || '',
      comments: (moment?.comments || []).map(item => ({ ...item, canEdit: item.authorId === userId }))
    })
  },

  writeComment(event) {
    const commentId = event.currentTarget.dataset.id
    const current = this.data.comments.find(item => item.id === commentId && item.canEdit)
    if (commentId && !current) return
    wx.showModal({
      title: current ? '编辑回应' : '写回应',
      content: current?.text || '',
      editable: true,
      placeholderText: '输入回应',
      confirmText: current ? '保存' : '发送',
      success: async result => {
        if (!result.confirm) return
        const text = (result.content || '').trim()
        if (!text || text.length > 500) {
          wx.showToast({ title: '请输入 1 至 500 字', icon: 'none' })
          return
        }
        const user = store.getState()?.user
        const saved = current
          ? await store.updateMomentComment(this.eventId, this.momentId, current.id, user?.id, text)
          : await store.addMomentComment(this.eventId, this.momentId, user, text)
        if (saved) this.load()
        else wx.showToast({ title: '回应保存失败，请重试', icon: 'none' })
      }
    })
  },

  deleteComment(event) {
    const commentId = event.currentTarget.dataset.id
    wx.showModal({
      title: '删除这条回应？',
      confirmText: '删除',
      confirmColor: '#ad2b55',
      success: async result => {
        if (!result.confirm) return
        if (await store.deleteMomentComment(this.eventId, this.momentId, commentId, store.getState()?.user?.id)) this.load()
        else wx.showToast({ title: '回应删除失败', icon: 'none' })
      }
    })
  },

  goBack() { navigation.back('/pages/dynamic/index') }
})
