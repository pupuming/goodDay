const store = require('../../utils/store')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')

const invitation = require('../../utils/invitation')
const privacy = require('../../utils/privacy')
const { renderEmoji, firstGrapheme } = require('../../utils/emoji')

Page({
  data: { event: {}, members: [], topInset: 32, themeClass: '', loading: true, joining: false, code: '', syncFailed: false, qrLoading: false },
  onLoad(options) {
    let sceneCode = ''
    try { sceneCode = options.scene ? decodeURIComponent(options.scene) : '' } catch (_) { sceneCode = options.scene || '' }
    const code = options.code || sceneCode
    this.fromCard = options.code != null || options.scene != null
    this.eventId = options.id || ''
    this.setData({ topInset: system.contentTopInset(), fromCard: this.fromCard, code })
  },
  async onShow() {
    let dark = false
    try { dark = store.getSettings?.().theme === 'dark' } catch (_) {}
    this.setData({ themeClass: dark ? 'dark-theme' : '' })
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
    const members = store.getEventMembers(event).map(m => ({ ...m, name: renderEmoji(m.name), initial: firstGrapheme(m.name, '友') }))
    const canManage = event.creatorId === store.getState().user.id
    const full = members.length >= store.MAX_EVENT_MEMBERS
    this.setData({ event: { ...event, title: renderEmoji(event.title || '') }, members, memberCount: members.length, full, canManage, loading: false })
    store.showAvatars?.(this, members.map(member => member.id))
    await invitation.prepare(this, event.id)
    if (this.data.canInvite && this.data.shareCode) this.loadInviteQRCode(event.id, this.data.shareCode)
  },
  async loadInviteQRCode(eventId, code) {
    const version = wx.getAccountInfoSync?.().miniProgram?.envVersion || 'release'
    this.setData({ qrLoading: true })
    try {
      const result = await store.getInviteQRCode(eventId, code, version)
      if (this.closed || this.data.shareCode !== code || result.expiresAt <= Date.now()) return
      const path = wx.env.USER_DATA_PATH + '/invite-' + code + '.png'
      wx.getFileSystemManager().writeFileSync(path, result.qrBase64, 'base64')
      this.setData({ qrSrc: path, qrError: '', qrLoading: false })
    } catch (_) {
      if (!this.closed && this.data.shareCode === code) this.setData({ qrSrc: '', qrError: '二维码暂时无法生成，可使用微信分享或复制邀请码', qrLoading: false })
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
    if (event?.from === 'menu' || !this.data.canInvite) return { title: 'gooddays', path: '/pages/home/index' }
    if (!this.data.shareExpiresAt || this.data.shareExpiresAt <= Date.now()) {
      wx.showToast({ title: '邀请码已过期，正在更新', icon: 'none' })
      invitation.prepare(this, this.eventId)
      return { title: 'gooddays', path: '/pages/home/index' }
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
    if (this.data.event.endAt <= Date.now()) {
      wx.showToast({ title: '相聚已结束，无法复制邀请码', icon: 'none' })
      return
    }
    if (this.data.shareCode && this.data.shareExpiresAt > Date.now()) {
      privacy.setClipboardData({ data: this.data.shareCode, success: () => wx.showToast({ title: '邀请码已复制', icon: 'success' }), fail: () => wx.showToast({ title: '复制失败，请重试', icon: 'none' }) })
    } else if (this.data.shareCode) {
      wx.showToast({ title: '邀请码已过期，正在重新生成', icon: 'none' })
      this.retryInvite()
    }
  },
  previewInviteQRCode() {
    if (this.data.qrSrc) wx.previewImage({ current: this.data.qrSrc, urls: [this.data.qrSrc] })
  },
  removeMember(event) {
    if (this.removingMember) return
    const memberId = event.currentTarget.dataset.id
    const member = this.data.members.find(item => item.id === memberId)
    const confirmColor = this.data.themeClass ? '#FF6672' : '#ED4956'
    wx.showModal({
      title: member ? `移除「${member.name}」？` : '移除这位成员？',
      content: '已有的动态和回应会保留。之前发出的邀请码将失效。',
      confirmText: '移除',
      confirmColor,
      success: async result => {
        if (!result.confirm || this.removingMember) return
        this.removingMember = true
        try {
          if (await store.removeEventMember(this.eventId, memberId)) {
            wx.showToast({ title: '已移除成员', icon: 'none' })
            this.refresh()
          } else {
            wx.showToast({ title: '移除失败，请重试', icon: 'none' })
          }
        } finally { this.removingMember = false }
      }
    })
  },
  goBack() { navigation.back() }
})
