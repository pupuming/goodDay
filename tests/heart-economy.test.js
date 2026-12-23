const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const { createHandler } = require('../cloudfunctions/shiguangAI/index')
const minimax = require('../cloudfunctions/shiguangAI/minimax')
const jarPhysics = require('../utils/jar-physics')
const themeManager = require('../utils/theme-manager')

const APP_ID = 'wx3010a5fbe5e2a213'
const uidOf = openid => crypto.createHash('sha256').update(`${APP_ID}:${openid}`).digest('hex')

function createEnv(initialNow = Date.UTC(2026, 11, 20, 6, 0, 0)) {
  const tables = new Map()
  let activeOpenId = 'openid-alice'
  let currentNow = initialNow

  function table(name) {
    if (!tables.has(name)) tables.set(name, new Map())
    return tables.get(name)
  }

  const db = {
    async createCollection(name) { table(name) },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              const t = table(name)
              if (!t.has(id)) throw new Error('document.get:fail document does not exist')
              return { data: { _id: id, ...t.get(id) } }
            },
            async set({ data }) {
              if (data && ('_id' in data || '_openid' in data)) {
                throw new Error('document.set:fail cannot contain reserved field _id/_openid')
              }
              table(name).set(id, JSON.parse(JSON.stringify(data)))
              return { stats: { updated: 1 } }
            }
          }
        },
        where(filter = {}) {
          const query = {
            limit() { return query },
            async get() {
              const list = []
              for (const [id, row] of table(name).entries()) {
                if (Object.entries(filter).every(([k, v]) => row[k] === v)) {
                  list.push({ _id: id, ...row })
                }
              }
              return { data: list }
            }
          }
          return query
        }
      }
    }
  }

  const cloud = {
    getWXContext: () => ({ APPID: APP_ID, OPENID: activeOpenId })
  }

  const handler = createHandler({
    cloud,
    db,
    minimax,
    now: () => currentNow
  })

  return {
    handler,
    seed(name, id, row) { table(name).set(id, JSON.parse(JSON.stringify(row))) },
    setOpenId(id) { activeOpenId = id },
    setNow(ms) { currentNow = ms },
    advanceDays(days) { currentNow += days * 86400000 }
  }
}

