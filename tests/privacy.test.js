const test = require('node:test')
const assert = require('node:assert/strict')
const privacy = require('../utils/privacy')

test('privacy authorization continues only after agreement and remains compatible with older base libraries', async () => {
  global.wx = { requirePrivacyAuthorize: options => options.success() }
  assert.equal(await privacy.requirePrivacyAuthorization(), true)
  global.wx = { requirePrivacyAuthorize: options => options.fail({ errMsg: 'cancel' }) }
  assert.equal(await privacy.requirePrivacyAuthorization(), false)
  global.wx = {}
  assert.equal(await privacy.requirePrivacyAuthorization(), true)
})

test('privacy event opens the configured contract and resolves explicit agreement or rejection', async () => {
  let handler
  let contractOpened = false
  let modalCount = 0
  global.App = definition => { global.appDefinition = definition }
  global.wx = {
    getStorageSync() { return {} },
    onNeedPrivacyAuthorization(callback) { handler = callback },
    openPrivacyContract({ success }) { contractOpened = true; success() },
    showModal(options) {
      modalCount += 1
      if (modalCount === 1) options.success({ confirm: true })
      else options.success({ confirm: false })
    }
  }
  global.appDefinition = null
  require('../app')
  global.appDefinition.onLaunch()
  let response
  handler(value => { response = value })
  assert.equal(contractOpened, true)
  assert.deepEqual(response, { event: 'disagree' })
})
