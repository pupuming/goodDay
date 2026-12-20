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
  assert.match(script, /commentCount: commentView\.visibleCommentCount\(moment\)/)
  assert.match(script, /commentRows: commentView\.commentRows\(moment, state\.user\.id\)/)
  assert.match(template, /wx:if="\{\{item\.commentRows\.length\}\}"/)
  assert.match(template, /comment-preview-name/)
  assert.match(styles, /\.comment-preview\s*\{[^}]*font-size:\s*18rpx;[^}]*white-space:\s*nowrap;/)
})

test('0 评论动态不渲染空评论占位块，本人动态保留时间，相聚顶部操作横排不挤压', () => {
  for (const page of ['dynamic', 'event', 'during']) {
    const template = read(`../pages/${page}/index.wxml`)
    assert.doesNotMatch(template, /还没有评论，来聊聊/)
    assert.match(template, /wx:if="\{\{item\.commentRows\.length\}\}" class="post-comments-preview"/)
  }
  const eventWxml = read('../pages/event/index.wxml')
  const eventWxss = read('../pages/event/index.wxss')
  assert.match(eventWxml, /class="post-right"[\s\S]*class="time"/)
  assert.match(eventWxss, /\.top-actions\s*\{[^}]*display:\s*flex/)
  assert.match(eventWxss, /\.more-button\s*\{[^}]*width:\s*auto/)
})

test('动态详情禁止回复自己的评论，且删除主评论后子回复保持占位归属', () => {
  const detailWxml = read('../pages/moment-detail/index.wxml')
  const detailJs = read('../pages/moment-detail/index.js')
  const dynamicJs = read('../pages/dynamic/index.js')
  const commentView = require('../utils/comment-view')
  assert.match(detailWxml, /wx:if="\{\{!item\.mine\}\}"[^>]*data-mode="reply"/)
  assert.match(detailJs, /mode === 'reply' && comment\.mine/)
  assert.doesNotMatch(dynamicJs, /selectedStopId: moment\.stopId \|\| ''[\s\S]*selectedStopId: ''/)
  const rows = commentView.commentRows({
    authorId: 'a',
    comments: [
      { id: 'c1', authorId: 'a', authorName: '甲', text: '第一条', createdAt: 1 },
      { id: 'c2', authorId: 'b', authorName: '乙', text: '被删主评', deletedAt: 5, createdAt: 2 },
      { id: 'c3', authorId: 'a', authorName: '甲', text: '子回复', parentId: 'c2', replyToId: 'c2', createdAt: 3 }
    ]
  }, 'a')
  assert.equal(rows.length, 3)
  assert.equal(rows[1].id, 'c2')
  assert.equal(rows[1].deletedAt, true)
  assert.equal(rows[2].id, 'c3')
  assert.equal(rows[2].isReply, true)
})

