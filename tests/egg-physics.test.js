const test = require('node:test')
const assert = require('node:assert/strict')
const egg = require('../utils/egg-physics')

test('egg-physics: fireworks shells rise then burst into gravity-drooping sparks', () => {
  const world = egg.createEggWorld('fireworks', { seed: 3 })
  const firstShell = world.particles.find(p => p.kind === 'shell')
  const startY = firstShell.y
  for (let i = 0; i < 10; i += 1) egg.stepEggWorld(world)
  assert.ok(firstShell.y < startY - 200, 'firework shell should launch upward')

  for (let i = 0; i < 25; i += 1) egg.stepEggWorld(world)
  const activeSparks = world.particles.filter(p => p.kind === 'spark' && p.opacity > 0)
  assert.ok(activeSparks.length >= 10, 'burst sparks should illuminate after shell apex')
})

test('egg-physics: pupu fills screen with 28 bouncy clouds, meteor streaks, and hug converges up to 8 members', () => {
  const pupu = egg.createEggWorld('pupu', { seed: 7 })
  assert.equal(pupu.particles.length, 28)
  for (let i = 0; i < 30; i += 1) egg.stepEggWorld(pupu)
  assert.ok(pupu.particles.some(p => p.opacity > 0.5 && p.scale > 0.8))

  const meteor = egg.createEggWorld('meteor', { seed: 11 })
  assert.equal(meteor.particles.length, 14)
  for (let i = 0; i < 20; i += 1) egg.stepEggWorld(meteor)
  assert.ok(meteor.particles.some(p => p.opacity > 0.4))

  const members = Array.from({ length: 6 }, (_, i) => ({ id: `u${i}`, name: `好友${i + 1}`, initial: `${i + 1}` }))
  const hug = egg.createEggWorld('hug', { members, seed: 5 })
  assert.equal(hug.particles.length, 6)
  const initialDist = Math.hypot(hug.particles[0].x - egg.W / 2, hug.particles[0].y - egg.H * 0.44)
  for (let i = 0; i < 35; i += 1) egg.stepEggWorld(hug)
  const finalDist = Math.hypot(hug.particles[0].x - egg.W / 2, hug.particles[0].y - egg.H * 0.44)
  assert.ok(finalDist < initialDist * 0.5, 'all 6 member avatars should converge toward center huddle')
})
