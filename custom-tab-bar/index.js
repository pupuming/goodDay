const store = require('../utils/store')

Component({
  data: { selected: 0, themeClass: '', addMenuOpen: false, covered: false, list: ['/pages/home/index', '/pages/dynamic/index', '/pages/memories/index'] },
  lifetimes: { attached() { this.setTheme(getApp().globalData.theme === 'dark' ? 'dark-theme' : '') } },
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
    setTheme(themeClass) { this.setData({ themeClass: themeClass || '' }) }
  }
})
