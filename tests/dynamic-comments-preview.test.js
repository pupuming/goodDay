const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const previewPath = path.join(__dirname, '..', 'output', 'dynamic-comments-preview-v4.html')
const html = fs.readFileSync(previewPath, 'utf8')

function extract(pattern, message) {
  const match = html.match(pattern)
  assert.ok(match, message)
  return match[1]
}

function assertSource(pattern, message) {
  assert.ok(pattern.test(interactionScript()), message)
}

function embeddedJpegs() {
  return [...html.matchAll(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/g)]
    .map(([, image]) => Buffer.from(image, 'base64'))
}

function interactionScript() {
  return extract(/<script>([\s\S]*?)<\/script>/, '页面交互脚本存在')
}

test('动态照片后先显示正文，再显示时间，最后显示互动栏', () => {
  const photo = html.indexOf('<img class="post-photo"')
  const caption = html.indexOf('<div class="caption">', photo)
  const timestamp = html.indexOf('class="post-time"', caption)
  const actions = html.indexOf('<div class="actions"', caption)
  assert.ok(photo >= 0)
  assert.ok(caption > photo)
  assert.ok(timestamp > caption)
  assert.ok(actions > timestamp)
})

test('收藏默认同时显示图标和文字，并使用无障碍状态属性', () => {
  const button = extract(/(<button[^>]*id="save-post"[^>]*>[\s\S]*?<\/button>)/, '收藏按钮存在')
  assert.match(button, /aria-label="收藏动态"/)
  assert.match(button, /aria-pressed="false"/)
  assert.match(button, /<svg class="bookmark-icon"/)
  assert.match(button, /<span class="bookmark-label">收藏<\/span>/)
  assert.match(html, /#save-post\[aria-pressed="true"\] \.bookmark-icon path\s*\{\s*fill:\s*currentColor/)
})

test('收藏和取消收藏只切换图标填充、文字与状态', () => {
  assertSource(/const bookmark = document\.querySelector\('#save-post'\)/, '收藏按钮有交互处理')
  assertSource(/const pressed = bookmark\.getAttribute\('aria-pressed'\) !== 'true'/, '收藏状态反转')
  assertSource(/bookmark\.setAttribute\('aria-pressed', pressed\)/, '收藏状态可辅助读取')
  assertSource(/pressed \? '取消收藏' : '收藏动态'/, '收藏按钮有对应无障碍名称')
  assertSource(/bookmark\.querySelector\('\.bookmark-label'\)\.textContent = pressed \? '已收藏' : '收藏'/, '收藏文字同步变化')
  assert.match(html, /#save-post\[aria-pressed="true"\] \.bookmark-icon path\s*\{\s*fill:\s*currentColor/)
  assert.ok(!/bookmark\.innerHTML\s*=/.test(interactionScript()), '收藏时保留 SVG 和文字结构')
})

test('评论和所属相聚保持独立的可访问控件与动态路由', () => {
  assert.match(html, /<button class="action" type="button" id="open-comments" aria-controls="comments">/)
  assert.match(html, /<a class="action" id="open-event" href="#event\/device-test">/)
  assert.match(html, /<span>所属相聚<\/span>/)
  assert.match(html, /<main class="layout" id="feed-page">/)
  assert.match(html, /<main class="event-page" id="event-page"[^>]*hidden>/)
})

test('动态页面的评论数字独立布局，零条评论也完整显示', () => {
  const template = fs.readFileSync(require.resolve('../pages/dynamic/index.wxml'), 'utf8')
  const styles = fs.readFileSync(require.resolve('../pages/dynamic/index.wxss'), 'utf8')
  assert.match(template, /class="post-action comment-action"[^>]*><text class="comment-action-label">评论<\/text><text class="comment-action-count">\{\{item\.commentCount\}\}<\/text>/)
  assert.match(template, /aria-label="回应动态，\{\{item\.commentCount\}\} 条评论"/)
  assert.match(styles, /\.comment-action\s*\{[^}]*flex:\s*none;[^}]*white-space:\s*nowrap;/)
  assert.match(styles, /\.comment-action-label,\s*\.comment-action-count\s*\{[^}]*flex:\s*none;[^}]*white-space:\s*nowrap;/)
})

test('所属相聚路由到与截图相符的详情页组件和内容', () => {
  const page = extract(/(<main class="event-page"[\s\S]*?<\/main>)/, '相聚详情页面存在')
  assert.match(page, /‹ 返回/)
  assert.match(page, /真机测试相聚/)
  assert.match(page, /成员/)
  assert.match(page, /编辑/)
  assert.match(page, /class="event-hero"/)
  assert.match(page, /class="event-phases"/)
  assert.match(page, /事前准备/)
  assert.match(page, /见面中/)
  assert.match(page, /事后回味/)
  assert.match(page, /准备事项/)
  assert.match(page, /共同期待/)
  assert.match(page, /写动态/)
  assert.match(page, /删除事件/)
  assert.match(page, /class="event-record-photo"/)
})