test('event-scoped shared jar tracks distinct member colors, daily idempotency, duo resonance, and multi-event isolation', async () => {
  const env = createEnv()
  const alice = uidOf('openid-alice')
  const bob = uidOf('openid-bob')
  env.seed('users', alice, { displayName: '铭铭公主', dailyMoodDate: '2026-12-20', dailyMood: '开心' })
  env.seed('users', bob, { displayName: '耗耗宝贝' })
  env.seed('events', 'evt-xmas', {
    title: '圣诞约会',
    memberIds: [alice, bob],
    memberColors: { [alice]: '#D83B68', [bob]: '#5B6CFF' },
    startAt: Date.now() + 86400000
  })
  env.seed('events', 'evt-beach', {
    title: '海边周末',
    memberIds: [alice, bob],
    memberColors: { [alice]: '#833AB4', [bob]: '#F77737' },
    startAt: Date.now() + 86400000 * 10
  })

  // 1) Alice loads heart state -> dailyMood auto-awards mood heart (+1 rose pink)
  const s1 = await env.handler({ action: 'getHeartState', params: { eventId: 'evt-xmas' } })
  assert.equal(s1.ok, true)
  assert.equal(s1.data.autoAwardedMood, true)
  assert.equal(s1.data.jar.totalHearts, 1)
  assert.equal(s1.data.jar.entries[0].color, '#D83B68')
  assert.equal(s1.data.tasks.find(t => t.id === 'mood').done, true)

  // 2) Alice pats Bob twice on same day -> idempotent, only +1 heart total
  const p1 = await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-xmas', taskType: 'pat' } })
  assert.equal(p1.ok, true)
  assert.equal(p1.data.awarded, true)
  assert.equal(p1.data.state.jar.totalHearts, 2)
  const p2 = await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-xmas', taskType: 'pat' } })
  assert.equal(p2.ok, true)
  assert.equal(p2.data.awarded, false)
  assert.equal(p2.data.state.jar.totalHearts, 2)

  // 3) Bob joins and claims pat -> drops Bob's blue-purple heart AND triggers duo resonance (+1 each!)
  env.setOpenId('openid-bob')
  const b1 = await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-xmas', taskType: 'pat' } })
  assert.equal(b1.ok, true)
  assert.equal(b1.data.awarded, true)
  assert.equal(b1.data.resonanceAwarded, true)
  // 2 (Alice) + 1 (Bob pat) + 2 (resonance: 1 Alice + 1 Bob) = 5 hearts!
  assert.equal(b1.data.state.jar.totalHearts, 5)
  assert.equal(b1.data.state.jar.resonance.done, true)
  const aliceMember = b1.data.state.jar.members.find(m => m.id === alice)
  const bobMember = b1.data.state.jar.members.find(m => m.id === bob)
  assert.equal(aliceMember.color, '#D83B68')
  assert.equal(aliceMember.count, 3)
  assert.equal(bobMember.color, '#5B6CFF')
  assert.equal(bobMember.count, 2)

  // 3b) 3-person fair resonance: Carol joins later same day and ALSO gets her +1 resonance heart (once/day)
  const carol = uidOf('openid-carol')
  env.seed('users', carol, { displayName: '小林' })
  env.seed('events', 'evt-trio', {
    title: '三人行',
    memberIds: [alice, bob, carol],
    memberColors: { [alice]: '#D83B68', [bob]: '#5B6CFF', [carol]: '#F77737' },
    startAt: Date.now() + 86400000
  })
  env.setOpenId('openid-alice')
  await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-trio', taskType: 'pat' } })
  env.setOpenId('openid-bob')
  const trioBob = await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-trio', taskType: 'pat' } })
  assert.equal(trioBob.data.resonanceAwarded, true)
  assert.equal(trioBob.data.state.jar.totalHearts, 4) // Alice 1 + Bob 1 + resonance (Alice 1 + Bob 1)
  env.setOpenId('openid-carol')
  const trioCarol = await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-trio', taskType: 'pat' } })
  assert.equal(trioCarol.data.resonanceAwarded, true)
  assert.equal(trioCarol.data.state.jar.totalHearts, 6) // +1 pat +1 resonance for Carol
  assert.equal(trioCarol.data.state.jar.resonance.activeCount, 3)
  assert.equal(trioCarol.data.state.jar.resonance.memberTotal, 3)
  const trioCarol2 = await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-trio', taskType: 'status' } })
  assert.equal(trioCarol2.data.resonanceAwarded, false)
  assert.equal(trioCarol2.data.state.jar.totalHearts, 7) // only +1 status, no duplicate resonance

  // 4) Physics engine maps each member's color strictly to its 1:1 jewel tone
  const world = jarPhysics.createWorld(0, [], b1.data.state.jar.entries)
  assert.equal(world.hearts.length, 5)
  assert.equal(world.hearts.filter(h => h.tone === 0).length, 3) // #D83B68 -> tone-0
  assert.equal(world.hearts.filter(h => h.tone === 4).length, 2) // #5B6CFF -> tone-4

  // 5) Separate event has an independent jar (starts at 0 until interacted)
  env.setOpenId('openid-bob')
  const beach = await env.handler({ action: 'getHeartState', params: { eventId: 'evt-beach' } })
  assert.equal(beach.ok, true)
  assert.equal(beach.data.jar.totalHearts, 0)
})

