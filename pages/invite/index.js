const store = require('../../utils/store')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')

const invitation = require('../../utils/invitation')
const privacy = require('../../utils/privacy')

Page({
  data: { event: {}, members: [], topInset: 32, loading: true, joining: false, code: '', syncFailed: false },
  onLoad(options) {
    let sceneCode = ''
    try { sceneCode = options.scene ? decodeURIComponent(options.scene) : '' } catch (_) { sceneCode = options.scene || '' }
    const code = options.code || sceneCode
    this.fromCard = options.code != null || options.scene != null
    this.eventId = options.id || ''
    this.setData({ topInset: system.contentTopInset(), fromCard: this.fromCard, code })
  },
  async onShow() {
    if (this.fromCard) {
      if (!this.data.joinError) await this.acceptInvite()
      return
    }
    if (!await store.refresh()) { this.setData({ loading: false, event: {}, members: [], syncFailed: true }); return }
    await this.refresh()
  },
  async refresh() {
    const event = store.getMemberEvent(this.eventId)
    this.setData({ syncFailed: false, qrSrc: '', qrError: '' })
    if (!event) { this.setData({ event: {}, members: [], loading: false, canInvite: false, shareCode: '' }); return }
    const members = store.getEventMembers(event)
    const canManage = event.creatorId === store.getState().user.id
    const full = members.length >= store.MAX_EVENT_MEMBERS
    this.setData({ event, members, memberCount: members.length, full, canManage, loading: false })
    store.showAvatars?.(this, members.map(member => member.id))
    await invitation.prepare(this, event.id)
    if (this.data.canInvite && this.data.shareCode) this.loadInviteQRCode(event.id, this.data.shareCode)
  },
  async loadInviteQRCode(eventId, code) {
    const version = wx.getAccountInfoSync?.().miniProgram?.envVersion || 'release'
    try {
      const result = await store.getInviteQRCode(eventId, code, version)
      if (this.closed || this.data.shareCode !== code || result.expiresAt <= Date.now()) return
      const path = wx.env.USER_DATA_PATH + '/invite-' + code + '.png'
      wx.getFileSystemManager().writeFileSync(path, result.qrBase64, 'base64')
      this.setData({ qrSrc: path, qrError: '' })
    } catch (_) {
      if (!this.closed && this.data.shareCode === code) this.setData({ qrSrc: '', qrError: '二维码暂时无法生成，可使用微信分享或复制邀请码' })
    }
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
  onShareAppMessage(event) {
    if (!this.data.shareExpiresAt || this.data.shareExpiresAt <= Date.now()) {
      wx.showToast({ title: '邀请码已过期，正在更新', icon: 'none' })
      invitation.prepare(this, this.eventId)
      return { title: '拾光', path: '/pages/home/index' }
    }
    return invitation.share.call(this, event)
  },
  async retryInvite() {
    this.setData({ qrSrc: '', qrError: '' })
    await invitation.retry.call(this)
    if (this.data.canInvite && this.data.shareCode) await this.loadInviteQRCode(this.eventId, this.data.shareCode)
  },
  copyCode() {
    if (!this.data.canInvite || this.data.full) return
    if (this.data.event.endAt > Date.now() && this.data.shareCode && this.data.shareExpiresAt > Date.now()) privacy.setClipboardData({ data: this.data.shareCode, success: () => wx.showToast({ title: '邀请码已复制', icon: 'success' }), fail: () => wx.showToast({ title: '复制失败，请重试', icon: 'none' }) })
    else if (this.data.shareCode) wx.showToast({ title: '邀请码已过期，请重新生成', icon: 'none' })
  },
  previewInviteQRCode() {
    if (this.data.qrSrc) wx.previewImage({ current: this.data.qrSrc, urls: [this.data.qrSrc] })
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
