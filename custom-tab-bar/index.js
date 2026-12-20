const store = require('../utils/store')
const themeManager = require('../utils/theme-manager')

Component({
  data: { selected: 0, themeClass: '', skin: 'default', addMenuOpen: false, covered: false, list: ['/pages/home/index', '/pages/dynamic/index', '/pages/memories/index'] },
  lifetimes: { attached() { this.setTheme(themeManager.getThemeClass(), themeManager.getSkin()) } },
  methods: {
    switchTab(event) {
      const index = Number(event.currentTarget.dataset.index)
      const url = this.data.list[index]
      if (!url || this.data.covered) return
      this.closeAddMenu()
      wx.switchTab({ url })
    },
    openAddMenu() { if (!this.data.covered) this.setData({ addMenuOpen: true }) },
    closeAddMenu() { this.setData({ addMenuOpen: false }) },
    chooseAddAction(event) {
      const type = event.currentTarget.dataset.type
      this.closeAddMenu()
      if (type !== 'event' && type !== 'moment') return

      const page = getCurrentPages().slice(-1)[0]
      const home = this.data.list[0]
      const dynamic = this.data.list[1]
      const route = page ? '/' + page.route : ''
      const url = type === 'event' ? home : dynamic
      const eventId = route === home ? page.data.event?.id : route === dynamic ? page.data.selectedGroupId : ''
      const action = { type, eventId: eventId || '', returnTab: route !== url && this.data.list.includes(route) ? route : '' }

      if (type === 'moment') {
        const userId = store.getState()?.user?.id
        if (!store.getMemberEvents(userId).length) {
          wx.showToast({ title: '请先添加一个事件', icon: 'none' })
          return
        }
      }

      if (route === url) {
        page.handleAddAction(action)
        return
      }

      const app = getApp()
      app.globalData.pendingAddAction = action
      wx.switchTab({
        url,
        fail: () => {
          if (app.globalData.pendingAddAction === action) app.globalData.pendingAddAction = null
          wx.showToast({ title: '暂时无法打开，请重试', icon: 'none' })
        }
      })
    },
    setCovered(covered) { this.setData({ covered, addMenuOpen: false }) },
    setSelected(index) { this.setData({ selected: index, addMenuOpen: false }) },
    setTheme(themeClass, skin) {
      this.setData({
        themeClass: themeClass || '',
        ...(skin ? { skin } : {})
      })
    },
    playEasterEgg(egg) {
      const stage = this.selectComponent?.('#tab-egg-stage')
      if (!stage) return false
      const assistant = this.selectComponent?.('#ai-assistant')
      const wasOpen = assistant?.suspendForEffect?.()
      const payload = { ...egg }
      if (payload.eggType === 'hug' && (!payload.members || !payload.members.length)) {
        const page = getCurrentPages().slice(-1)[0]
        const avatars = page?.data?.memberAvatars || []
        const map = page?.data?.profileAvatars || {}
        payload.members = avatars.map(m => ({
          id: m.id,
          name: m.name,
          initial: m.initial,
          avatarUrl: map['u' + m.id] || ''
        }))
      }
      if (wasOpen) {
        clearTimeout(this.eggLaunchTimer)
        this.eggLaunchTimer = setTimeout(() => stage.play(payload), 180)
      } else {
        stage.play(payload)
      }
      return true
    },
    onEggStageDone() {
      const assistant = this.selectComponent?.('#ai-assistant')
      if (!assistant) return
      clearTimeout(this.eggResumeTimer)
      this.eggResumeTimer = setTimeout(() => assistant.resumeAfterEffect?.(), 150)
    },
    openAssistant() {
      if (this.data.covered) return
      this.closeAddMenu()
      const assistant = this.selectComponent?.('#ai-assistant')
      assistant?.openDrawer()
    },
    onAssistantSkinChange(event) {
      const skin = event.detail?.skin
      if (!skin) return
      const userId = store.getState?.()?.user?.id || ''
      if (skin !== 'default') {
        const access = themeManager.getSkinAccess(skin, userId)
        if (!access.owned && !access.trialActive) {
          const meta = themeManager.getSkinMeta(skin)
          wx.showToast({ title: `「${meta.name}」需漂流瓶满 ${meta.cost} 颗心解锁（可点漂流瓶免费试穿 24h）`, icon: 'none', duration: 2800 })
          return
        }
      }
      const res = themeManager.setSkin(skin)
      const page = getCurrentPages().slice(-1)[0]
      if (page) {
        if (typeof page.applyTheme === 'function') page.applyTheme()
        else themeManager.applyPageTheme(page)
      }
      this.setTheme(res.themeClass, res.skin)
      wx.showToast({ title: `已切换「${themeManager.getSkinMeta(res.skin).name}」`, icon: 'none' })
    },
    onAssistantPlayEgg(event) {
      this.playEasterEgg(event.detail || {})
    },
    onAssistantDataRefresh() {
      const page = getCurrentPages().slice(-1)[0]
      if (page?.load) page.load()
    },
    onAssistantQuestUpdate(event) {
      const page = getCurrentPages().slice(-1)[0]
      if (page && typeof page.onGroupQuestUpdated === 'function') {
        page.onGroupQuestUpdated(event.detail)
      }
    }
  }
})
