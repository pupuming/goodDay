// Aerodynamic romantic heart-petal rain physics engine (normalized 750 x 1860 rpx tall full-screen viewport)
const W = 750
const H = 1860
const TONES = 5

function seeded(n) {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

function createRainWorld({ originX = 565, originY = 250, burstCount = 12, petalCount = 26, moteCount = 14, durationTicks = 0, seed = 1 } = {}) {
  const particles = []
  let idx = 0
  const extended = durationTicks > 200
  const maxDelay = extended ? Math.max(120, Math.round(durationTicks * 0.56)) : 44
  const baseLife = extended ? 168 : 96
  const lifeSpread = extended ? 52 : 28

  // Phase 1: Fountain burst erupting organically from the crystal bottle mouth
  for (let i = 0; i < burstCount; i += 1) {
    const r1 = seeded(seed * 17 + i * 3 + 1)
    const r2 = seeded(seed * 23 + i * 5 + 2)
    const r3 = seeded(seed * 31 + i * 7 + 3)
    const spreadAngle = (-148 + (i / Math.max(1, burstCount - 1)) * 116 + (r1 - 0.5) * 16) * (Math.PI / 180)
    const launchSpeed = 17 + r2 * 14
    const depth = i % 3 === 0 ? 2 : 1
    const size = depth === 2 ? Math.round(44 + r3 * 12) : Math.round(28 + r3 * 11)
    particles.push({
      id: `rb-${seed}-${idx++}`,
      kind: 'heart',
      phase: 'burst',
      depth,
      tone: i % TONES,
      x: originX + (r1 - 0.5) * 34,
      y: originY + (r2 - 0.5) * 18,
      vx: Math.cos(spreadAngle) * launchSpeed,
      vy: Math.sin(spreadAngle) * launchSpeed - 3,
      size,
      gravity: depth === 2 ? 0.56 : 0.44,
      termVy: depth === 2 ? 12.2 : 9.0,
      drag: 0.964,
      flutterAmp: 0.52 + r1 * 0.44,
      flutterFreq: 0.075 + r2 * 0.048,
      flutterPhase: r3 * Math.PI * 2,
      flipPhase: r1 * Math.PI * 2,
      flipSpeed: 0.055 + r2 * 0.045,
      angle: 0,
      scaleX: 1,
      baseOpacity: depth === 2 ? 0.80 : 0.94,
      opacity: 0,
      delay: Math.floor(i * (extended ? 1.8 : 1.1)),
      age: 0,
      maxAge: (extended ? 176 : 92) + Math.floor(r3 * (extended ? 44 : 22))
    })
  }

  // Phase 2: Atmospheric 3-depth falling-leaf heart petals sweeping across full screen to bottom
  for (let i = 0; i < petalCount; i += 1) {
    const r1 = seeded(seed * 41 + i * 11 + 4)
    const r2 = seeded(seed * 47 + i * 13 + 5)
    const r3 = seeded(seed * 53 + i * 17 + 6)
    const farLimit = Math.round(petalCount * 0.375)
    const midLimit = Math.round(petalCount * 0.84)
    const depth = i < farLimit ? 0 : i < midLimit ? 1 : 2
    const size = depth === 0 ? Math.round(18 + r1 * 8) : depth === 1 ? Math.round(28 + r1 * 11) : Math.round(46 + r1 * 12)
    const termVy = depth === 0 ? (5.8 + r2 * 1.6) : depth === 1 ? (8.8 + r2 * 2.2) : (12.2 + r2 * 2.6)
    particles.push({
      id: `rp-${seed}-${idx++}`,
      kind: 'heart',
      phase: 'rain',
      depth,
      tone: (i + Math.floor(r3 * 3)) % TONES,
      x: 18 + r1 * (W - 36),
      y: -36 - r2 * 120,
      vx: (r3 - 0.5) * 2.6,
      vy: termVy * 0.58,
      size,
      gravity: depth === 0 ? 0.24 : depth === 1 ? 0.36 : 0.48,
      termVy,
      drag: 0.978,
      flutterAmp: depth === 0 ? 0.36 : depth === 1 ? 0.66 : 0.48,
      flutterFreq: 0.062 + r2 * 0.052,
      flutterPhase: r3 * Math.PI * 2,
      flipPhase: r1 * Math.PI * 2,
      flipSpeed: 0.045 + r2 * 0.048,
      angle: 0,
      scaleX: 1,
      baseOpacity: depth === 0 ? (0.44 + r3 * 0.16) : depth === 1 ? (0.84 + r3 * 0.14) : (0.60 + r3 * 0.16),
      opacity: 0,
      delay: Math.floor(4 + r2 * maxDelay),
      age: 0,
      maxAge: baseLife + Math.floor(r1 * lifeSpread)
    })
  }

  // Phase 3: Shimmering rose-champagne fairy dust motes drifting across the entire screen
  for (let i = 0; i < moteCount; i += 1) {
    const r1 = seeded(seed * 61 + i * 19 + 7)
    const r2 = seeded(seed * 67 + i * 23 + 8)
    const r3 = seeded(seed * 71 + i * 29 + 9)
    particles.push({
      id: `rm-${seed}-${idx++}`,
      kind: 'mote',
      phase: 'rain',
      depth: 0,
      tone: i % 2,
      x: 24 + r1 * (W - 48),
      y: 60 + r2 * (H * 0.72),
      vx: (r3 - 0.5) * 1.5,
      vy: 1.6 + r1 * 2.2,
      size: Math.round(8 + r2 * 8),
      gravity: 0.06,
      termVy: 3.2 + r1 * 1.6,
      drag: 0.985,
      flutterAmp: 0.26,
      flutterFreq: 0.05 + r2 * 0.04,
      flutterPhase: r3 * Math.PI * 2,
      flipPhase: r1 * Math.PI * 2,
      flipSpeed: 0.11 + r3 * 0.06,
      angle: 0,
      scaleX: 1,
      baseOpacity: 0.65 + r2 * 0.3,
      opacity: 0,
      delay: Math.floor(r1 * (extended ? Math.round(maxDelay * 0.85) : 30)),
      age: 0,
      maxAge: (extended ? 160 : 88) + Math.floor(r3 * (extended ? 44 : 26))
    })
  }

  return {
    width: W,
    height: H,
    tick: 0,
    windBias: 0,
    particles,
    activeCount: particles.length
  }
}

function setWind(world, gammaDeg = 0) {
  const clamped = Math.max(-55, Math.min(55, Number(gammaDeg) || 0))
  world.windBias = (clamped / 55) * 2.8
}

function stepRain(world) {
  world.tick += 1
  const t = world.tick
  // Organic shifting evening breeze (two incommensurate sine harmonics + tilt bias)
  const breeze = world.windBias + Math.sin(t * 0.045) * 0.42 + Math.sin(t * 0.103 + 1.4) * 0.22
  let alive = 0

  for (let i = 0; i < world.particles.length; i += 1) {
    const p = world.particles[i]
    if (t < p.delay) {
      alive += 1
      continue
    }
    p.age += 1
    if (p.age > p.maxAge || p.y > H + 120) {
      p.opacity = 0
      continue
    }
    alive += 1

    p.flutterPhase += p.flutterFreq
    p.flipPhase += p.flipSpeed

    if (p.phase === 'burst' && p.vy < 1.5) {
      // Fountain rise: smooth gravity deceleration + radial air drag
      p.vx = p.vx * p.drag + breeze * 0.18
      p.vy = p.vy * p.drag + p.gravity
    } else {
      // Aerodynamic falling-leaf glide: terminal velocity drag + coupled lateral flutter
      const flutterForce = Math.sin(p.flutterPhase) * p.flutterAmp
      p.vx = (p.vx + flutterForce + breeze * 0.26) * 0.94
      const vyAccel = p.gravity * (1 - p.vy / Math.max(1, p.termVy))
      p.vy = Math.min(p.termVy * 1.25, p.vy + vyAccel)
    }

    p.x += p.vx
    p.y += p.vy

    // Physical bank angle coupled to glide velocity + gentle leaf roll
    const glideTilt = Math.atan2(p.vx, Math.max(3.5, Math.abs(p.vy) + 4)) * (180 / Math.PI)
    p.angle = Math.max(-44, Math.min(44, -glideTilt * 0.85 + Math.cos(p.flutterPhase) * 10))
    // 3D shimmer tumble as petal turns in the breeze
    p.scaleX = p.kind === 'mote' ? 1 : (0.52 + 0.48 * Math.abs(Math.cos(p.flipPhase)))

    // Smooth cinematic fade-in & lower-screen / end-of-life dissolve
    const fadeIn = Math.min(1, p.age / 7)
    const fadeOutTime = Math.max(0, Math.min(1, (p.maxAge - p.age) / 18))
    const fadeOutY = p.y > H * 0.90 ? Math.max(0, 1 - (p.y - H * 0.90) / (H * 0.14)) : 1
    const twinkle = p.kind === 'mote' ? (0.45 + 0.55 * Math.abs(Math.sin(p.flipPhase))) : 1
    p.opacity = Number((p.baseOpacity * fadeIn * fadeOutTime * fadeOutY * twinkle).toFixed(2))
  }

  world.activeCount = alive
  return alive > 0
}

module.exports = {
  W, H, createRainWorld, setWind, stepRain
}
