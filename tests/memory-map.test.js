const test = require('node:test')
const assert = require('node:assert/strict')
const { buildMemoryEvents, defaultSelectedEvent, eventMapNote, toMapOverlays } = require('../utils/memory-map')

const now = 200
const point = (name, latitude, longitude, order) => ({ name, latitude, longitude, order })
const location = ({ latitude, longitude }) => ({ latitude, longitude })
const userEvent = (id, endAt, details) => ({ id, title: id, memberIds: ['me'], startAt: 50, endAt, ...details })

test('map overview includes both statuses and each route follows only its own card order', () => {
  const past = [point('终点', 39, 105, 1), point('起点', 40, 100, 0)]
  const upcoming = [point('第一站', 31, 120), point('第二站', 32, 121)]
  const cards = buildMemoryEvents([
    userEvent('pending', 300, { stops: upcoming }),
    userEvent('complete', 200, { stops: past }),
    userEvent('private', 199, { memberIds: ['other'], stops: past })
  ], 'me', now)
  const map = toMapOverlays(cards)

  assert.deepEqual(cards.map(card => card.id), ['pending', 'complete'])
  assert.equal(defaultSelectedEvent(cards), 'complete')
  assert.deepEqual(cards.map(card => card.placesLabel), ['第一站 → 第二站', '起点 → 终点'])
  assert.deepEqual(map.polylines.map(route => [route.dottedLine, route.points]), [
    [true, upcoming.map(location)], [false, [location(past[1]), location(past[0])]]
  ])
  assert.deepEqual(map.pointsByEvent, { pending: upcoming.map(location), complete: [location(past[1]), location(past[0])] })
  assert.deepEqual(Object.values(map.eventForMarker), ['pending', 'pending', 'complete', 'complete'])
  assert.match(map.markers[0].callout.content, /待完成/)
  assert.match(map.markers[2].callout.content, /已完成/)
})

test('city choices draw area coverage with a clickable label and no visible point or route', () => {
  const city = { ...point('杭州市', 30.2741, 120.1551), type: '城市' }
  const [card] = buildMemoryEvents([userEvent('city', 300, { location: city, stops: [city] })], 'me', now)
  const map = toMapOverlays([card])

  assert.deepEqual(card.places, [])
  assert.deepEqual(map.circles.map(location), [location(city)])
  assert.equal(map.markers.length, 1)
  assert.match(map.markers[0].iconPath, /region-label\.png$/)
  assert.equal(map.eventForMarker[map.markers[0].id], 'city')
  assert.deepEqual(map.polylines, [])
  assert.ok(map.pointsByEvent.city[0].latitude < city.latitude)
  assert.ok(map.pointsByEvent.city[1].latitude > city.latitude)
  assert.match(eventMapNote(card), /范围为示意/)
})

test('missing coordinates remain written on event cards and do not create map points or invented legs', () => {
  const cards = buildMemoryEvents([
    userEvent('partial', 200, { stops: [point('甲', 30, 100), { name: '乙' }, point('丙', 31, 101)] }),
    userEvent('unmapped', 300, { stops: [{ name: '某车站' }] })
  ], 'me', now)
  const map = toMapOverlays(cards)

  assert.equal(cards[0].placesLabel, '甲 → 乙 → 丙')
  assert.equal(cards[1].placesLabel, '某车站')
  assert.match(eventMapNote(cards[0]), /部分地点/)
  assert.match(eventMapNote(cards[1]), /暂无坐标/)
  assert.deepEqual(map.pointsByEvent.unmapped, [])
  assert.equal(map.markers.length, 2)
  assert.deepEqual(map.polylines, [])
})

test('each completed event gets only its own visible review text and dynamic photos', () => {
  const moment = (id, phaseAtCreation, text, image, createdAt, deletedAt) => ({
    id, phaseAtCreation, text, images: [image], createdAt, deletedAt, authorName: '成员'
  })
  const during = moment('during', 'during', '相聚中', 'during.jpg', 80)
  const reflection = moment('reflection', 'after', '真实回顾', 'after.jpg', 100)
  const photoOnly = moment('photo', 'after', '  ', 'photo.jpg', 120)
  const deleted = moment('deleted', 'after', '已删除', 'deleted.jpg', 140, 150)
  const [past, anotherPast, pending] = buildMemoryEvents([
    userEvent('past', 90, { moments: [during, reflection, photoOnly, deleted] }),
    userEvent('another', 90, { moments: [moment('another', 'during', '另一场相聚', 'other.jpg', 80)] }),
    userEvent('pending', 300, { moments: [reflection] })
  ], 'me', now)

  assert.deepEqual(past.reflection, { text: '真实回顾', authorName: '成员' })
  assert.deepEqual(past.photos.map(photo => photo.src), ['photo.jpg', 'after.jpg', 'during.jpg'])
  assert.equal(anotherPast.reflection, null)
  assert.deepEqual(anotherPast.photos.map(photo => photo.src), ['other.jpg'])
  assert.equal(pending.reflection, null)
  assert.deepEqual(pending.photos, [])
})
