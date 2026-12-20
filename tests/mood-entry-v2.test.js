const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const template = fs.readFileSync(path.join(root, 'pages/home/index.wxml'), 'utf8')
const styles = fs.readFileSync(path.join(root, 'pages/home/index.wxss'), 'utf8')
const pageSource = fs.readFileSync(path.join(root, 'pages/home/index.js'), 'utf8')

test('MUD-UI-001 页面保留六种心情并使用两列等宽网格', () => {
  assert.deepEqual([...template.matchAll(/data-mood="{{item\.label}}"/g)].length, 1)
  assert.match(pageSource, /entryMoods: ENTRY_MOODS/)
  assert.match(pageSource, /\{ label: '开心'/)
  assert.match(pageSource, /\{ label: '期待'/)
  assert.match(pageSource, /\{ label: '平静'/)
  assert.match(pageSource, /\{ label: '疲惫'/)
  assert.match(pageSource, /\{ label: '低落'/)
  assert.match(pageSource, /\{ label: '烦躁'/)
  assert.match(styles, /\.entry-moods\s*\{[^}]*display:\s*grid[^}]*grid-template-columns:\s*repeat\(2,minmax\(0,1fr\)\)/)
  assert.match(styles, /\.entry-mood\s*\{[^}]*width:\s*auto[^}]*min-width:\s*0/)
  assert.match(styles, /\.entry-mood\s*\{[^}]*box-sizing:\s*border-box/)
  assert.match(template, /class="entry-mood[^"]*"[^>]*aria-role="button" aria-pressed=/)
})

test('MUD-UI-002 跳过位于标题区右侧，页面删除入口已移除', () => {
  assert.match(template, /class="entry-heading[^"]*"[\s\S]*class="entry-skip[^\"]*"[\s\S]*跳过/)
  assert.doesNotMatch(template, /clear-entry-mood/)
  assert.doesNotMatch(template, /清除今日心情/)
  assert.match(styles, /\.entry-heading\s*\{[^}]*display:\s*flex[^}]*justify-content:\s*space-between/)
  assert.match(styles, /\.entry-skip\s*\{[^}]*flex:\s*0 0 auto/)
  assert.doesNotMatch(styles, /\.entry-prompt\s*\{[^}]*white-space:\s*nowrap/)
  assert.doesNotMatch(styles, /\.entry-subtitle\s*\{[^}]*white-space:\s*nowrap/)
})

test('MUD-UI-003 可见范围是整行可点击控件，默认开启状态有选中样式', () => {
  assert.match(template, /class="entry-visibility[^"]*\{\{entryMoodShared \? 'checked' : ''\}\} \{\{entrySaving \? 'disabled' : ''\}\}"/)
  assert.ok(template.includes('aria-pressed="{{entryMoodShared}}"'))
  assert.ok(template.includes('bindtap="toggleEntryMoodSharing"'))
  assert.match(styles, /\.entry-visibility\.checked \.entry-visibility-icon/)
  assert.match(pageSource, /entryMoodShared: true/)
  assert.match(pageSource, /entryMoodShared: user\?\.dailyMoodDate === day \? user\.dailyMoodShared !== false : true/)
})

test('MUD-UI-004 首页心情弹层包含六项布局、共享开关和跳过交互', () => {
  assert.match(pageSource, /label: '开心'[\s\S]*label: '烦躁'/)
  assert.match(template, /class="entry-moods"[\s\S]*wx:for="\{\{entryMoods\}\}"/)
  assert.match(template, /class="entry-visibility[^"]*"[^>]*aria-pressed="\{\{entryMoodShared\}\}"/)
  assert.match(template, /class="entry-skip[^"]*"[^>]*bindtap="skipEntry"[^>]*>跳过/)
  assert.match(pageSource, /selectEntryMood\(event\)/)
})

test('MUD-FLOW-001 页面交互方法支持切换共享状态并将状态传入保存接口', () => {
  assert.match(pageSource, /toggleEntryMoodSharing\(\)\s*\{[\s\S]*entryMoodShared: !this\.data\.entryMoodShared/)
  assert.match(pageSource, /store\.saveDailyMood\(entry\.day, mood, timezoneOffset, this\.data\.entryMoodShared\)/)
  assert.match(pageSource, /if \(action === 'skip'\) saved = await store\.completeDailyMoodPrompt/)
})

test('MUD-DATA-001 本地心情记录默认共享并保存显式共享状态', () => {
  const store = fs.readFileSync(path.join(root, 'utils/store.js'), 'utf8')
  assert.match(pageSource, /entryMoodShared: user\?\.dailyMoodDate === day \? user\.dailyMoodShared !== false : true/)
  assert.match(store, /dailyMoodShared = args\.shared/)
  assert.match(store, /shared: args\.shared/)
  assert.match(store, /const request = \['saveDailyMood', entry\.date, entry\.value, entry\.timezoneOffset\][\s\S]*if \(entry\.shared === false\) request\.push\(false\)/)
})

test('MUD-DATA-002 旧记录缺少共享字段时按共享开启处理', () => {
  const store = fs.readFileSync(path.join(root, 'utils/store.js'), 'utf8')
  const cloudData = fs.readFileSync(path.join(root, 'utils/cloud-data.js'), 'utf8')
  const cloudFunction = fs.readFileSync(path.join(root, 'cloudfunctions/shiguangData/index.js'), 'utf8')
  assert.match(store, /dailyMoodShared !== false/)
  assert.match(cloudData, /hasShared \? change\.shared !== false : true/)
  assert.match(cloudFunction, /profile\.dailyMoodShared !== false/)
  assert.match(cloudFunction, /legacyMoodByUser\.get\(userId\)\?\.shared !== false/)
})

test('MUD-DATA-003 共享关闭时成员快照过滤该心情', () => {
  const cloudFunction = fs.readFileSync(path.join(root, 'cloudfunctions/shiguangData/index.js'), 'utf8')
  assert.match(cloudFunction, /\.filter\(mood => mood\.mood && mood\.shared\)/)
  assert.match(cloudFunction, /dailyMoodChange: \{ date: day, mood, shared, updatedAt: now \}/)
})

test('MUD-ERR-001 保存失败保留当前选择和开关状态以便重试', () => {
  const failureHandler = pageSource.match(/if \(!saved\) \{([^}]+)\}/)?.[1] || ''
  assert.match(failureHandler, /entrySaving: false, entryError: '暂时无法保存，请重试。'/)
  assert.doesNotMatch(failureHandler, /selectedEntryMood/)
})

test('MUD-REG-001 页面样式使用项目语义色，不引入绿色状态色', () => {
  const start = styles.indexOf('.daily-entry')
  const relevant = styles.slice(start, styles.indexOf('.dark-theme', start))
  assert.doesNotMatch(relevant, /#[0-9a-fA-F]{3,8}/)
  assert.match(relevant, /var\(--color-brand\)/)
  assert.match(relevant, /var\(--color-border\)/)
})
