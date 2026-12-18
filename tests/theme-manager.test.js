const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const themeManager = require('../utils/theme-manager')

test('theme-manager supports 4 skins combined cleanly with light/dark themes', () => {
  assert.equal(themeManager.SKINS.length, 4)
  assert.deepEqual(themeManager.SKINS.map(s => s.id), ['default', 'christmas', 'disney', 'birthday'])
  assert.equal(themeManager.normalizeSkin('CHRISTMAS'), 'christmas')
  assert.equal(themeManager.normalizeSkin('unknown'), 'default')
  assert.equal(themeManager.buildThemeClass('light', 'default'), '')
  assert.equal(themeManager.buildThemeClass('dark', 'default'), 'dark-theme')
  assert.equal(themeManager.buildThemeClass('light', 'christmas'), 'skin-christmas')
  assert.equal(themeManager.buildThemeClass('dark', 'disney'), 'dark-theme skin-disney')
  assert.equal(themeManager.buildThemeClass('dark', 'birthday'), 'dark-theme skin-birthday')
})

test('all seasonal skins in utils/theme.wxss strictly obey 色彩规范.md (no green tones)', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../utils/theme.wxss'), 'utf8')
  for (const skin of ['skin-christmas', 'skin-disney', 'skin-birthday']) {
    assert.ok(css.includes(`.${skin}`), `missing .${skin} in theme.wxss`)
    assert.ok(css.includes(`.dark-theme.${skin}`), `missing .dark-theme.${skin} in theme.wxss`)
  }
  // Parse all hex values and confirm none is a green-dominant hue (G significantly exceeding R and B)
  const hexes = css.match(/#[0-9a-fA-F]{6}\b/g) || []
  for (const hex of hexes) {
    const r = parseInt(hex.slice(1, 3), 16)
    const g = parseInt(hex.slice(3, 5), 16)
    const b = parseInt(hex.slice(5, 7), 16)
    const isGreenish = g > r + 18 && g > b + 18
    assert.equal(isGreenish, false, `Detected green color ${hex} in utils/theme.wxss`)
  }
})
