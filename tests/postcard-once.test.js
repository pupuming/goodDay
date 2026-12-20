const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

function loadPostcardHarness() {
  const storage = new Map()
  const openCalls = []
  let capturedPage = null
  let capturedComponent = null
  let activePage = null

  global.wx = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, val) => storage.set(key, val),
    removeStorageSync: key => storage.delete(key),
    showToast() {},
    cloud: {
      async callFunction({ data }) {
        if (data?.action === 'openGreetingCard') {
          openCalls.push(data.params.cardId)
          return { result: { ok: true, data: { openedAt: Date.now() } } }
        }
        return { result: { ok: true, data: {} } }
      }
    }
  }
  global.getCurrentPages = () => (activePage ? [activePage] : [])
  global.getApp = () => ({ globalData: {} })
  global.Page = def => { capturedPage = def }
  global.Component = def => { capturedComponent = def }

  const homePath = require.resolve('../pages/home/index.js')
  const compPath = require.resolve('../components/greeting-envelope/index.js')
  const aiPath = require.resolve('../utils/ai.js')
  delete require.cache[homePath]
  delete require.cache[compPath]
  delete require.cache[aiPath]

  const ai = require(aiPath)
  require(compPath)
  require(homePath)

  function createCompInstance(onOpened) {
    const inst = {
      data: JSON.parse(JSON.stringify(capturedComponent.data)),
      setData(patch) { Object.assign(this.data, patch) },
      triggerEvent(name, detail) {
        if (name === 'opened' && onOpened) onOpened({ detail })
      },
      ...capturedComponent.methods
    }
    return inst
  }

  function createPageInstance(userId) {
    const shownCards = []
    let comp
    const page = {
      ...capturedPage,
      data: {
        ...JSON.parse(JSON.stringify(capturedPage.data)),
        currentUserId: userId,
        event: { id: 'evt-1' }
      },
      setData(patch) { Object.assign(this.data, patch) },
      getTabBar() { return { setCovered() {} } },
      selectComponent(selector) {
        if (selector === '#greeting-envelope') return comp
        return null
      }
    }
    comp = createCompInstance(evt => page.onEnvelopeOpened(evt))
    const rawShow = comp.show.bind(comp)
    comp.show = card => {
      shownCards.push(card)
      rawShow(card)
    }
    activePage = page
    return { page, comp, shownCards }
  }

  return { ai, storage, openCalls, createPageInstance }
}

test('postcard auto-display fires strictly once per received card across cold launches', async () => {
  const { ai, openCalls, createPageInstance } = loadPostcardHarness()
  const card1 = { id: 'pc-1', fromUserId: 'alice', fromName: '小爱', toUserId: 'bob', title: '晚风来信', text: '今天风很轻，想起你了。', tag: '明信片', day: '2026-12-20', openedAt: 0 }
  const card2 = { id: 'pc-2', fromUserId: 'alice', fromName: '小爱', toUserId: 'bob', title: '晴日寄语', text: '下周见呀。', tag: '明信片', day: '2026-12-21', openedAt: 0 }

  let serverCards = [card1]
  ai.getGreetingBox = async () => ({
    ok: true,
    data: {
      received: serverCards,
      unopened: serverCards.filter(c => !c.openedAt)
    }
  })

  // Launch 1: Bob opens Home -> receives pc-1 once
  const launch1 = createPageInstance('bob')
  await launch1.page.refreshGreetingBox('evt-1', true)
  await new Promise(resolve => setTimeout(resolve, 420))
  assert.equal(launch1.shownCards.length, 1)
  assert.equal(launch1.shownCards[0].id, 'pc-1')
  assert.equal(launch1.shownCards[0].displayImage, undefined)
  assert.equal(launch1.page.data.unopenedCards.length, 0)
  assert.deepEqual(openCalls, ['pc-1'])

  // Launch 2: Fresh cold start, EVEN IF backend still returned pc-1 unopened -> must NOT auto-show again
  const launch2 = createPageInstance('bob')
  await launch2.page.refreshGreetingBox('evt-1', true)
  await new Promise(resolve => setTimeout(resolve, 420))
  assert.equal(launch2.shownCards.length, 0)
  assert.equal(launch2.page.data.unopenedCards.length, 0)
  assert.equal(launch2.page.data.receivedCards.length, 1)

  // Launch 3: A brand new postcard pc-2 arrives -> shows pc-2 once
  serverCards = [card2, { ...card1, openedAt: 1700000000000 }]
  const launch3 = createPageInstance('bob')
  await launch3.page.refreshGreetingBox('evt-1', true)
  await new Promise(resolve => setTimeout(resolve, 420))
  assert.equal(launch3.shownCards.length, 1)
  assert.equal(launch3.shownCards[0].id, 'pc-2')

  // Launch 4: Reopen app -> pc-2 is not shown again
  const launch4 = createPageInstance('bob')
  await launch4.page.refreshGreetingBox('evt-1', true)
  await new Promise(resolve => setTimeout(resolve, 420))
  assert.equal(launch4.shownCards.length, 0)
})
