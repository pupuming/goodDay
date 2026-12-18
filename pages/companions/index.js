const store = require('../../utils/store')
const themeManager = require('../../utils/theme-manager')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')
const { renderEmoji, firstGrapheme } = require('../../utils/emoji')

Page({
  data: { companions: [], loaded: false, topInset: 72, themeClass: '' },
  onLoad() { this.setData({ topInset: system.contentTopInset() }) },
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

    themeManager.applyPageTheme(this)
    this.load()
    this.setData({ loaded: true })
  },
  load() {
    const events = store.getMemberEvents()
    const companions = store.getCompanions().map(item => {
      const name = renderEmoji(item.name || '')
      return {
        ...item,
        name,
        avatarLabel: firstGrapheme(name, '友'),
        eventCount: events.filter(event => event.memberIds.includes(item.id)).length
      }
    })
    this.setData({ companions })
    store.showAvatars?.(this, companions.map(companion => companion.id))
  },
  editCompanion(event) {
    const id = event.currentTarget.dataset.id
    const current = this.data.companions.find(item => item.id === id)
    if (id && !current) return
    wx.showModal({
      title: current ? '设置搭子备注' : '添加搭子备注',
      content: current?.name || '',
      editable: true,
      placeholderText: '输入备注名',
      confirmText: '保存',
      success: async result => {
        if (!result.confirm) return
        const name = (result.content || '').trim()
        if (!name || name.length > 24) {
          wx.showToast({ title: '请输入 1 至 24 字的昵称', icon: 'none' })
          return
        }
        if (await store.saveCompanion(id, name, store.getState()?.user?.id)) this.load()
        else wx.showToast({ title: '搭子保存失败', icon: 'none' })
      }
    })
  },
  removeCompanion(event) {
    const id = event.currentTarget.dataset.id
    wx.showModal({
      title: '移除这位搭子？',
      content: '搭子会从名单中移除。已有事件的成员和记录会保留。',
      confirmText: '移除',
      confirmColor: '#ED4956',
      success: async result => {
        if (!result.confirm) return
        if (await store.removeCompanion(id, store.getState()?.user?.id)) this.load()
        else wx.showToast({ title: '搭子移除失败', icon: 'none' })
      }
    })
  },
  goBack() { navigation.back() }
})