test('streak 3-day bonus (+2), collaborative skin unlock (12 hearts), jar never shrinks, and 24h trial expiry fallback', async () => {
  const env = createEnv(Date.UTC(2026, 11, 20, 6, 0, 0))
  const alice = uidOf('openid-alice')
  const bob = uidOf('openid-bob')
  const carol = uidOf('openid-carol')
  env.seed('users', alice, { displayName: 'Alice' })
  env.seed('users', bob, { displayName: 'Bob' })
  env.seed('users', carol, { displayName: 'Carol' })
  env.seed('events', 'evt-party', {
    title: '跨年派对',
    memberIds: [alice, bob, carol],
    memberColors: { [alice]: '#D83B68', [bob]: '#5B6CFF', [carol]: '#F77737' },
    startAt: Date.now() + 86400000
  })

  // Day 1: Alice does 3 tasks (3 hearts), Bob does 2 tasks + resonance (+2 each? +1 each = 2) -> 7 hearts
  await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-party', taskType: 'mood' } })
  await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-party', taskType: 'pat' } })
  await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-party', taskType: 'status' } })
  env.setOpenId('openid-bob')
  await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-party', taskType: 'mood' } })
  await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-party', taskType: 'pat' } })

  // Day 2: Alice does 1 task -> 8 hearts
  env.advanceDays(1)
  env.setOpenId('openid-alice')
  const d2 = await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-party', taskType: 'mood' } })
  assert.equal(d2.data.state.streak.days, 2)
  assert.equal(d2.data.state.jar.totalHearts, 8)

  // Day 3: Alice does 1 task -> hits 3-day streak bonus (+2) => +3 hearts total => 11 hearts
  env.advanceDays(1)
  const d3 = await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-party', taskType: 'mood' } })
  assert.equal(d3.data.streakBonus, 2)
  assert.equal(d3.data.state.streak.days, 3)
  assert.equal(d3.data.state.jar.totalHearts, 11)

  // Alice does 1 more task -> reaches 12 hearts!
  const d3b = await env.handler({ action: 'claimHeartTask', params: { eventId: 'evt-party', taskType: 'pat' } })
  assert.equal(d3b.data.state.jar.totalHearts, 12)
  assert.equal(d3b.data.state.skins.find(s => s.id === 'birthday').canClaim, true)

  // Carol (0 contributions) cannot freeride-claim birthday skin
  env.setOpenId('openid-carol')
  const carolClaim = await env.handler({ action: 'claimSkin', params: { eventId: 'evt-party', skin: 'birthday' } })
  assert.equal(carolClaim.ok, false)

  // Both Alice and Bob can permanently claim birthday skin, and jar totalHearts STAYS 12 (never shrinks!)
  env.setOpenId('openid-alice')
  const aliceClaim = await env.handler({ action: 'claimSkin', params: { eventId: 'evt-party', skin: 'birthday' } })
  assert.equal(aliceClaim.ok, true)
  assert.equal(aliceClaim.data.claimed, true)
  assert.equal(aliceClaim.data.state.jar.totalHearts, 12)
  assert.ok(aliceClaim.data.state.wallet.unlockedSkins.includes('birthday'))

  env.setOpenId('openid-bob')
  const bobClaim = await env.handler({ action: 'claimSkin', params: { eventId: 'evt-party', skin: 'birthday' } })
  assert.equal(bobClaim.ok, true)
  assert.equal(bobClaim.data.claimed, true)
  assert.equal(bobClaim.data.state.jar.totalHearts, 12)

  // Alice starts 24h free trial for christmas skin (only once allowed)
  env.setOpenId('openid-alice')
  const trial1 = await env.handler({ action: 'startSkinTrial', params: { eventId: 'evt-party', skin: 'christmas' } })
  assert.equal(trial1.ok, true)
  assert.equal(trial1.data.started, true)
  const trialDup = await env.handler({ action: 'startSkinTrial', params: { eventId: 'evt-party', skin: 'christmas' } })
  assert.equal(trialDup.ok, false)

  // Verify client theme-manager 24h trial active vs expired auto-fallback
  const storage = new Map()
  global.wx = {
    getStorageSync: k => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, v),
    removeStorageSync: k => storage.delete(k)
  }
  const store = require('../utils/store')
  storage.set('shiguang-local-state-v1', { user: { id: alice }, events: [], companions: [] })
  themeManager.syncSkinWallet(alice, trial1.data.state.wallet)
  themeManager.setSkin('christmas')
  const duringTrial = themeManager.applyPageTheme(null, trial1.data.expiresAt - 60000)
  assert.equal(duringTrial.skin, 'christmas')
  assert.equal(duringTrial.expiredTrialSkin, null)

  const afterExpiry = themeManager.applyPageTheme(null, trial1.data.expiresAt + 60000)
  assert.equal(afterExpiry.skin, 'default')
  assert.equal(afterExpiry.expiredTrialSkin.id, 'christmas')
  assert.equal(store.getSettings().skin, 'default')
})

