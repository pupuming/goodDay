const store = require('../../utils/store')
const system = require('../../utils/system')
const navigation = require('../../utils/navigation')

const { nickname } = require('../../utils/nickname')
const cropper = require('../../utils/avatar-crop')

Page({
  data: { themeClass: '', darkMode: false, topInset: 32, user: {}, avatarSrc: '', editor: '', saving: false, keyboard: 0,
    canChoose: false, draft: '', nameLength: 0, nameError: '', cropReady: false, accountStatus: '正在连接', accountNumber: '' },
  onLoad() { this.setData({ topInset: system.contentTopInset(), canChoose: wx.canIUse('button.open-type.chooseAvatar') }) },
  onShow() {
    if (!this.data.editor) this.refreshAccount()
    const settings = store.getSettings()
    const darkMode = settings.theme === 'dark'
    this.setData({ themeClass: darkMode ? 'dark-theme' : '', darkMode, user: store.getState()?.user || {} })
    this.getTabBar()?.setTheme(darkMode ? 'dark-theme' : '')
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
      this.setData({ user, accountStatus: '已登录', accountNumber: id.slice(0, 12) })
      store.showAvatar(this)
    } catch (error) {
      this.setData({ user: {}, avatarSrc: '', accountStatus: '连接失败，点此重试', accountNumber: '' })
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
        if (!/cancel/i.test(err.errMsg || '')) this.setData({ error: '无法读取照片，请检查相册权限' })
      }
    }
    if (wx.chooseMedia) wx.chooseMedia({ ...options, mediaType: ['image'] })
    else wx.chooseImage(options)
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
  async saveEditor() {
    const { editor, saving, nameError, draft } = this.data
    if (saving || !editor || (editor === 'name' && nameError) || (editor === 'crop' && !this.crop)) return
    this.setData({ saving: true, error: '' })
    try {
      const value = editor === 'name' ? draft.trim() : editor === 'crop' ? await cropper.exportImage(this.crop) : ''
      const user = await store.saveProfile(editor === 'name' ? 'name' : 'avatar', value)
      this.setData({ user, saving: false })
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
      wx.showToast({ title: '设置未能保存', icon: 'none' })
      return
    }
    getApp().globalData.theme = theme
    this.setData({ darkMode, themeClass: darkMode ? 'dark-theme' : '' })
    this.getTabBar()?.setTheme(darkMode ? 'dark-theme' : '')
    wx.showToast({ title: darkMode ? '已切换深色模式' : '已切换浅色模式', icon: 'none' })
  },
  openCompanions() { navigation.openPage('/pages/companions/index') },
  showAbout() { wx.showModal({ title: '关于拾光', content: '微信账号通过云开发登录。相聚、动态和照片保存在云端，加入相聚的成员可以查看。收藏与主题保存在本机。', showCancel: false, confirmText: '知道了' }) },
  goBack() { if (this.data.editor) this.closeEditor(); else navigation.back() }
})
