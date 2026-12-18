const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const egg = require('../utils/egg-physics')

function read(rel) {
  return fs.readFileSync(path.join(__dirname, rel), 'utf8')
}

test('egg-physics: Disney fireworks launch 12 multi-act shells with trails, shockwaves & sky flashes', () => {
  const world = egg.createEggWorld('fireworks', { seed: 3 })
  const shells = world.particles.filter(p => p.kind === 'shell')
  assert.equal(shells.length, 12, 'should choreograph 12 Disney shells across 4 acts')
  const firstShell = shells[0]
  const startY = firstShell.y

  for (let i = 0; i < 12; i += 1) egg.stepEggWorld(world)
  assert.ok(firstShell.y < startY - 250, 'firework shell should launch upward smoothly')
  assert.ok(firstShell.trail.length >= 4, 'shell should record glowing comet trail history')

  for (let i = 0; i < 35; i += 1) egg.stepEggWorld(world)
  const activeSparks = world.particles.filter(p => p.kind === 'spark' && p.opacity > 0)
  assert.ok(activeSparks.length >= 24, 'burst sparks should illuminate with luminous trails after apex')
  assert.ok(activeSparks.some(s => s.trail.length >= 4), 'sparks should retain comet trails for Canvas 2D rendering')
  assert.ok(world.flashes.length > 0 || world.particles.some(p => p.kind === 'ring' && p.opacity > 0), 'burst should create sky flash / shockwave ring')
})

test('egg-physics: comic pupu erupts with fart clouds, blast rings & stink waves; meteor spawns stardust; hug converges up to 8 members', () => {
  const pupu = egg.createEggWorld('pupu', { seed: 7 })
  const clouds = pupu.particles.filter(p => p.kind === 'cloud')
  const blastRings = pupu.particles.filter(p => p.kind === 'blastRing')
  const stinkWaves = pupu.particles.filter(p => p.kind === 'stinkWave')
  const swirls = pupu.particles.filter(p => p.kind === 'swirl')
  assert.ok(clouds.length >= 36, 'pupu should fill screen with 36+ cartoon fart clouds')
  assert.ok(blastRings.length >= 6 && stinkWaves.length >= 20 && swirls.length >= 12, 'pupu should include blast rings, wavy stink lines & gas swirls')
  for (let i = 0; i < 45; i += 1) egg.stepEggWorld(pupu)
  assert.ok(clouds.some(p => p.opacity > 0.5 && p.scale > 0.8), 'fart clouds should expand visibly with jelly wobble')

  const meteor = egg.createEggWorld('meteor', { seed: 11 })
  assert.ok(meteor.particles.length >= 30, 'epic meteor shower should spawn 30+ layered meteors')
  for (let i = 0; i < 45; i += 1) egg.stepEggWorld(meteor)
  assert.ok(meteor.particles.some(p => p.opacity > 0.4), 'meteors should streak visibly across night sky')
  assert.ok(meteor.dust.length > 0, 'hero & mid meteors should shed glowing stardust wakes')

  const members = Array.from({ length: 6 }, (_, i) => ({ id: `u${i}`, name: `好友${i + 1}`, initial: `${i + 1}` }))
  const hug = egg.createEggWorld('hug', { members, seed: 5 })
  assert.equal(hug.particles.length, 6)
  const initialDist = Math.hypot(hug.particles[0].x - egg.W / 2, hug.particles[0].y - egg.H * 0.44)
  for (let i = 0; i < 65; i += 1) egg.stepEggWorld(hug)
  const finalDist = Math.hypot(hug.particles[0].x - egg.W / 2, hug.particles[0].y - egg.H * 0.44)
  assert.ok(finalDist < initialDist * 0.5, 'all 6 member avatars should converge toward center huddle')
})

test('ai-assistant drawer & easter-egg stage enforce compact height, solid background, effect suspend/resume & zero green', () => {
  const aiCss = read('../components/ai-assistant/index.wxss')
  const aiJs = read('../components/ai-assistant/index.js')
  const tabJs = read('../custom-tab-bar/index.js')
  const tabWxml = read('../custom-tab-bar/index.wxml')
  const stageWxml = read('../components/easter-egg-stage/index.wxml')
  const stageJs = read('../components/easter-egg-stage/index.js')

  assert.match(aiCss, /height:\s*56vh/, 'AI drawer should open compact at 56vh')
  assert.match(aiCss, /background-color:\s*var\(--color-card,\s*#FFFFFF\)/, 'AI drawer must guarantee solid opaque background fallback')
  assert.match(aiJs, /suspendForEffect\(/)
  assert.match(aiJs, /resumeAfterEffect\(/)
  assert.match(tabWxml, /bind:done="onEggStageDone"/)
  assert.match(tabJs, /resumeAfterEffect/)
  assert.match(stageWxml, /<canvas[^>]+type="2d"/)
  assert.match(stageJs, /drawDisneyCastle/)

  // Verify zero green hex in easter-egg stage & AI assistant styles
  const hexes = [...(stageJs + aiCss).matchAll(/#([0-9a-fA-F]{6})\b/g)].map(m => m[1])
  for (const hex of hexes) {
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    const isGreenish = g > r + 18 && g > b + 18
    assert.equal(isGreenish, false, `Forbidden green tone detected: #${hex}`)
  }
})