test('Card top-right renders live multi-color bottle, multiplayer layouts show member color dots & contribution bar, and AI CSS uses semantic vars only', () => {
  const homeWxml = fs.readFileSync(path.resolve(__dirname, '../pages/home/index.wxml'), 'utf8')
  const homeWxss = fs.readFileSync(path.resolve(__dirname, '../pages/home/index.wxss'), 'utf8')
  const headerBlock = homeWxml.match(/<view class="home-card-header">([\s\S]*?)<\/view>\s*<view wx:if="\{\{deckTotal/)?.[1] || ''
  assert.match(headerBlock, /class="settings-entry"[^>]*bindtap="openSettings"/)
  assert.match(headerBlock, /class="home-today-mood"[^>]*bindtap="editTodayMood"/)
  assert.match(headerBlock, /<cloud-companion id="home-companion"[^>]*bind:tapcompanion="openAICompanion"/)
  assert.doesNotMatch(headerBlock, /class="home-jar-pill\b/, '瓶子回归主卡片右上角')
  assert.match(homeWxml, /class="card-top-jar[\s\S]*?<wishing-jar id="wishing-jar"/, '主卡片右上角应展示实时多色 3D 心愿瓶')
  assert.match(homeWxml, /class="jar-hub-sheet"/, '首页应挂载共同漂流瓶互动面板')
  assert.match(homeWxml, /data-tab="rules"[^>]*bindtap="switchJarTab"[\s\S]*玩法/, '共同漂流瓶面板应提供玩法说明入口')
  assert.match(homeWxml, /class="jar-rules-list"/, '玩法页应展示漂流瓶核心规则说明')
  assert.match(homeWxml, /class="jar-color-bar"/, '心愿瓶面板应展示多人彩色贡献比例条')
  assert.match(homeWxml, /class="person-color-dot"/, '成员名前应展示与瓶内彩心呼应的专属色点')
  assert.match(homeWxml, /同行 \{\{memberAvatars\.length\}\} 人 · 左右滑动拍一拍/, '5-8 人横滑模式应展示多人滑动提示')

  const aiPart = homeWxss.slice(homeWxss.indexOf('/* AI '))
  assert.doesNotMatch(aiPart, /#[0-9a-fA-F]{3,8}/, '新增心愿瓶面板样式应全部使用语义 CSS 变量')
})

test('Bug-fix regressions: AI skin-lock guard, no double heart drop, >=20 shake threshold, social task hooks, and timer cleanup', () => {
  const tabBarJs = fs.readFileSync(path.resolve(__dirname, '../custom-tab-bar/index.js'), 'utf8')
  const assistantJs = fs.readFileSync(path.resolve(__dirname, '../components/ai-assistant/index.js'), 'utf8')
  const homeJs = fs.readFileSync(path.resolve(__dirname, '../pages/home/index.js'), 'utf8')
  const eventJs = fs.readFileSync(path.resolve(__dirname, '../pages/event/index.js'), 'utf8')
  const detailJs = fs.readFileSync(path.resolve(__dirname, '../pages/moment-detail/index.js'), 'utf8')
  const commentsCompJs = fs.readFileSync(path.resolve(__dirname, '../components/moment-comments/index.js'), 'utf8')

  // Bug 1: AI assistant cannot bypass skin lock
  assert.match(tabBarJs, /themeManager\.getSkinAccess/, 'custom-tab-bar 应校验皮肤权限')
  assert.match(assistantJs, /themeManager\.getSkinAccess/, 'ai-assistant 应校验皮肤权限')

  // Bug 2: applyHeartAward relies on entries observer instead of dropping a ghost duplicate heart
  const awardBlock = homeJs.match(/applyHeartAward\([\s\S]*?\n  \},/)?.[0] || ''
  assert.ok(awardBlock.length > 0)
  assert.doesNotMatch(awardBlock, /dropHeart\(/, 'applyHeartAward 不应重复调用 dropHeart 造成双心')

  // Bug 3: Shake & tilt heart-rain thresholds use jarTotalHearts >= 20
  assert.doesNotMatch(homeJs, /displayAnticipation\s*>=\s*100/, '摇晃/倒置心雨不应再依赖已废弃的 displayAnticipation >= 100')
  assert.ok((homeJs.match(/jarTotalHearts\)\s*\|\|\s*0\)\s*>=\s*20/g) || []).length >= 2, '摇一摇与倒置都应以 jarTotalHearts >= 20 作为触发门槛')

  // Bug 5: Social task heart claim wired across event, moment-detail, and moment-comments
  for (const [label, src] of [['pages/event', eventJs], ['pages/moment-detail', detailJs], ['components/moment-comments', commentsCompJs]]) {
    assert.match(src, /claimHeartTask\(\{[^}]*taskType:\s*'social'/, `${label} 应触发 social 攒心任务`)
  }

  // Bug 6: onHide clears home page timers
  const onHideBlock = homeJs.match(/onHide\(\)\s*\{[\s\S]*?\n  \},/)?.[0] || ''
  for (const timer of ['jarBounceTimer', 'aiWarmupTimer', 'moodEnvelopeTimer', 'envelopeDelayTimer', 'jarGuideTimer']) {
    assert.match(onHideBlock, new RegExp(timer), `onHide 应清理 ${timer}`)
  }
})

test('Puppy choreographer provides 30 unique random actions with CSS keyframes, shuffle-bag anti-repeat, and heart-earn celebration', () => {
  const puppyActions = require('../utils/puppy-actions')
  const companionWxss = fs.readFileSync(path.resolve(__dirname, '../components/cloud-companion/index.wxss'), 'utf8')
  const homeWxml = fs.readFileSync(path.resolve(__dirname, '../pages/home/index.wxml'), 'utf8')
  const homeJs = fs.readFileSync(path.resolve(__dirname, '../pages/home/index.js'), 'utf8')

  // 1) Exactly 30 unique actions, each backed by matching CSS class + keyframes
  assert.equal(puppyActions.PUPPY_ACTIONS.length, 30)
  const ids = new Set(puppyActions.PUPPY_ACTIONS.map(a => a.id))
  assert.equal(ids.size, 30)
  for (const action of puppyActions.PUPPY_ACTIONS) {
    assert.match(companionWxss, new RegExp(`\\.act-${action.id}\\s*\\{`), `缺少动作样式 .act-${action.id}`)
    assert.match(companionWxss, new RegExp(`@keyframes\\s+cc-act-${action.id}\\s*\\{`), `缺少动作关键帧 cc-act-${action.id}`)
  }
  for (const v of puppyActions.CELEBRATE_VARIANTS) {
    assert.match(companionWxss, new RegExp(`\\.act-${v.id}\\s*\\{`), `缺少庆祝样式 .act-${v.id}`)
  }

  // 2) Shuffle bag covers all 30 actions in first cycle and never repeats back-to-back across 90 draws
  const bag = puppyActions.createActionBag()
  const firstCycle = new Set()
  let prev = ''
  for (let i = 0; i < 90; i++) {
    const next = bag.next()
    if (i < 30) firstCycle.add(next.id)
    assert.notEqual(next.id, prev, `第 ${i} 次抽取出现相邻重复动作 ${next.id}`)
    prev = next.id
  }
  assert.equal(firstCycle.size, 30)

  // 3) Component celebrate() triggers adorable WINK + joyful pill + blush, blinkOnce() blinks, and react() responds to user actions
  let compDef = null
  const prevComponent = global.Component
  global.Component = def => { compDef = def }
  delete require.cache[require.resolve('../components/cloud-companion/index.js')]
  require('../components/cloud-companion/index.js')
  global.Component = prevComponent
  assert.ok(compDef)
  const inst = {
    ...compDef.methods,
    data: structuredClone(compDef.data),
    setData(patch) { Object.assign(this.data, patch) },
    triggerEvent() {}
  }
  inst.blinkOnce(false)
  assert.equal(inst.data.eyeState, 'blink', '小狗应支持自然眨眼')
  inst.data.eyeState = 'open'
  inst.react('pat')
  assert.equal(inst.data.mood, 'acting')
  assert.equal(inst.data.eyeState, 'wink-right', '拍一拍时小狗应有交互反馈')
  inst.celebrate({ hearts: 2, color: '#D83B68', text: '同频 +2 ♡' })
  assert.equal(inst.data.mood, 'celebrate')
  assert.equal(inst.data.celebrateText, '同频 +2 ♡')
  assert.equal(inst.data.showBlush, true)
  assert.match(inst.data.eyeState, /^wink-(left|right)$/, '收到心意时小狗应做出 wink 眨眼表情')
  assert.ok(inst.data.celebrateVariant.startsWith('celebrate-'))
  inst.stopCycle()

  // 4) Home layout decluttered, explicit "攒心/攒满" wording removed, and puppy interactive hooks wired
  assert.doesNotMatch(homeWxml, /class="home-ritual-row"/, '主卡片中段冗余的明信片横条应已移除')
  assert.match(homeWxml, /class="card-meta-pills"[\s\S]*class="card-postcard-pill[^"]*"[^>]*catchtap="openGreetingBox"/, '明信片轻胶囊应与左上角日期胶囊并排')
  assert.match(homeWxml, /class="card-jar-guide-tip"/, '漂流瓶旁应有单次玩法引导气泡')
  assert.match(homeWxml, /class="jar-hub-help-btn"/, '漂流瓶面板顶部应有常驻玩法快捷入口')
  assert.match(homeJs, /celebratePuppyHeart\(/, '首页收心逻辑应联动小狗开心 wink')
  assert.match(homeJs, /reactPuppy\('pat'\)/, '拍一拍应触发小狗交互')
  assert.match(homeJs, /reactPuppy\('postcard'\)/, '寄明信片应触发小狗交互')
  assert.doesNotMatch(homeWxml, /攒心|攒满/, '首页模板不应出现“攒心/攒满”等显性功利词')
  assert.doesNotMatch(homeJs, /攒心|攒满/, '首页文案不应出现“攒心/攒满”等显性功利词')
})
