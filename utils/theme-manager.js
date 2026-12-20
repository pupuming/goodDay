const store = require('./store')

const SKIN_WALLET_PREFIX = 'gooddays-skin-wallet:'

const SKINS = [
  {
    id: 'default',
    name: '极简经典',
    shortName: '经典',
    tag: '原版纸感',
    desc: '黑白灰留白与品牌玫瑰粉',
    badge: '✦',
    cost: 0,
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
    cost: 24,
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
    cost: 36,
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
    cost: 12,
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

function currentUserId(explicitUserId = '') {
  if (explicitUserId) return String(explicitUserId)
  try {
    return store.getState?.()?.user?.id || ''
  } catch (_) {
    return ''
  }
}

function getSkinWallet(userId = '') {
  const uid = currentUserId(userId)
  if (!uid || typeof wx === 'undefined' || typeof wx.getStorageSync !== 'function') return null
  try {
    const raw = wx.getStorageSync(`${SKIN_WALLET_PREFIX}${uid}`)
    if (!raw || typeof raw !== 'object') return null
    const unlocked = Array.isArray(raw.unlockedSkins) ? raw.unlockedSkins.filter(id => VALID_SKIN_IDS.has(id)) : []
    return {
      unlockedSkins: [...new Set(['default', ...unlocked])],
      skinTrials: raw.skinTrials && typeof raw.skinTrials === 'object' ? raw.skinTrials : {}
    }
  } catch (_) {
    return null
  }
}

function syncSkinWallet(userId = '', wallet = null) {
  const uid = currentUserId(userId)
  if (!uid || !wallet || typeof wx === 'undefined' || typeof wx.setStorageSync !== 'function') return false
  try {
    const unlocked = Array.isArray(wallet.unlockedSkins) ? wallet.unlockedSkins.filter(id => VALID_SKIN_IDS.has(id)) : []
    const payload = {
      unlockedSkins: [...new Set(['default', ...unlocked])],
      skinTrials: wallet.skinTrials && typeof wallet.skinTrials === 'object' ? wallet.skinTrials : {}
    }
    wx.setStorageSync(`${SKIN_WALLET_PREFIX}${uid}`, payload)
    return true
  } catch (_) {
    return false
  }
}

function formatTrialRemaining(ms) {
  const safe = Math.max(0, Number(ms) || 0)
  const hours = Math.ceil(safe / 3600000)
  if (hours >= 1) return `剩 ${hours}h`
  const mins = Math.max(1, Math.ceil(safe / 60000))
  return `剩 ${mins}m`
}

function getSkinAccess(skin, userId = '', now = Date.now()) {
  const id = normalizeSkin(skin)
  if (id === 'default') {
    return { status: 'owned', owned: true, trialActive: false, trialUsed: false, expiredTrial: false, remainingMs: 0, trialLabel: '' }
  }
  const wallet = getSkinWallet(userId)
  if (!wallet) {
    return { status: 'locked', owned: false, trialActive: false, trialUsed: false, expiredTrial: false, remainingMs: 0, trialLabel: '' }
  }
  if (wallet.unlockedSkins.includes(id)) {
    return { status: 'owned', owned: true, trialActive: false, trialUsed: Boolean(wallet.skinTrials?.[id]), expiredTrial: false, remainingMs: 0, trialLabel: '' }
  }
  const trial = wallet.skinTrials?.[id]
  if (trial && Number(trial.expiresAt) > now) {
    const remainingMs = Math.max(0, Number(trial.expiresAt) - now)
    return {
      status: 'trial',
      owned: false,
      trialActive: true,
      trialUsed: true,
      expiredTrial: false,
      expiresAt: Number(trial.expiresAt),
      remainingMs,
      trialLabel: `试穿中 · ${formatTrialRemaining(remainingMs)}`
    }
  }
  return {
    status: 'locked',
    owned: false,
    trialActive: false,
    trialUsed: Boolean(trial),
    expiredTrial: Boolean(trial && Number(trial.expiresAt) <= now),
    remainingMs: 0,
    trialLabel: ''
  }
}

function buildSkinCatalog({ userId = '', activeSkin = '', eventHearts = 0, ownContribution = 0, serverSkins = null, now = Date.now() } = {}) {
  const active = normalizeSkin(activeSkin || getSkin())
  const serverMap = Array.isArray(serverSkins)
    ? new Map(serverSkins.map(item => [item.id, item]))
    : null
  const totalHearts = Math.max(0, Number(eventHearts) || 0)

  return SKINS.slice().sort((a, b) => (a.cost || 0) - (b.cost || 0)).map(meta => {
    const srv = serverMap?.get(meta.id)
    const access = srv
      ? {
          status: srv.status,
          owned: Boolean(srv.owned),
          canClaim: Boolean(srv.canClaim),
          trialActive: Boolean(srv.trialActive),
          trialUsed: Boolean(srv.trialUsed),
          trialRemainingMs: Number(srv.trialRemainingMs) || 0,
          trialLabel: srv.trialActive ? `试穿中 · ${formatTrialRemaining(srv.trialRemainingMs)}` : '',
          progress: Number(srv.progress) || Math.min(totalHearts, meta.cost),
          remainingHearts: Number(srv.remainingHearts) ?? Math.max(0, meta.cost - totalHearts),
          needsOwnHeart: Boolean(srv.needsOwnHeart)
        }
      : (() => {
          const local = getSkinAccess(meta.id, userId, now)
          const canClaim = Boolean(!local.owned && meta.cost > 0 && totalHearts >= meta.cost && ownContribution >= 1)
          return {
            status: local.owned ? 'owned' : canClaim ? 'claimable' : local.trialActive ? 'trial' : 'locked',
            owned: local.owned,
            canClaim,
            trialActive: local.trialActive,
            trialUsed: local.trialUsed,
            trialRemainingMs: local.remainingMs || 0,
            trialLabel: local.trialLabel || '',
            progress: Math.min(totalHearts, meta.cost),
            remainingHearts: Math.max(0, meta.cost - totalHearts),
            needsOwnHeart: Boolean(!local.owned && meta.cost > 0 && totalHearts >= meta.cost && ownContribution < 1)
          }
        })()

    const isActive = active === meta.id
    const progressPercent = meta.cost > 0 ? Math.min(100, Math.round((access.progress / meta.cost) * 100)) : 100
    let statusBadge = ''
    if (isActive && access.owned) statusBadge = '使用中'
    else if (isActive && access.trialActive) statusBadge = access.trialLabel
    else if (access.owned) statusBadge = '已拥有'
    else if (access.canClaim) statusBadge = '可永久领取'
    else if (access.trialActive) statusBadge = access.trialLabel
    else statusBadge = `满 ${meta.cost} 颗心解锁`

    return {
      ...meta,
      ...access,
      active: isActive,
      progressPercent,
      statusBadge
    }
  })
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

function applyPageTheme(page, now = Date.now()) {
  const settings = store.getSettings ? store.getSettings() : {}
  const dark = settings?.theme === 'dark'
  let skin = normalizeSkin(settings?.skin)
  let expiredTrialSkin = null

  const uid = currentUserId()
  if (skin !== 'default' && uid) {
    const wallet = getSkinWallet(uid)
    if (wallet) {
      const access = getSkinAccess(skin, uid, now)
      if (!access.owned && !access.trialActive) {
        if (access.expiredTrial) expiredTrialSkin = getSkinMeta(skin)
        skin = 'default'
        setSkin('default')
      }
    }
  }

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
  return { themeClass, skin, dark, meta, expiredTrialSkin }
}

module.exports = {
  SKINS,
  normalizeSkin,
  getSkinMeta,
  getSkin,
  isDarkMode,
  buildThemeClass,
  getThemeClass,
  getSkinWallet,
  syncSkinWallet,
  formatTrialRemaining,
  getSkinAccess,
  buildSkinCatalog,
  setSkin,
  applyPageTheme
}