test('详情页加载后有浏览器返回历史时能返回上一页', () => {
  const source = interactionScript()
  assertSource(/const showingEvent = location\.hash === eventLink\.hash/, '页面由当前路由决定')
  assertSource(/window\.addEventListener\('hashchange', showPage\)/, '浏览器路由变化时切换页面')
  assertSource(/event\.preventDefault\(\);\s*history\.back\(\)/, '从动态进入的详情使用浏览器历史返回')
  assertSource(/window\.addEventListener\('popstate', showPage\)/, '浏览器前进后退后同步页面内容')
})

test('直接打开详情深链后返回动态也能恢复原页面', () => {
  assert.match(html, /<a class="event-back" href="#" id="back-to-feed">/)
  assertSource(/const showingEvent = location\.hash === eventLink\.hash/, '首次加载时检查详情深链')
  assertSource(/showPage\(\);/, '首次加载直接渲染当前路由')
  assertSource(/if \(openedFromFeed\) \{\s*event\.preventDefault\(\);\s*history\.back\(\)/, '已有动态历史时返回上一页')
  assertSource(/window\.addEventListener\('hashchange', showPage\)/, '深链返回时 hash 变化会显示动态')
})

test('相聚三个阶段正确更新选中态、时间线标题和阶段内容', () => {
  assertSource(/button\.setAttribute\('aria-pressed', button === phaseButton\)/, '当前阶段可识别')
  assertSource(/querySelector\('#timeline-title'\)\.textContent = phaseButton\.dataset\.phase/, '阶段名称同步更新')
  assertSource(/querySelector\(selector\)\.hidden = !isBefore/, '准备事项和动态按阶段切换')
  assertSource(/\.phase-empty'\)\.hidden = isBefore/, '空阶段显示空状态')
  assert.match(html, /data-phase="共同期待"/)
  assert.match(html, /data-phase="现场足迹"/)
  assert.match(html, /data-phase="相聚回味"/)
})

test('窄屏下评论以底部面板显示，动态与详情使用流式宽度', () => {
  assert.match(html, /@media \(max-width: 680px\)/)
  assert.match(html, /\.show-comments \.comments \{[^}]*position:\s*fixed/)
  assert.match(html, /\.event-page \{\s*width:\s*min\(510px, 100%\)/)
  assert.match(html, /min-height:\s*100dvh/)
})

test('桌面断点使用动态与评论并排布局', () => {
  assert.match(html, /\.layout\s*\{[^}]*display:\s*grid/)
  assert.match(html, /grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 1fr\)/)
  assert.match(html, /\.comments\s*\{\s*display:\s*flex/)
  assert.match(html, /@media \(max-width: 680px\)\s*\{\s*\.layout\s*\{[^}]*display:\s*block/)
})

test('动态与详情页内嵌的 JPEG 文件头和结束标记完整', () => {
  const images = embeddedJpegs()
  assert.equal(images.length, 5)
  for (const image of images) {
    assert.equal(image[0], 0xff)
    assert.equal(image[1], 0xd8)
    assert.equal(image[image.length - 2], 0xff)
    assert.equal(image[image.length - 1], 0xd9)
  }
})

test('预览使用色彩规范里的文字、边框、品牌色和中性底色', () => {
  for (const color of ['#FAFAFA', '#FFFFFF', '#F5F5F5', '#171717', '#737373', '#E8E8E8', '#D83B68']) {
    assert.match(html, new RegExp(color, 'i'))
  }
})

test('交互脚本语法有效', () => {
  assert.doesNotThrow(() => new vm.Script(interactionScript(), { filename: 'dynamic-comments-preview-v4.html' }))
})

test('页面保留评论、点赞、回复、编辑、删除和动态收藏交互入口', () => {
  const source = interactionScript()
  for (const behavior of [
    "openComments.addEventListener('click'",
    "document.querySelector('.composer').addEventListener('submit'",
    "row.querySelector('[data-action=\"reply\"]').addEventListener('click'",
    "edit.addEventListener('click'",
    "remove.addEventListener('click'",
    "like.addEventListener('click'",
    "postLike.addEventListener('click'",
    "bookmark.addEventListener('click'"
  ]) assert.ok(source.includes(behavior), `缺少交互 ${behavior}`)
})
