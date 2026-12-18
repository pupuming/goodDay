const test = require('node:test')
const assert = require('node:assert/strict')
const engine = require('../utils/theme-particles-physics')

test('theme-particles-physics simulates christmas snow, disney bubbles/stars, and birthday confetti/balloons', () => {
  const empty = engine.createParticleWorld('default')
  assert.equal(empty.items.length, 0)
  assert.equal(engine.stepParticles(empty), false)

  // Christmas: snow falls downward & shifts right under positive gyroscope wind
  const xmas = engine.createParticleWorld('christmas', 5)
  assert.equal(xmas.items.length, 22)
  const beforeY = xmas.items[0].y
  engine.setWind(xmas, 45)
  for (let i = 0; i < 15; i += 1) engine.stepParticles(xmas)
  assert.ok(xmas.items[0].y !== beforeY, 'snow should continuously move')

  // Disney: contains rising magic bubbles & diagonal shooting comets
  const dis = engine.createParticleWorld('disney', 9)
  const bubble = dis.items.find(p => p.kind === 'magic-bubble')
  const comet = dis.items.find(p => p.kind === 'shooting-star')
  assert.ok(bubble && bubble.vy < 0, 'disney magic bubbles should float upward')
  assert.ok(comet && comet.vx > 0 && comet.vy > 0, 'disney shooting stars should streak diagonally')
  for (let i = 0; i < 20; i += 1) engine.stepParticles(dis)
  assert.ok(dis.tick === 20)

  // Birthday: tumbling confetti falls downward while balloons rise upward
  const bday = engine.createParticleWorld('birthday', 13)
  const confetti = bday.items.find(p => p.kind === 'confetti')
  const balloon = bday.items.find(p => p.kind === 'balloon')
  assert.ok(confetti && confetti.vy > 0)
  assert.ok(balloon && balloon.vy < 0)
  for (let i = 0; i < 20; i += 1) engine.stepParticles(bday)
  assert.ok(confetti.scaleX >= 0.3 && confetti.scaleX <= 1)
})
