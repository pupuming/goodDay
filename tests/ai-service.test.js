const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const minimax = require('../cloudfunctions/shiguangAI/minimax')
const { createHandler } = require('../cloudfunctions/shiguangAI/index')
const aiClient = require('../utils/ai')

const APP_ID = 'wx3010a5fbe5e2a213'
const uidOf = openid => crypto.createHash('sha256').update(`${APP_ID}:${openid}`).digest('hex')

function createMockEnv({ missingCollections = new Set() } = {}) {
  const tables = new Map()
  const uploads = []
  let activeOpenId = 'openid-alice'

  function ensureTable(name) {
    if (missingCollections.has(name)) {
      throw new Error(`DATABASE_COLLECTION_NOT_EXIST: ${name}`)
    }
    if (!tables.has(name)) tables.set(name, new Map())
    return tables.get(name)
  }

  const db = {
    async createCollection(name) {
      missingCollections.delete(name)
      if (!tables.has(name)) tables.set(name, new Map())
    },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              const t = ensureTable(name)
              if (!t.has(id)) throw new Error('document.get:fail document does not exist')
              return { data: { _id: id, ...t.get(id) } }
            },
            async set({ data }) {
              if (data && ('_id' in data || '_openid' in data)) {
                throw new Error('document.set:fail cannot contain reserved field _id/_openid')
              }
              const t = ensureTable(name)
              t.set(id, { ...data })
              return { stats: { updated: 1 } }
            }
          }
        },
        where(filter = {}) {
          const query = {
            limit() { return query },
            async get() {
              const t = ensureTable(name)
              const list = []
              for (const [id, row] of t.entries()) {
                const match = Object.entries(filter).every(([k, v]) => row[k] === v)
                if (match) list.push({ _id: id, ...row })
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
    getWXContext: () => ({ APPID: APP_ID, OPENID: activeOpenId }),
    async uploadFile({ cloudPath, fileContent }) {
      uploads.push({ cloudPath, size: fileContent.length })
      return { fileID: `cloud://env/${cloudPath}` }
    },
    async getTempFileURL({ fileList }) {
      return { fileList: fileList.map(fileID => ({ fileID, tempFileURL: `https://cdn.example.com/${encodeURIComponent(fileID)}` })) }
    }
  }

  function seed(table, id, row) {
    if (!tables.has(table)) tables.set(table, new Map())
    tables.get(table).set(id, { ...row })
  }

  return {
    cloud,
    db,
    uploads,
    seed,
    setOpenId(id) { activeOpenId = id }
  }
}

test('minimax.js cleans <think> blocks and parses fenced JSON cleanly', () => {
  assert.equal(minimax.stripThinking('<think>reasoning</think>\n\n你好拾光'), '你好拾光')
  assert.deepEqual(
    minimax.extractJson('```json\n{"text":"五天后沙面岛相见","keyword":"期待"}\n```'),
    { text: '五天后沙面岛相见', keyword: '期待' }
  )
  assert.deepEqual(
    minimax.extractJson('说明如下：["第一条","第二条"]'),
    ['第一条', '第二条']
  )
})

test('minimax.callText disables thinking on M3 and preserves adaptive thinking with >=1024 tokens on M3.1-Flash', async () => {
  const calls = []
  const transport = async (url, headers, body) => {
    calls.push({ url, headers, body })
    return {
      statusCode: 200,
      data: {
        model: body.model,
        content: [{ type: 'thinking', thinking: 'internal' }, { type: 'text', text: '测试正文' }]
      }
    }
  }

  const r1 = await minimax.callText({ user: 'hi', model: 'MiniMax-M3', maxTokens: 200, apiKey: 'sk-cp-test', transport })
  assert.equal(r1.text, '测试正文')
  assert.equal(calls[0].url, 'https://api.minimax.cn/anthropic/v1/messages')
  assert.deepEqual(calls[0].body.thinking, { type: 'disabled' })
  assert.equal(calls[0].body.max_tokens, 200)

  const r2 = await minimax.callText({ user: 'hi', model: 'MiniMax-M3.1-Flash', maxTokens: 200, apiKey: 'sk-cp-test', transport })
  assert.equal(r2.text, '测试正文')
  assert.equal(calls[1].body.thinking, undefined)
  assert.equal(calls[1].body.max_tokens, 1024)
})

test('minimax.callSpeech decodes hex MP3 and validates base_resp', async () => {
  const fakeMp3Hex = Buffer.from('ID3-fake-mp3').toString('hex')
  const transport = async (url, headers, body) => {
    assert.equal(url, 'https://api.minimax.cn/v1/t2a_v2')
    assert.equal(body.model, 'speech-2.8-hd')
    assert.equal(body.voice_setting.voice_id, 'female-yujie')
    return {
      statusCode: 200,
      data: {
        base_resp: { status_code: 0, status_msg: 'success' },
        extra_info: { audio_length: 2880 },
        data: { audio: fakeMp3Hex }
      }
    }
  }
  const speech = await minimax.callSpeech({ text: '还有五天，沙面岛相见。', voiceKey: 'warm_female', apiKey: 'sk-cp-test', transport })
  assert.equal(speech.audioLengthMs, 2880)
  assert.equal(speech.buffer.toString('utf8'), 'ID3-fake-mp3')
})

test('shiguangAI blocks non-members from event-scoped actions', async () => {
  const env = createMockEnv()
  const alice = uidOf('openid-alice')
  env.seed('events', 'evt-1', { title: '沙面岛相聚', memberIds: [alice], startAt: Date.now() + 5 * 86400000, endAt: Date.now() + 6 * 86400000 })
  env.setOpenId('openid-stranger')
  const handler = createHandler({ cloud: env.cloud, db: env.db })

  const res = await handler({ action: 'eventRecap', params: { eventId: 'evt-1' } })
  assert.equal(res.ok, false)
  assert.match(res.error, /不在该相聚成员中/)
})

test('shiguangAI caches moodNote, delivers to partner, and unlocks duo chemistryNote', async () => {
  const env = createMockEnv()
  const alice = uidOf('openid-alice')
  const bob = uidOf('openid-bob')
  const now = Date.UTC(2026, 11, 19, 12, 0, 0) // 2026-12-19 20:00 CST
  env.seed('users', alice, { name: '搭子A', dailyMood: '疲惫', dailyMoodDate: '2026-12-19', dailyMoodShared: true })
  env.seed('users', bob, { name: '噜妹', dailyMood: '开心', dailyMoodDate: '2026-12-19', dailyMoodShared: true })
  env.seed('events', 'evt-1', { title: '沙面岛', memberIds: [alice, bob], startAt: now + 5 * 86400000, endAt: now + 6 * 86400000 })

  let textCalls = 0
  const fakeMinimax = {
    ...minimax,
    async callText({ user }) {
      textCalls += 1
      if (user.includes('化学反应')) {
        return { text: '{"title":"电量互补局","text":"一个电量告急，一个满格发光，刚好凑成最舒服的平衡。"}' }
      }
      return { text: '{"text":"还有五天，沙面岛相见，愿你带着轻盈和小期待。","keyword":"轻盈"}' }
    }
  }
  const handler = createHandler({ cloud: env.cloud, db: env.db, minimax: fakeMinimax, now: () => now })

  // 1. First moodNote call invokes MiniMax
  const n1 = await handler({ action: 'moodNote', params: { mood: '疲惫', eventId: 'evt-1', shared: true }, timezoneOffset: -480 })
  assert.equal(n1.ok, true)
  assert.equal(n1.data.noteCode, 'NO.001')
  assert.equal(n1.data.chemistryAvailable, true)
  assert.equal(n1.data.cached, false)
  assert.equal(textCalls, 1)

  // 2. Second moodNote call hits cache (0 extra MiniMax calls)
  const n2 = await handler({ action: 'moodNote', params: { mood: '疲惫', eventId: 'evt-1', shared: true }, timezoneOffset: -480 })
  assert.equal(n2.ok, true)
  assert.equal(n2.data.cached, true)
  assert.equal(textCalls, 1)

  // 3. Alice sends moodNote to Bob; Bob sees it in inbox
  const sent = await handler({ action: 'sendMoodNote', params: { eventId: 'evt-1', text: n1.data.text, mood: '疲惫', noteCode: 'NO.001' }, timezoneOffset: -480 })
  assert.equal(sent.ok, true)
  assert.equal(sent.data.toName, '噜妹')

  env.setOpenId('openid-bob')
  const inbox = await handler({ action: 'checkInboxNote', params: { eventId: 'evt-1' }, timezoneOffset: -480 })
  assert.equal(inbox.ok, true)
  assert.equal(inbox.data.inboxNote.fromName, '搭子A')
  assert.equal(inbox.data.chemistryAvailable, true)

  // 4. Bob unlocks shared chemistryNote
  const chem = await handler({ action: 'chemistryNote', params: { eventId: 'evt-1', selfMood: '开心' }, timezoneOffset: -480 })
  assert.equal(chem.ok, true)
  assert.equal(chem.data.title, '电量互补局')
  assert.equal(textCalls, 2)
})

test('shiguangAI builds bottle album, deduplicates prepSuggest, and caches Speech 2.8 voice across members', async () => {
  const env = createMockEnv({ missingCollections: new Set(['ai_cache', 'ai_usage']) })
  const alice = uidOf('openid-alice')
  const bob = uidOf('openid-bob')
  const now = Date.UTC(2026, 11, 19, 12, 0, 0)
  env.seed('users', alice, { name: '搭子A' })
  env.seed('users', bob, { name: '噜妹' })
  env.seed('events', 'evt-2', { title: '海边周末', memberIds: [alice, bob], startAt: now + 3 * 86400000, endAt: now + 4 * 86400000 })
  env.seed('prep_items', 'p-1', { eventId: 'evt-2', title: '带胶片相机' })

  let speechCalls = 0
  const fakeMinimax = {
    ...minimax,
    async callText({ user }) {
      if (user.includes('满瓶限定纪念签')) {
        return { text: '{"title":"互相充电型搭子","text":"把想念攒成满瓶心意，海风先替你们记下。","tag":"满瓶心意"}' }
      }
      if (user.includes('challenges')) {
        return {
          text: JSON.stringify({
            items: ['带胶片相机', '薄外套防海风', '移动电源'],
            challenges: [
              { title: '木门背影杀', detail: '找一扇好看的门互拍不看镜头背影' },
              { title: '饮品盲换', detail: '各自偷偷给对方买一杯 20 元内饮品' },
              { title: '落日五秒', detail: '日落时录一句留给明年今日的话' }
            ]
          })
        }
      }
      return { text: '["轻轻拍了拍 {name}，海风吹来啦","拍拍 {name}，期待值满格","拍拍 {name}，出发倒计时","轻轻拍了拍 {name}，好心情+1"]' }
    },
    async callSpeech() {
      speechCalls += 1
      return { buffer: Buffer.from('mp3-binary'), voiceKey: 'warm_female', voiceLabel: '温柔女声', audioLengthMs: 18000, audioSize: 10 }
    }
  }
  const handler = createHandler({ cloud: env.cloud, db: env.db, minimax: fakeMinimax, now: () => now })

  // Prep suggest deduplicates existing '带胶片相机' and auto-creates missing collections
  const prep = await handler({ action: 'prepSuggest', params: { eventId: 'evt-2' } })
  assert.equal(prep.ok, true)
  assert.deepEqual(prep.data.items, ['薄外套防海风', '移动电源'])
  assert.equal(prep.data.challenges.length, 3)

  // Bottle card increments album
  const b1 = await handler({ action: 'bottleCard', params: { eventId: 'evt-2' } })
  assert.equal(b1.ok, true)
  assert.equal(b1.data.card.bottleCode, 'BOTTLE NO.01')
  const b2 = await handler({ action: 'bottleCard', params: { eventId: 'evt-2', forceNew: true } })
  assert.equal(b2.ok, true)
  assert.equal(b2.data.card.bottleCode, 'BOTTLE NO.02')
  assert.equal(b2.data.album.length, 2)

  // Speech 2.8 voice synthesized once by Alice, reused from cache by Bob!
  const v1 = await handler({ action: 'recapVoice', params: { eventId: 'evt-2', text: '十二月的海风吹过，我们把笑声收进胶片里。', voiceKey: 'warm_female' } })
  assert.equal(v1.ok, true)
  assert.equal(v1.data.cached, false)
  assert.equal(speechCalls, 1)
  assert.equal(env.uploads.length, 1)

  env.setOpenId('openid-bob')
  const v2 = await handler({ action: 'recapVoice', params: { eventId: 'evt-2', text: '十二月的海风吹过，我们把笑声收进胶片里。', voiceKey: 'warm_female' } })
  assert.equal(v2.ok, true)
  assert.equal(v2.data.cached, true)
  assert.equal(speechCalls, 1)
})

test('utils/ai.js degrades gracefully without wx.cloud and formats durations', async () => {
  aiClient.clearCache()
  assert.equal(aiClient.formatDuration(18400), '00:18')
  assert.match(aiClient.pickPatEcho('unknown', '噜妹', 1), /噜妹/)
  const res = await aiClient.callAI('moodNote', { mood: '开心' })
  assert.equal(res.ok, false)
})

test('minimax.callImage decodes image_base64 and shiguangAI bottleArt caches artwork across event members', async () => {
  const sampleB64 = Buffer.from('fake-jpeg-art-bytes').toString('base64')
  const transport = async (url, headers, body) => {
    assert.equal(url, 'https://api.minimax.cn/v1/image_generation')
    assert.equal(body.model, 'image-01')
    assert.equal(body.response_format, 'base64')
    return {
      statusCode: 200,
      data: { base_resp: { status_code: 0, status_msg: 'success' }, data: { image_base64: [sampleB64] } }
    }
  }
  const img = await minimax.callImage({ prompt: 'watercolor perfume bottle', apiKey: 'sk-test', transport })
  assert.equal(img.buffer.toString(), 'fake-jpeg-art-bytes')

  const env = createMockEnv()
  const aliceUid = uidOf('openid-alice')
  const bobUid = uidOf('openid-bob')
  env.seed('users', aliceUid, { name: '小美' })
  env.seed('users', bobUid, { name: '噜妹' })
  env.seed('events', 'evt-art', { title: '沙面岛散步', memberIds: [aliceUid, bobUid], startAt: Date.now() + 86400000 })
  let imageCalls = 0
  const handler = createHandler({
    cloud: env.cloud,
    db: env.db,
    minimax: {
      extractJson: minimax.extractJson,
      async callText() { return { text: '{"title":"满瓶风月","text":"琉璃瓶盛满微光，风从两位旅人之间经过","tag":"满瓶心意"}' } },
      async callImage() {
        imageCalls += 1
        return { buffer: Buffer.from('art-jpeg'), model: 'image-01', mimeType: 'image/jpeg', imageSize: 8 }
      }
    }
  })

  const created = await handler({ action: 'bottleCard', params: { eventId: 'evt-art' } })
  assert.equal(created.ok, true)
  const cardId = created.data.card.id

  const art1 = await handler({ action: 'bottleArt', params: { eventId: 'evt-art', cardId } })
  assert.equal(art1.ok, true)
  assert.equal(art1.data.cached, false)
  assert.match(art1.data.imageUrl, /^https:\/\/cdn\.example\.com\//)
  assert.equal(imageCalls, 1)

  // Bob opens album & requests art — reuses cached cloud storage image with 0 extra MiniMax calls!
  env.setOpenId('openid-bob')
  const art2 = await handler({ action: 'bottleArt', params: { eventId: 'evt-art', cardId } })
  assert.equal(art2.ok, true)
  assert.equal(art2.data.cached, true)
  assert.equal(imageCalls, 1)

  const album = await handler({ action: 'bottleAlbum', params: { eventId: 'evt-art' } })
  assert.equal(album.ok, true)
  assert.match(album.data.album[0].imageUrl, /^https:\/\/cdn\.example\.com\//)
})

test('minimax.callAsr builds multipart payload and shiguangAI handles multiplayer eggs, remarks, meteor wishes & group quests', async () => {
  let capturedHeaders = null
  let capturedBuf = null
  const asrRes = await minimax.callAsr({
    audioBuffer: Buffer.from('0123456789abcdef-fake-mp3'),
    filename: 'clip.mp3',
    apiKey: 'sk-test',
    transport: async (url, headers, body) => {
      assert.equal(url, 'https://api.minimax.cn/v1/speech_to_text')
      capturedHeaders = headers
      capturedBuf = body
      return { statusCode: 200, data: { text: '给大家放烟花', duration: 2.1 } }
    }
  })
  assert.equal(asrRes.text, '给大家放烟花')
  assert.match(capturedHeaders['Content-Type'], /^multipart\/form-data; boundary=/)
  assert.ok(Buffer.isBuffer(capturedBuf) && capturedBuf.toString('utf8').includes('asr-1.0'))

  // 3-person event: Alice, Bob (remarked as '噜妹'), Charlie (remarked as '阿杰')
  const env = createMockEnv()
  const aliceUid = uidOf('openid-alice')
  const bobUid = uidOf('openid-bob')
  const charlieUid = uidOf('openid-charlie')
  env.seed('users', aliceUid, { displayName: '小美' })
  env.seed('users', bobUid, { displayName: '原昵称Bob' })
  env.seed('users', charlieUid, { displayName: '原昵称Charlie' })
  env.seed('companion_links', 'link-1', { ownerId: aliceUid, peerId: bobUid, nickname: '噜妹' })
  env.seed('companion_links', 'link-2', { ownerId: aliceUid, peerId: charlieUid, nickname: '阿杰' })
  env.seed('events', 'evt-multi', { title: '迪士尼三天游', memberIds: [aliceUid, bobUid, charlieUid], startAt: Date.now() + 86400000 })

  const handler = createHandler({
    cloud: env.cloud,
    db: env.db,
    minimax: {
      extractJson: minimax.extractJson,
      async callAsr() { return { text: '给大家放个噗噗', durationSec: 1.5 } },
      async callText({ user }) {
        if (/群组盲盒/.test(user)) {
          return { text: '{"title":"拍下此刻天空","detail":"每人拍一张天空发动态","rewardText":"全员打卡成功！"}' }
        }
        return { text: '{"reply":"满屏噗噗已经埋给全员啦！","intent":"egg","eggType":"pupu","targetNames":[]}' }
      },
      async callSpeech() { return { buffer: Buffer.from('mp3'), voiceKey: 'warm_female', voiceLabel: '温柔女声', audioLengthMs: 2500, audioSize: 3 } },
      async callImage() { return { buffer: Buffer.from('jpg'), model: 'image-01', mimeType: 'image/jpeg', imageSize: 3 } }
    }
  })

  // Alice triggers group pupu -> delivered to BOTH Bob AND Charlie independently!
  const turn = await handler({
    action: 'assistantTurn',
    params: { eventId: 'evt-multi', audioBase64: Buffer.from('0123456789abcdef-mp3').toString('base64') }
  })
  assert.equal(turn.ok, true)
  assert.equal(turn.data.easterEgg.eggType, 'pupu')
  assert.equal(turn.data.easterEgg.deliveredCount, 2)
  assert.deepEqual(turn.data.easterEgg.targetNames.sort(), ['噜妹', '阿杰'].sort())

  // Bob consumes his egg -> Charlie STILL gets his own egg unconsumed!
  env.setOpenId('openid-bob')
  const bobEgg = await handler({ action: 'consumeEasterEggs', params: { eventId: 'evt-multi' } })
  assert.equal(bobEgg.ok, true)
  assert.equal(bobEgg.data.egg.eggType, 'pupu')
  const bobEgg2 = await handler({ action: 'consumeEasterEggs', params: { eventId: 'evt-multi' } })
  assert.equal(bobEgg2.data.egg, null)

  env.setOpenId('openid-charlie')
  const charlieEgg = await handler({ action: 'consumeEasterEggs', params: { eventId: 'evt-multi' } })
  assert.equal(charlieEgg.ok, true)
  assert.equal(charlieEgg.data.egg.eggType, 'pupu')

  // Alice specifically targets '噜妹' with pupu -> ONLY Bob receives it!
  env.setOpenId('openid-alice')
  const pupuTurn = await handler({ action: 'assistantTurn', params: { eventId: 'evt-multi', text: '偷偷给噜妹放个噗噗', enableVoice: false } })
  assert.equal(pupuTurn.ok, true)
  assert.equal(pupuTurn.data.easterEgg.eggType, 'pupu')
  assert.equal(pupuTurn.data.easterEgg.deliveredCount, 1)
  assert.deepEqual(pupuTurn.data.easterEgg.targetNames, ['噜妹'])

  // Meteor wish & Daily group quest shared check-ins
  const wish = await handler({ action: 'submitMeteorWish', params: { eventId: 'evt-multi', text: '希望迪士尼当天晴天！' } })
  assert.equal(wish.ok, true)
  assert.equal(wish.data.wishes.length, 1)

  const q1 = await handler({ action: 'drawGroupQuest', params: { eventId: 'evt-multi' } })
  assert.equal(q1.ok, true)
  assert.equal(q1.data.quest.title, '拍下此刻天空')
  const c1 = await handler({ action: 'completeGroupQuest', params: { eventId: 'evt-multi' } })
  assert.equal(c1.ok, true)
  assert.equal(c1.data.quest.completedCount, 1)
  assert.equal(c1.data.quest.mineCompleted, true)
})

test('dailyGreetingCard, sendGreetingCard, getGreetingBox, and openGreetingCard work as text-only postcards with once-only persistence', async () => {
  const env = createMockEnv()
  const aliceUid = uidOf('openid-alice')
  const bobUid = uidOf('openid-bob')
  env.seed('users', aliceUid, { displayName: 'Alice' })
  env.seed('users', bobUid, { displayName: 'Bob' })
  env.seed('companion_links', 'link-ab', { ownerId: bobUid, peerId: aliceUid, nickname: '小爱备注' })
  env.seed('events', 'evt-card', { title: '圣诞迪士尼', memberIds: [aliceUid, bobUid], startAt: Date.now() + 86400000 })

  let imageCalls = 0
  const postcardHandler = createHandler({
    cloud: env.cloud,
    db: env.db,
    minimax: {
      extractJson: minimax.extractJson,
      async callText() {
        return { text: '{"title":"星河寄语","text":"愿这一程的晚风与烟火，都替我提前抱抱你。","tag":"明信片"}' }
      },
      async callImage() {
        imageCalls += 1
        throw new Error('callImage should never be called for text-only postcards')
      }
    }
  })

  const gen = await postcardHandler({ action: 'dailyGreetingCard', params: { eventId: 'evt-card', skin: 'disney', day: '2026-12-19' } })
  assert.equal(gen.ok, true)
  assert.equal(imageCalls, 0)
  assert.equal(gen.data.card.title, '星河寄语')
  assert.equal(gen.data.card.artSource, 'text')
  assert.equal(gen.data.card.imageUrl, undefined)
  assert.equal(gen.data.card.imageFileID, undefined)

  // Alice sends today's text-only postcard to Bob
  const sent = await postcardHandler({
    action: 'sendGreetingCard',
    params: {
      eventId: 'evt-card',
      toUserId: bobUid,
      cardId: gen.data.card.id,
      title: gen.data.card.title,
      text: gen.data.card.text,
      tag: gen.data.card.tag,
      day: '2026-12-19'
    }
  })
  assert.equal(sent.ok, true)
  assert.equal(sent.data.card.toUserId, bobUid)
  assert.equal(sent.data.card.artSource, 'text')
  assert.equal(sent.data.card.imageFileID, undefined)

  // Bob opens Home -> gets unopened postcard with remark-first sender name and no image fields
  env.setOpenId('openid-bob')
  const box = await postcardHandler({ action: 'getGreetingBox', params: { eventId: 'evt-card' } })
  assert.equal(box.ok, true)
  assert.equal(box.data.unopened.length, 1)
  assert.equal(box.data.received.length, 1)
  assert.equal(box.data.unopened[0].fromName, '小爱备注')
  assert.equal(box.data.unopened[0].imageUrl, undefined)

  // Bob receives the postcard once -> openedAt persisted (cleanly without reserved _id/_openid) and moves out of unopened
  const opened = await postcardHandler({ action: 'openGreetingCard', params: { cardId: box.data.unopened[0].id } })
  assert.equal(opened.ok, true)
  assert.ok(opened.data.openedAt > 0)

  const boxAfter = await postcardHandler({ action: 'getGreetingBox', params: { eventId: 'evt-card' } })
  assert.equal(boxAfter.data.unopened.length, 0)
  assert.equal(boxAfter.data.received.length, 1)
})

test('shiguangAI warmup preheats context with zero quota cost and Fast-Path skips LLM for eggs/skins/quests', async () => {
  const env = createMockEnv()
  const aliceUid = uidOf('openid-alice')
  const bobUid = uidOf('openid-bob')
  env.seed('users', aliceUid, { displayName: '小美' })
  env.seed('users', bobUid, { displayName: 'Bob' })
  env.seed('companion_links', 'lk-1', { ownerId: aliceUid, peerId: bobUid, nickname: '噜妹' })
  env.seed('events', 'evt-fast', { title: '海边周末', memberIds: [aliceUid, bobUid], startAt: Date.now() + 86400000 })

  let textCalls = 0
  let preconnectCalls = 0
  const handler = createHandler({
    cloud: env.cloud,
    db: env.db,
    minimax: {
      extractJson: minimax.extractJson,
      async preconnect() { preconnectCalls += 1; return true },
      async callText() { textCalls += 1; return { text: '{"reply":"大家都在期待海边周末呢！","intent":"chat"}' } },
      async callImage() { return { buffer: Buffer.from('ghibli-jpg'), model: 'image-01', mimeType: 'image/jpeg', imageSize: 10 } }
    }
  })

  // 1) Warmup preheats context + TLS with zero LLM calls and zero quota bump
  const warm = await handler({ action: 'warmup', params: { eventId: 'evt-fast' } })
  assert.equal(warm.ok, true)
  assert.equal(warm.data.warm, true)
  assert.equal(warm.data.cached, true)
  assert.equal(preconnectCalls, 1)
  assert.equal(textCalls, 0)

  // 2) Deterministic pupu/meteor egg command skips LLM completely (textCalls stays 0!)
  const egg = await handler({ action: 'assistantTurn', params: { eventId: 'evt-fast', text: '噗噗' } })
  assert.equal(egg.ok, true)
  assert.equal(egg.data.fastPath, true)
  assert.equal(egg.data.easterEgg.eggType, 'pupu')
  assert.deepEqual(egg.data.easterEgg.targetNames, ['噜妹'])
  assert.equal(textCalls, 0)

  // 2b) Removed fireworks/meteor/hug/drawArt commands never trigger removed effects
  const noFireworks = await handler({ action: 'assistantTurn', params: { eventId: 'evt-fast', text: '放烟花' } })
  assert.equal(noFireworks.ok, true)
  assert.equal(noFireworks.data.easterEgg, null)
  assert.equal(noFireworks.data.artwork, null)
  const noMeteor = await handler({ action: 'assistantTurn', params: { eventId: 'evt-fast', text: '下流星雨' } })
  assert.equal(noMeteor.ok, true)
  assert.equal(noMeteor.data.easterEgg, null)

  // 3) Free-form chat still invokes LLM cleanly using warmed context
  const chat = await handler({ action: 'assistantTurn', params: { eventId: 'evt-fast', text: '大家今天状态怎么样？' } })
  assert.equal(chat.ok, true)
  assert.equal(textCalls, 3)
  assert.match(chat.data.reply, /海边周末/)
})

test('new AI styles follow 色彩规范.md (no green hex values introduced)', () => {
  const files = ['pages/home/index.wxss', 'pages/event/index.wxss', 'pages/memories/index.wxss']
  for (const rel of files) {
    const css = fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8')
    const aiPart = css.slice(css.indexOf('/* AI '))
    assert.ok(aiPart.length > 100, `AI styles missing in ${rel}`)
    assert.doesNotMatch(aiPart, /#[0-9a-fA-F]{3,8}/, `AI styles in ${rel} should use semantic CSS variables instead of raw hex`)
  }
  const postcardCss = fs.readFileSync(path.resolve(__dirname, '..', 'components/greeting-envelope/index.wxss'), 'utf8')
  assert.doesNotMatch(postcardCss, /#[0-9a-fA-F]{3,8}/, '明信片组件样式应使用语义 CSS 变量而非硬编码十六进制色')
})
