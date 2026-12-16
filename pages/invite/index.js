const store = require('../../utils/store')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')

const invitation = require('../../utils/invitation')

Page({
  data: { event: {}, members: [], topInset: 32, loading: true, joining: false, code: '' },
  onLoad(options) {
    this.fromCard = Object.prototype.hasOwnProperty.call(options, 'code')
    this.eventId = options.id || ''
    this.setData({ topInset: system.contentTopInset(), fromCard: this.fromCard, code: options.code || '' })
  },
  async onShow() {
    if (this.fromCard) {
      if (!this.data.joinError) await this.acceptInvite()
      return
    }
    if (!await store.refresh()) { this.setData({ loading: false, event: {}, members: [] }); return }
    await this.refresh()
  },
  async refresh() {
    const event = store.getMemberEvent(this.eventId)
    if (!event) { this.setData({ event: {}, loading: false }); return }
    const members = store.getEventMembers(event)
    const canManage = event.creatorId === store.getState().user.id
    const full = members.length >= store.MAX_EVENT_MEMBERS
    this.setData({ event, members, memberCount: members.length, full, canManage, loading: false })
    store.showAvatars?.(this, members.map(member => member.id))
    await invitation.prepare(this, event.id)
  },
  onUnload() { this.closed = true },
  async acceptInvite() {
    if (this.closed || this.data.joining) return
    this.setData({ joining: true, loading: true, joinError: '' })
    try {
      if (!/^[a-f0-9]{32}$/.test(this.data.code)) throw { publicMessage: '邀请码无效，请联系创建者重新邀请' }
      const id = await store.joinByCode(this.data.code)
      if (this.closed) return
      try { store.setActiveEventId(id) } catch (error) { /* 本机存储不足也可直接打开 */ }
      const stack = getCurrentPages()
      if (stack[stack.length - 1] !== this) {
        this.setData({ joining: false })
        return
      }
      wx.redirectTo({
        url: navigation.eventUrl('event', id),
        fail: () => this.setData({ joining: false, loading: false, joinError: '已加入，打开详情失败，请重试', retryable: true })
      })
    } catch (error) {
      if (this.closed) return
      const joinError = error.publicMessage || '连接失败，请检查网络后重试'
      this.setData({ joining: false, loading: false, joinError, retryable: /重试|网络|登录/.test(joinError) })
    }
  },
  onShareAppMessage: invitation.share,
  retryInvite: invitation.retry,
  copyCode() {
    if (this.data.event.endAt > Date.now() && this.data.shareCode) wx.setClipboardData({ data: this.data.shareCode })
  },
  removeMember(event) {
    const memberId = event.currentTarget.dataset.id
    wx.showModal({
      title: '移除这位成员？',
      content: '已有的动态和回应会保留。之前发出的邀请码将失效。',
      confirmText: '移除',
      success: async result => {
        if (result.confirm && await store.removeEventMember(this.eventId, memberId)) this.refresh()
      }
    })
  },
  goBack() { navigation.back() }
})