test('V2 升级：动态收藏迁入设置页、互动聚合一侧、菜单只留编辑删除、TabBar 矢量图标、首页3D瓶与叠层卡片', () => {
  const dynamicWxml = read('../pages/dynamic/index.wxml')
  const dynamicJs = read('../pages/dynamic/index.js')
  const settingsWxml = read('../pages/settings/index.wxml')
  const tabWxml = read('../custom-tab-bar/index.wxml')
  const tabWxss = read('../custom-tab-bar/index.wxss')
  const homeWxml = read('../pages/home/index.wxml')
  const homeJs = read('../pages/home/index.js')

  assert.doesNotMatch(dynamicWxml, /查看我的收藏/)
  assert.doesNotMatch(dynamicWxml, /所属相聚/)
  assert.match(dynamicWxml, /class="memory-origin-pill"/)
  assert.match(dynamicWxml, /class="post-action-cluster"/)
  assert.match(dynamicWxml, /wx:if="\{\{item\.canEdit\}\}" class="post-menu"/)
  assert.doesNotMatch(dynamicJs, /查看所属事件/)
  assert.doesNotMatch(dynamicJs, /查看动态详情/)

  assert.match(settingsWxml, /我的收藏/)
  assert.match(settingsWxml, /openBookmarks/)

  assert.doesNotMatch(tabWxml, /[⌂◷▦]/)
  assert.match(tabWxss, /data:image\/svg\+xml/)

  assert.doesNotMatch(homeWxml, /全部事件/)
  assert.doesNotMatch(homeWxml, /输入邀请码/)
  assert.doesNotMatch(homeWxml, /复制邀请码/)
  assert.match(homeWxml, /class="deck-card-back/)
  assert.match(homeWxml, /<wishing-jar/)
  assert.match(homeWxml, /class="heart-shower-layer"/)
  assert.match(homeJs, /pourHearts\(/)
  assert.match(homeJs, /startAccelerometer/)
})

test('V3 旗舰升级：杂志风大图首屏、1~5+人自适应搭子排布、拍一拍攒满心心雨、文艺渐现心情页与品牌加载骨架', () => {
  const homeWxml = read('../pages/home/index.wxml')
  const homeJs = read('../pages/home/index.js')
  const homeWxss = read('../pages/home/index.wxss')
  const jarWxml = read('../components/wishing-jar/index.wxml')
  const jarJs = read('../components/wishing-jar/index.js')

  // 无穿透纯 WXML+SVG 3D 水晶物理心愿瓶（禁用原生 canvas 防止盖住底部弹层）
  assert.doesNotMatch(jarWxml, /<canvas/)
  assert.match(jarWxml, /bottle-shell-back/)
  assert.match(jarWxml, /bottle-shell-front/)
  assert.match(jarJs, /jar-physics/)

  // 恢复原大卡顺序（顶部倒计时+瓶子 → 中间 1~5+ 人自适应搭子 → 底部封面图）
  assert.match(homeWxml, /card-top-row[\s\S]*card-companion-section[\s\S]*hero-editorial-frame/)
  assert.match(homeWxml, /class="duo-stage"/)
  assert.match(homeWxml, /class="grid-stage grid-\{\{companionLayout\}\}"/)
  assert.match(homeWxml, /class="many-stage"/)
  assert.match(homeWxml, /class="avatar-mood-badge"/)

  // 克制高级拍一拍（柔和光晕 + 轻盈 +5% 浮层，无土味贴纸与文本飞心）
  assert.match(homeWxml, /catchtap="onAvatarTap"/)
  assert.match(homeWxml, /class="pat-aura"/)
  assert.match(homeWxml, /class="pat-float-pill"/)
  assert.doesNotMatch(homeWxml, /pat-cue-badge/)
  assert.doesNotMatch(homeWxml, /flying-heart/)
  assert.match(homeJs, /patMember\(/)
  assert.match(homeJs, /onJarTap\(/)
  assert.match(homeJs, /triggerHeartTask\('pat'/)

  // 文艺渐现心情页
  assert.match(homeWxml, /entry-stagger/)
  assert.match(homeWxml, /entry-hairline/)
  assert.match(homeWxml, /entry-mood-whisper/)
  assert.match(homeWxss, /@keyframes entry-literary-in/)

  // 全站品牌加载过渡
  for (const page of ['home', 'event', 'during', 'moment-detail', 'bookmarks']) {
    const tpl = read(`../pages/${page}/index.wxml`)
    assert.match(tpl, /<brand-loading/, `${page} 应接入 brand-loading 组件`)
    assert.match(tpl, /page-reveal/, `${page} 应具备内容平滑渐现过渡`)
  }
})

test('V4 趣味交互与小红书1:1评论：拍一拍AI头顶气泡、弹性连线、左置大操作区与半屏楼中楼折叠抽屉', () => {
  const homeWxml = read('../pages/home/index.wxml')
  const homeJs = read('../pages/home/index.js')
  const dynamicWxml = read('../pages/dynamic/index.wxml')
  const dynamicJs = read('../pages/dynamic/index.js')
  const commentView = require('../utils/comment-view')
  const ai = require('../utils/ai')

  // 拍一拍头顶 AI 台词气泡 + 弹性琴弦组件 + 每日贺卡箱与3D火漆拆信封（无语音功能、无心情后弹窗）
  assert.match(homeWxml, /class="pat-speech-bubble\b/)
  assert.match(homeWxml, /<elastic-string/)
  assert.match(homeWxml, /<greeting-envelope/)
  assert.match(homeWxml, /catchtap="openGreetingBox"/)
  assert.match(homeWxml, /bindtap="sendDailyGreetingCard"/)
  assert.doesNotMatch(homeWxml, /moodNoteOpen|voice-bars/)
  assert.match(homeJs, /pickPatSpeech\(/)
  assert.match(homeJs, /onStringPluck\(/)
  assert.match(homeJs, /loadDailyGreetingCard\(/)
  assert.match(homeJs, /sendDailyGreetingCard\(/)
  assert.doesNotMatch(homeJs, /openMoodNoteCard|getRecapVoice|createInnerAudioContext/)
  const assistantWxml = read('../components/ai-assistant/index.wxml')
  assert.doesNotMatch(assistantWxml, /按住说话|hold-to-talk|playMsgVoice/)
  const memoriesWxml = read('../pages/memories/index.wxml')
  assert.doesNotMatch(memoriesWxml, /toggleMemoryVoice|sb-voice-strip/)
  const appJson = read('../app.json')
  assert.doesNotMatch(appJson, /scope\.record/)
  const themeCss = read('../utils/theme.wxss')
  assert.match(themeCss, /page,\s*:host/, '自定义组件需通过 :host 继承语义色变量，确保弹性连线可见')
  const eventWxml = read('../pages/event/index.wxml')
  assert.doesNotMatch(eventWxml, /class="eyebrow"/, '事件详情页顶部不应保留冗余副标题')
  assert.match(eventWxml, /class="ai-prism-badge"/)
  assert.match(eventWxml, /class="ai-recap-toolbar"/)
  const speech = ai.pickPatSpeech('unknown-evt', '噜妹', 0)
  assert.ok(speech.length >= 4 && speech.length <= 16)

  // 动态页操作区在所属记忆左侧 + 小红书 1:1 评论预览/快捷条/半屏抽屉
  const actionBlock = dynamicWxml.match(/<view class="post-actions">[\s\S]*?<\/view>\s*<view wx:if="\{\{item\.commentRows\.length\}\}"/)?.[0] || ''
  assert.ok(actionBlock.indexOf('post-action-cluster') < actionBlock.indexOf('memory-origin-pill'), '操作区应位于所属记忆胶囊左侧')
  assert.match(dynamicWxml, /class="xhs-quick-bar"/)
  assert.match(dynamicWxml, /class="xhs-comment-sheet"/)
  assert.match(dynamicWxml, /class="xhs-like-col/)
  assert.match(dynamicWxml, /class="xhs-expand-row"/)
  assert.match(dynamicWxml, /class="xhs-emoji-strip"/)
  assert.match(dynamicJs, /commentView\.commentThreads\(/)

  // commentThreads 树形结构验证
  const threads = commentView.commentThreads({
    authorId: 'u1',
    comments: [
      { id: 'c1', authorId: 'u1', authorName: '甲', text: '主评一', createdAt: 1, likedBy: ['u2'] },
      { id: 'r1', authorId: 'u2', authorName: '乙', text: '回复一', parentId: 'c1', replyToId: 'c1', createdAt: 2 },
      { id: 'r2', authorId: 'u1', authorName: '甲', text: '回复二', parentId: 'c1', replyToId: 'r1', createdAt: 3 }
    ]
  }, 'u2')
  assert.equal(threads.length, 1)
  assert.equal(threads[0].author, true)
  assert.equal(threads[0].liked, true)
  assert.equal(threads[0].replyCount, 2)
  assert.equal(threads[0].replies[1].replyName, '乙')

  // V5.1: 云朵小精灵替换丑悬浮球、皮肤收进设置、远方来信 + 动态首帧防闪空
  const settingsWxml = read('../pages/settings/index.wxml')
  assert.doesNotMatch(assistantWxml, /class="ai-orb/, '应彻底移除丑悬浮球 .ai-orb')
  assert.doesNotMatch(homeWxml, /class="home-skin-pill"/, '首页不应外露皮肤切换按钮')
  assert.match(settingsWxml, /主题皮肤/, '皮肤切换应收敛保留在设置页内')
  assert.match(homeWxml, /<cloud-companion/, '首页主卡片顶部应挂载云朵小精灵')
  assert.match(dynamicWxml, /<cloud-companion/, '动态页应挂载云朵小精灵')
  assert.match(memoriesWxml, /<cloud-companion/, '记忆页应挂载云朵小精灵')
  const projectConfig = JSON.parse(read('../project.config.json'))
  const includePaths = (projectConfig.packOptions?.include || []).map(item => item.value)
  assert.ok(includePaths.includes('assets/companion'), 'project.config.json 必须白名单 assets/companion 防止体验版打包丢弃小狗 PNG')
  for (const skin of ['default', 'christmas', 'disney', 'birthday']) {
    assert.ok(fs.existsSync(require.resolve(`../assets/companion/puppy-${skin}.png`)), `缺少 puppy-${skin}.png`)
  }
  assert.match(homeWxml, /明信片/, '送贺卡/信封入口应升级为纯文字明信片')
  assert.doesNotMatch(homeWxml, /远方来信|信封|火漆印|art-ticket-img|previewGreetingArt/, '明信片功能不应再包含信封文案或配图')
  const postcardWxml = read('../components/greeting-envelope/index.wxml')
  const postcardJs = read('../components/greeting-envelope/index.js')
  assert.match(postcardWxml, /明信片/)
  assert.doesNotMatch(postcardWxml, /<image\b|信封|火漆印/, '收信明信片组件不应包含图片或信封元素')
  assert.match(postcardJs, /ai\.openGreetingCard\(card\.id\)/, '明信片首次展示应立即标记已收信避免每次开屏重复弹出')
  assert.match(homeJs, /gooddays-seen-postcards:/, '首页应持久化记录已收明信片 ID，防止重复开屏展示')
  assert.match(dynamicWxml, /hydrated && !moments\.length/, '动态页空态需由 hydrated 守卫防首帧闪空')
})
