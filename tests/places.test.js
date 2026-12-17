const test = require('node:test')
const assert = require('node:assert/strict')
const { chooseEventPlace, samePlace } = require('../utils/places')

function mockMap(response, failure) {
  const calls = { toast: [], modals: [] }
  global.wx = {
    chooseLocation(options) {
      const { success, fail, complete, ...center } = options
      calls.center = center
      if (failure) fail(failure)
      else success(response)
      complete()
    },
    showToast({ title }) { calls.toast.push(title) },
    showModal(options) { calls.modals.push(options) },
    openSetting() { calls.openedSettings = true }
  }
  return calls
}

test('map selection saves a real location and opens again at the saved coordinates', async () => {
  const result = { name: '  大熊猫繁育研究基地  ', address: '成都市成华区熊猫大道1375号', latitude: 30.7325, longitude: 104.1442 }
  const calls = mockMap(result)
  let chosen
  await chooseEventPlace(null, place => { chosen = place }, () => {})
  assert.deepEqual(calls.center, {})
  assert.deepEqual(chosen, { ...result, name: result.name.trim(), id: 'map-30.732500,104.144200-大熊猫繁育研究基地', type: '地点' })
  const saved = { ...chosen, id: 'existing-stop' }
  await chooseEventPlace(saved, place => { chosen = place }, () => {})
  assert.deepEqual(calls.center, { latitude: result.latitude, longitude: result.longitude })
  assert.equal(chosen.id, saved.id)
  assert.ok(samePlace(saved, { ...chosen, id: 'another-id', latitude: result.latitude + 0.000001 }))
  assert.equal(samePlace(saved, { ...chosen, id: 'another-id', latitude: 31.72 }), false)
})

test('clear city selections remain areas for the memory map', async () => {
  mockMap({ name: '成都市', address: '四川省成都市', latitude: 30.5728, longitude: 104.0668 })
  await chooseEventPlace(null, place => assert.equal(place.type, '区域'), () => {})
})

test('cancelling map selection keeps the draft and releases the picker guard', async () => {
  const calls = mockMap(null, { errMsg: 'chooseLocation:fail cancel' })
  let closed = false
  await chooseEventPlace(null, () => assert.fail('a cancelled location must not overwrite the draft'), () => { closed = true })
  assert.equal(closed, true)
  assert.deepEqual(calls.toast, [])
  assert.deepEqual(calls.modals, [])
})

test('denied location permission offers settings and invalid coordinates cannot update the draft', async () => {
  const denied = mockMap(null, { errMsg: 'chooseLocation:fail auth deny' })
  await chooseEventPlace(null, () => assert.fail('location was not selected'), () => {})
  denied.modals[0].success({ confirm: true })
  assert.equal(denied.openedSettings, true)
  const invalid = mockMap({ name: '损坏的数据', latitude: 999, longitude: 104 })
  await chooseEventPlace(null, () => assert.fail('invalid location was accepted'), () => {})
  assert.equal(invalid.toast.length, 1)
})
