const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const html = fs.readFileSync(
  path.join(__dirname, '..', 'output', 'dynamic-comments-preview-v5.html'),
  'utf8'
)
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]

assert.ok(script, '页面交互脚本存在')

test('相聚页以浮动加号作为添加动态入口', () => {
  assert.match(html, /<button class="event-fab" id="open-moment-composer"[^>]*aria-label="添加动态"[^>]*>\+<\/button>/)
  assert.match(html, /\.event-fab\s*\{[^}]*position:\s*fixed/)
  assert.match(html, /\.event-fab\s*\{[^}]*right:/)
  assert.match(html, /\.event-fab\s*\{[^}]*bottom:/)
  assert.doesNotMatch(html, /<button[^>]*class="[^"]*event-write[^"]*"/)
})

test('删除事件位于详情页顶部返回入口旁', () => {
  const nav = html.match(/<nav class="event-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1]
  assert.ok(nav, '详情页导航存在')
  assert.match(nav, /id="back-to-feed"/)
  assert.match(nav, /id="delete-event"[^>]*>删除事件<\/button>/)
  assert.ok(nav.indexOf('id="back-to-feed"') < nav.indexOf('id="delete-event"'))
  assert.match(html, /\.event-nav\s*\{[^}]*display:\s*flex/)
})

test('发布表单支持文字、心情、照片和空内容校验', () => {
  assert.match(html, /<textarea[^>]*id="moment-input"[^>]*aria-label="动态内容"/)
  assert.match(html, /id="choose-moment-photo"/)
  assert.match(html, /id="moment-photo-input" accept="image\/\*"/)
  assert.match(html, /id="publish-moment"[^>]*disabled/)
  assert.match(script, /publishMomentButton\.disabled = !composeInput\.value\.trim\(\) && !selectedPhoto/)
  assert.match(script, /if \(!text && !selectedPhoto\) return/)
  assert.match(script, /selectedMood = moodButton\.textContent/)
})

test('发布后新增动态进入时间线并清空表单状态', () => {
  assert.match(script, /firstRecord\.before\(post\)/)
  assert.match(script, /caption\.textContent = text/)
  assert.match(script, /image\.src = selectedPhoto/)
  assert.match(script, /composeInput\.value = ''/)
  assert.match(script, /selectedPhoto = null/)
  assert.match(script, /showNotice\('动态已加入预览'\)/)
})

test('删除事件先确认，取消不改变页面，确认后返回动态并隐藏入口', () => {
  assert.match(html, /<dialog[^>]*id="event-delete-dialog"/)
  assert.match(html, /此操作仅影响当前 HTML 预览/)
  assert.match(html, /<button value="cancel"[^>]*>取消<\/button>/)
  assert.match(html, /<button class="delete-event-button" value="delete">确认删除<\/button>/)
  assert.match(script, /deleteDialog\.showModal\(\)/)
  assert.match(script, /if \(deleteDialog\.returnValue !== 'delete'\) return/)
  assert.match(script, /eventDeleted = true/)
  assert.match(script, /eventLink\.hidden = true/)
  assert.match(script, /history\.replaceState\(null, '', location\.pathname \+ location\.search\)/)
})

test('关闭发布表单可恢复焦点，阶段切换后加号仅在事前准备显示', () => {
  assert.match(script, /if \(restoreFocus\) addMomentButton\.focus\(\)/)
  assert.match(script, /addMomentButton\.hidden = !isBefore/)
  assert.match(script, /event\.key === 'Escape' && !composeOverlay\.hidden/)
})

test('第五版内嵌脚本语法有效', () => {
  assert.doesNotThrow(() => new vm.Script(script, { filename: 'dynamic-comments-preview-v5.html' }))
})
