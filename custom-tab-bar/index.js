Component({
  data: { selected: 0, themeClass: '', list: ['/pages/home/index', '/pages/event/index', '/pages/during/index', '/pages/memories/index'] },
  lifetimes: { attached() { this.setTheme(getApp().globalData.theme === 'dark' ? 'dark-theme' : '') } },
  methods: {
    switchTab(event) {
      const index = Number(event.currentTarget.dataset.index)
      const url = this.data.list[index]
      if (!url) return
      wx.switchTab({ url })
    },
    createEvent() { wx.navigateTo({ url: '/pages/event-form/index' }) },
    setSelected(index) { this.setData({ selected: index }) },
    setTheme(themeClass) { this.setData({ themeClass: themeClass || '' }) }
  }
})
