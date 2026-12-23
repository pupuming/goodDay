const store = require('../../utils/store')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')
const themeManager = require('../../utils/theme-manager')
const ai = require('../../utils/ai')

const { nickname } = require('../../utils/nickname')
const { renderEmoji } = require('../../utils/emoji')
const cropper = require('../../utils/avatar-crop')
const privacy = require('../../utils/privacy')
const BOOKMARKS_KEY = 'shiguang-bookmarked-moments'

function countBookmarks(userId) {
  if (!userId) return 0
  try {
    const list = wx.getStorageSync(BOOKMARKS_KEY + ':' + userId)
    return Array.isArray(list) ? list.length : 0
  } catch (_) { return 0 }
}

Page({
  data: { themeClass: '', skin: 'default', skinMeta: themeManager.getSkinMeta('default'), skins: themeManager.SKINS, darkMode: false, notificationEnabled: false, topInset: 32, user: {}, userNameDisplay: '', bookmarkCount: 0, avatarSrc: '', editor: '', saving: false, keyboard: 0,
    canChoose: false, draft: '', nameLength: 0, nameError: '', cropReady: false, accountStatus: '正在连接', accountNumber: '', accountFailed: false },
  onLoad() { this.setData({ topInset: system.contentTopInset(), canChoose: wx.canIUse('button.open-type.chooseAvatar') }) },
  onShow() {
    if (!this.data.editor) this.refreshAccount()
    const settings = store.getSettings()
    const { themeClass, skin, dark, meta } = themeManager.applyPageTheme(this)
    const user = store.getState()?.user || {}
    const skins = themeManager.buildSkinCatalog({ userId: user.id, activeSkin: skin })
    this.setData({
      themeClass,
      skin,
      skinMeta: meta,
      skins,
      darkMode: dark,
      notificationEnabled: !!settings.notificationEnabled,
      user,
      userNameDisplay: renderEmoji(user.name || ''),
      bookmarkCount: countBookmarks(user.id)
    })
    this.syncSkinsFromCloud()
  },
  async refreshAccount(event) {
    if (this.refreshing || this.data.saving) return
    this.refreshing = true
    try {
      const id = await getApp().loginToCloud()
      if (event || !store.getState()?.user) {
        if (!await store.refresh()) throw new Error('请重试')
      }
      const user = store.getState().user
      if (user.id !== id) throw new Error('请重试')
      this.setData({ user, userNameDisplay: renderEmoji(user.name || ''), bookmarkCount: countBookmarks(user.id), accountStatus: '已登录', accountNumber: id.slice(0, 12), accountFailed: false })
      store.showAvatar(this)
    } catch (error) {
      this.setData({ user: {}, userNameDisplay: '', bookmarkCount: 0, avatarSrc: '', accountStatus: '连接失败，点此重试', accountNumber: '', accountFailed: true })
    } finally { this.refreshing = false }
  },
  openEditor(event) {
    if (!this.data.user.id) return this.refreshAccount(event)
    const editor = event.currentTarget.dataset.editor
    this.setData({ editor })
    if (editor === 'name') this.changeName({ detail: { value: this.data.user.name } })
  },
  closeEditor() {
    if (this.data.saving) return
    this.crop = this.drag = null
    this.setData({ editor: '', keyboard: 0, cropReady: false, draft: '', error: '' })
  },
  changeName({ detail }) {
    const { length, error } = nickname(detail.value)
    this.setData({ draft: detail.value, nameLength: length, nameError: error, error: '' })
  },
  onKeyboard({ detail }) {
    if (this.data.editor === 'name') this.setData({ keyboard: detail.height || 0 })
  },
  onChooseAvatar({ detail }) {
    if (detail.avatarUrl) this.beginCrop(detail.avatarUrl)
  },
  chooseAlbum() {
    const options = {
      count: 1, sourceType: ['album'],
      success: res => this.beginCrop(res.tempFiles?.[0]?.tempFilePath || res.tempFilePaths?.[0]),
      fail: err => {
        if (/cancel/i.test(err.errMsg || '')) return
        if (/auth deny|authorize no response|permission denied|privacy/i.test(err.errMsg || '')) wx.showModal({ title: '需要照片权限', content: '请在小程序设置中允许使用照片，然后重新选择。', confirmText: '去设置', success: result => { if (result.confirm) wx.openSetting() } })
        else this.setData({ error: '无法读取照片，请重试' })
      }
    }
    privacy.requirePrivacyAuthorization().then(allowed => {
      if (!allowed) return wx.showToast({ title: '同意隐私保护指引后才能选择照片', icon: 'none' })
      if (wx.chooseMedia) wx.chooseMedia({ ...options, mediaType: ['image'] })
      else wx.chooseImage(options)
    }).catch(() => wx.showToast({ title: '隐私授权失败，请重试', icon: 'none' }))
  },
  beginCrop(path) {
    if (!path || this.data.editor !== 'avatar') return
    this.setData({ editor: 'crop', error: '', cropReady: false }, async () => {
      try {
        const crop = await cropper.create(this, path)
        if (this.data.editor !== 'crop') return
        this.crop = crop
        this.setData({ cropReady: true, lowRes: Math.min(crop.image.width, crop.image.height) < 512 })
      } catch (error) {
        if (this.data.editor === 'crop') this.setData({ editor: 'avatar', error: '无法打开图片，请重新选择' })
      }
    })
  },
  panStart({ touches }) {
    if (!this.crop || this.data.saving) return
    this.drag = { touch: touches[0], x: this.crop.x, y: this.crop.y }
  },
  panMove({ touches }) {
    if (!this.drag || !this.crop || this.data.saving) return
    const { touch, x, y } = this.drag
    this.crop.x = x + (touches[0].clientX - touch.clientX) * this.crop.scale
    this.crop.y = y + (touches[0].clientY - touch.clientY) * this.crop.scale
    cropper.draw(this.crop)
  },
  zoomCrop({ detail }) {
    if (!this.crop || this.data.saving) return
    const zoom = detail.value / 100
    this.crop.x *= zoom / this.crop.zoom
    this.crop.y *= zoom / this.crop.zoom
    this.crop.zoom = zoom
    cropper.draw(this.crop)
  },
  confirmName({ detail }) {
    this.changeName({ detail })
    return this.saveEditor()
  },
  confirmRestoreAvatar() {
    if (this.data.saving) return
    wx.showModal({
      title: '恢复默认头像？',
      content: '当前自定义头像将被移除。',
      confirmText: '恢复默认',
      confirmColor: this.data.darkMode ? '#FF6672' : '#ED4956',
      success: result => { if (result.confirm) this.saveEditor() }
    })
  },
  async saveEditor() {
    const { editor, saving, nameError, draft } = this.data
    if (saving || !editor || (editor === 'name' && nameError) || (editor === 'crop' && !this.crop)) return
    this.setData({ saving: true, error: '' })
    try {
      const value = editor === 'name' ? draft.trim() : editor === 'crop' ? await cropper.exportImage(this.crop) : ''
      const user = await store.saveProfile(editor === 'name' ? 'name' : 'avatar', value)
      this.setData({ user, userNameDisplay: renderEmoji(user.name || ''), saving: false })
      this.closeEditor()
      store.showAvatar(this)
      wx.showToast({ title: editor === 'name' ? '昵称已更新' : '头像已更新', icon: 'success' })
    } catch (error) {
      this.setData({ saving: false, error: error.publicMessage || '未确认保存结果，请检查网络后重试' })
    }
  },
  toggleDarkMode(event) {
    const darkMode = !!event.detail.value
    const theme = darkMode ? 'dark' : 'light'
    if (!store.saveSettings({ theme })) {
      this.setData({ darkMode: !darkMode })
      wx.showToast({ title: '设置未能保存', icon: 'none' })
      return
    }
    const applied = themeManager.applyPageTheme(this)
    this.setData({ darkMode: applied.dark, themeClass: applied.themeClass })
    wx.showToast({ title: darkMode ? '已切换深色模式' : '已切换浅色模式', icon: 'none' })
  },
  async syncSkinsFromCloud() {
    const eventId = store.getActiveEventId?.() || store.getMemberEvents?.()?.[0]?.id || ''
    const userId = store.getState()?.user?.id || ''
    if (!eventId || !userId || typeof wx === 'undefined' || !wx.cloud?.callFunction) return
    try {
      const res = await ai.getHeartState({ eventId })
      if (!res.ok || !res.data) return
      if (res.data.wallet) themeManager.syncSkinWallet(userId, res.data.wallet)
      const applied = themeManager.applyPageTheme(this)
      const skins = themeManager.buildSkinCatalog({
        userId,
        activeSkin: applied.skin,
        eventHearts: res.data.jar?.totalHearts || 0,
        ownContribution: res.data.jar?.ownContribution || 0,
        serverSkins: res.data.skins
      })
      this.setData({ skin: applied.skin, skinMeta: applied.meta, themeClass: applied.themeClass, skins })
    } catch (_) {}
  },
  async selectSkin(event) {
    const nextSkin = event.currentTarget.dataset.skin
    const userId = this.data.user?.id || store.getState()?.user?.id || ''
    const item = (this.data.skins || []).find(s => s.id === nextSkin)
    const hasWallet = Boolean(themeManager.getSkinWallet(userId))
    if (item && nextSkin !== 'default' && hasWallet && !item.owned && !item.trialActive) {
      if (item.canClaim) {
        const eventId = store.getActiveEventId?.() || store.getMemberEvents?.()?.[0]?.id || ''
        if (eventId) {
          const claimed = await ai.claimSkin({ eventId, skin: nextSkin })
          if (claimed.ok && claimed.data?.state?.wallet) {
            themeManager.syncSkinWallet(userId, claimed.data.state.wallet)
            themeManager.setSkin(nextSkin)
            const applied = themeManager.applyPageTheme(this)
            const skins = themeManager.buildSkinCatalog({
              userId,
              activeSkin: applied.skin,
              eventHearts: claimed.data.state.jar?.totalHearts || 0,
              ownContribution: claimed.data.state.jar?.ownContribution || 0,
              serverSkins: claimed.data.state.skins
            })
            this.setData({ skin: applied.skin, skinMeta: applied.meta, themeClass: applied.themeClass, skins })
            wx.showToast({ title: `已永久解锁「${applied.meta.name}」`, icon: 'none' })
            return
          }
        }
      }
      if (!item.trialUsed) {
        wx.showModal({
          title: `解锁「${item.name}」`,
          content: `漂流瓶满 ${item.cost} 颗心即可永久免费领取。现在可以先体验 24 小时免费试穿！`,
          confirmText: '试穿 24h',
          cancelText: '去漂流瓶',
          success: async result => {
            if (!result.confirm) {
              if (result.cancel) wx.switchTab({ url: '/pages/home/index' })
              return
            }
            const eventId = store.getActiveEventId?.() || store.getMemberEvents?.()?.[0]?.id || ''
            const trial = await ai.startSkinTrial({ eventId, skin: nextSkin })
            if (!trial.ok) {
              wx.showToast({ title: trial.error || '试穿开启失败，请稍后重试', icon: 'none' })
              return
            }
            const wallet = trial.data?.state?.wallet || trial.data?.wallet
            if (wallet) themeManager.syncSkinWallet(userId, wallet)
            themeManager.setSkin(nextSkin)
            const applied = themeManager.applyPageTheme(this)
            const skins = themeManager.buildSkinCatalog({
              userId,
              activeSkin: applied.skin,
              eventHearts: trial.data?.state?.jar?.totalHearts || 0,
              ownContribution: trial.data?.state?.jar?.ownContribution || 0,
              serverSkins: trial.data?.state?.skins || null
            })
            this.setData({ skin: applied.skin, skinMeta: applied.meta, themeClass: applied.themeClass, skins })
            wx.showToast({ title: `已开启「${applied.meta.name}」24h 试穿`, icon: 'none' })
          }
        })
        return
      }
      wx.showToast({ title: `回首页漂流瓶满 ${item.cost} 颗心即可永久解锁`, icon: 'none' })
      return
    }
    const res = themeManager.setSkin(nextSkin)
    if (!res.ok) {
      wx.showToast({ title: '皮肤未能保存', icon: 'none' })
      return
    }
    const applied = themeManager.applyPageTheme(this)
    const skins = themeManager.buildSkinCatalog({ userId, activeSkin: applied.skin })
    this.setData({ skin: applied.skin, skinMeta: applied.meta, themeClass: applied.themeClass, skins })
    wx.showToast({ title: `已切换「${applied.meta.name}」`, icon: 'none' })
  },
  toggleNotifications(event) {
    const notificationEnabled = !!event.detail.value
    if (!store.saveSettings({ notificationEnabled })) {
      wx.showToast({ title: '提醒偏好未能保存', icon: 'none' })
      this.setData({ notificationEnabled: !notificationEnabled })
      return
    }
    this.setData({ notificationEnabled })
    wx.showToast({ title: notificationEnabled ? '已保存提醒偏好，消息模板配置后生效' : '已关闭提醒偏好', icon: 'none' })
  },
  logout() {
    wx.showModal({ title: '退出当前设备？', content: '将清除此设备上的 gooddays 账号缓存。再次使用时可重新连接当前微信账号。', confirmText: '退出', cancelText: '取消', success: result => {
      if (!result.confirm) return
      const app = getApp()
      store.clearLocalAccountData(this.data.user.id)
      store.clearCloudSession()
      app.globalData.signedOut = true
      app.accountRequest = null
      wx.switchTab({ url: '/pages/home/index' })
    } })
  },
  async requestDeleteAccount() {
    try {
      const status = await store.accountDeletionStatus()
      if (status.createdEvents.length) {
        const titles = status.createdEvents.slice(0, 5).map(event => '· ' + event.title).join('\n')
        wx.showModal({ title: '暂不能注销账号', content: '当前版本不支持转交相聚，请先删除你创建的相聚，再重新申请注销。\n\n' + titles, showCancel: false, confirmText: '知道了' })
        return
      }
      wx.showModal({ title: '永久删除账号？', content: '此操作不可撤销。你在他人相聚中发布的动态和评论会匿名保留。个人记忆及照片、个人资料、点赞和搭子关系会删除。', confirmText: '删除账号', confirmColor: '#ED4956', cancelText: '取消', success: result => {
        if (result.confirm) this.performDeleteAccount()
      } })
    } catch (error) { wx.showToast({ title: error.message || '暂时无法核对账号数据', icon: 'none' }) }
  },
  async performDeleteAccount() {
    wx.showLoading({ title: '正在删除账号', mask: true })
    try {
      await store.deleteAccount()
      const app = getApp()
      store.clearLocalAccountData(this.data.user.id)
      store.clearCloudSession()
      app.globalData.signedOut = true
      app.globalData.accountDeleted = true
      app.accountRequest = null
      wx.hideLoading()
      wx.switchTab({ url: '/pages/home/index' })
    } catch (error) {
      wx.hideLoading()
      wx.showToast({ title: error.message || '账号删除失败，请重试', icon: 'none' })
    }
  },
  openBookmarks() { navigation.openPage('/pages/bookmarks/index') },
  openCompanions() { navigation.openPage('/pages/companions/index') },
  showAbout() {
    wx.showModal({ title: '关于 gooddays', content: '微信账号通过云开发登录。相聚、动态和照片保存在云端，加入相聚的成员可以查看。收藏与主题保存在本机。', confirmText: '隐私指引', cancelText: '知道了', success: result => {
      if (result.confirm) wx.openPrivacyContract({ fail: () => wx.showToast({ title: '暂时无法打开隐私指引', icon: 'none' }) })
    } })
  },
  goBack() { if (this.data.editor) this.closeEditor(); else navigation.back() }
})
