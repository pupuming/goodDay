const store = require('./store')

const SKINS = [
  {
    id: 'default',
    name: '极简经典',
    shortName: '经典',
    tag: '原版纸感',
    desc: '黑白灰留白与品牌玫瑰粉',
    badge: '✦',
    previewBg: '#FAFAFA',
    previewAccent: '#D83B68',
    previewAccent2: '#5B6CFF',
    navLightBg: '#FAFAFA',
    navDarkBg: '#111111'
  },
  {
    id: 'christmas',
    name: '圣诞夜 Noel',
    shortName: '圣诞',
    tag: '飘雪彩灯',
    desc: '丝绒酒红、香槟金与三层飘雪',
    badge: '❄',
    previewBg: '#FDFBF8',
    previewAccent: '#B8253E',
    previewAccent2: '#C89B54',
    navLightBg: '#FDFBF8',
    navDarkBg: '#141013'
  },
  {
    id: 'disney',
    name: '迪士尼星光',
    shortName: '迪士尼',
    tag: '星尘泡泡',
    desc: '城堡微光、流星划痕与虹彩泡泡',
    badge: '✧',
    previewBg: '#F8F7FD',
    previewAccent: '#6C5CE7',
    previewAccent2: '#E84393',
    navLightBg: '#F8F7FD',
    navDarkBg: '#101222'
  },
  {
    id: 'birthday',
    name: '生日快乐',
    shortName: '生日',
    tag: '礼花气球',
    desc: '3D 箔片礼花、气球与小皇冠',
    badge: '♛',
    previewBg: '#FFFBF7',
    previewAccent: '#E03E6B',
    previewAccent2: '#F78C4A',
    navLightBg: '#FFFBF7',
    navDarkBg: '#161116'
  }
]

const VALID_SKIN_IDS = new Set(SKINS.map(item => item.id))

function normalizeSkin(skin) {
  const key = String(skin || '').trim().toLowerCase()
  return VALID_SKIN_IDS.has(key) ? key : 'default'
}

function getSkinMeta(skin) {
  const id = normalizeSkin(skin)
  return SKINS.find(item => item.id === id) || SKINS[0]
}

function getSkin() {
  try {
    return normalizeSkin(store.getSettings()?.skin)
  } catch (_) {
    return 'default'
  }
}

function isDarkMode() {
  try {
    return store.getSettings()?.theme === 'dark'
  } catch (_) {
    return false
  }
}

function buildThemeClass(theme, skin) {
  const parts = []
  if (theme === 'dark') parts.push('dark-theme')
  const safeSkin = normalizeSkin(skin)
  if (safeSkin !== 'default') parts.push(`skin-${safeSkin}`)
  return parts.join(' ')
}

function getThemeClass() {
  const settings = store.getSettings ? store.getSettings() : {}
  return buildThemeClass(settings?.theme, settings?.skin)
}

function setSkin(skin) {
  const safeSkin = normalizeSkin(skin)
  const saved = store.saveSettings ? store.saveSettings({ skin: safeSkin }) : true
  try {
    const app = typeof getApp === 'function' ? getApp() : null
    if (app?.globalData) app.globalData.skin = safeSkin
  } catch (_) {}
  return { ok: Boolean(saved), skin: safeSkin, themeClass: getThemeClass() }
}

function applyPageTheme(page) {
  const settings = store.getSettings ? store.getSettings() : {}
  const dark = settings?.theme === 'dark'
  const skin = normalizeSkin(settings?.skin)
  const themeClass = buildThemeClass(dark ? 'dark' : 'light', skin)
  const meta = getSkinMeta(skin)
  try {
    const app = typeof getApp === 'function' ? getApp() : null
    if (app?.globalData) {
      app.globalData.theme = dark ? 'dark' : 'light'
      app.globalData.skin = skin
    }
  } catch (_) {}
  if (page && typeof page.setData === 'function') {
    const patch = { themeClass }
    if (page.data && Object.prototype.hasOwnProperty.call(page.data, 'skin')) {
      patch.skin = skin
      patch.skinMeta = meta
    }
    page.setData(patch)
  }
  try {
    page?.getTabBar?.()?.setTheme?.(themeClass, skin)
  } catch (_) {}
  try {
    if (typeof wx !== 'undefined' && typeof wx.setNavigationBarColor === 'function') {
      wx.setNavigationBarColor({
        frontColor: dark ? '#ffffff' : '#000000',
        backgroundColor: dark ? meta.navDarkBg : meta.navLightBg,
        animation: { duration: 220, timingFunc: 'easeInOut' }
      })
    }
  } catch (_) {}
  return { themeClass, skin, dark, meta }
}

module.exports = {
  SKINS,
  normalizeSkin,
  getSkinMeta,
  getSkin,
  isDarkMode,
  buildThemeClass,
  getThemeClass,
  setSkin,
  applyPageTheme
}
