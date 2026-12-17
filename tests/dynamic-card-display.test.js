const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')

function read(file) { return fs.readFileSync(require.resolve(file), 'utf8') }

test('动态正文在动态、相聚及现场足迹页面不重复展示发布者昵称', () => {
  for (const page of ['dynamic', 'event', 'during']) {
    const template = read(`../pages/${page}/index.wxml`)
    assert.doesNotMatch(template, /caption-author/)
    assert.match(template, /class="caption-text"/)
  }
})

test('动态 Tab 最新有效评论显示在互动行下方并可打开评论面板', () => {
  const script = read('../pages/dynamic/index.js')
  const template = read('../pages/dynamic/index.wxml')
  const styles = read('../pages/dynamic/index.wxss')
  assert.match(script, /commentCount: \(moment\.comments \|\| \[\]\)\.filter\(comment => !comment\.deletedAt\)\.length/)
  assert.match(script, /lastComment: \(moment\.comments \|\| \[\]\)\.filter\(comment => !comment\.deletedAt\)\.slice\(-1\)\[0\] \|\| null/)
  assert.match(template, /wx:if="\{\{item\.lastComment\}\}" class="comment-preview"[^>]*bindtap="addComment"[^>]*>\{\{item\.lastComment\.authorName\}\}：\{\{item\.lastComment\.text\}\}/)
  assert.match(styles, /\.comment-preview\s*\{[^}]*font-size:\s*18rpx;[^}]*white-space:\s*nowrap;/)
})
