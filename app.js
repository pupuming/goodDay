const store = require('./utils/store')

App({
  onLaunch() {
    store.ensureSeedData()
    this.globalData.theme = store.getSettings().theme
  },
  globalData: {
    currentUserId: 'local-user',
    theme: 'light'
  }
})
