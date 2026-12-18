// Aerodynamic romantic heart-petal rain physics engine (normalized 750 x 1480 rpx viewport)
const W = 750
const H = 1480
const TONES = 5

function seeded(n) {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

function createRainWorld({ originX = 565, originY = 250, burstCount = 12, petalCount = 26, moteCount = 14, seed = 1 } = {}) {
  const particles = []
  let idx = 0

  // Phase 1: Fountain burst erupting organically from the crystal bottle mouth
  for (let i = 0; i < burstCount; i += 1) {
    const r1 = seeded(seed * 17 + i * 3 + 1)
    const r2 = seeded(seed * 23 + i * 5 + 2)
    const r3 = seeded(seed * 31 + i * 7 + 3)
    const spreadAngle = (-142 + (i / Math.max(1, burstCount - 1)) * 104 + (r1 - 0.5) * 14) * (Math.PI / 180)
    const launchSpeed = 16 + r2 * 13
    const depth = i % 3 === 0 ? 2 : 1
    const size = depth === 2 ? Math.round(44 + r3 * 12) : Math.round(28 + r3 * 11)
    particles.push({
      id: `rb-${seed}-${idx++}`,
      kind: 'heart',
      phase: 'burst',
      depth,
      tone: i % TONES,
      x: originX + (r1 - 0.5) * 28,
      y: originY + (r2 - 0.5) * 16,
      vx: Math.cos(spreadAngle) * launchSpeed,
      vy: Math.sin(spreadAngle) * launchSpeed - 3,
      size,
      gravity: depth === 2 ? 0.56 : 0.44,
      termVy: depth === 2 ? 10.6 : 7.8,
      drag: 0.962,
      flutterAmp: 0.48 + r1 * 0.42,
      flutterFreq: 0.08 + r2 * 0.05,
      flutterPhase: r3 * Math.PI * 2,
      flipPhase: r1 * Math.PI * 2,
      flipSpeed: 0.055 + r2 * 0.045,
      angle: 0,
      scaleX: 1,
      baseOpacity: depth === 2 ? 0.78 : 0.94,
      opacity: 0,
      delay: Math.floor(i * 1.1),
      age: 0,
      maxAge: 92 + Math.floor(r3 * 22)
    })
  }

  // Phase 2: Atmospheric 3-depth falling-leaf heart petals across the sky
  for (let i = 0; i < petalCount; i += 1) {
    const r1 = seeded(seed * 41 + i * 11 + 4)
    const r2 = seeded(seed * 47 + i * 13 + 5)
    const r3 = seeded(seed * 53 + i * 17 + 6)
    const depth = i < 9 ? 0 : i < 21 ? 1 : 2
    const size = depth === 0 ? Math.round(18 + r1 * 8) : depth === 1 ? Math.round(28 + r1 * 11) : Math.round(46 + r1 * 12)
    const termVy = depth === 0 ? (4.6 + r2 * 1.6) : depth === 1 ? (7.4 + r2 * 2.2) : (10.8 + r2 * 2.4)
    particles.push({
      id: `rp-${seed}-${idx++}`,
      kind: 'heart',
      phase: 'rain',
      depth,
      tone: (i + Math.floor(r3 * 3)) % TONES,
      x: 34 + r1 * (W - 68),
      y: -36 - r2 * 110,
      vx: (r3 - 0.5) * 2.4,
      vy: termVy * 0.55,
      size,
      gravity: depth === 0 ? 0.22 : depth === 1 ? 0.34 : 0.46,
      termVy,
      drag: 0.978,
      flutterAmp: depth === 0 ? 0.32 : depth === 1 ? 0.62 : 0.45,
      flutterFreq: 0.065 + r2 * 0.055,
      flutterPhase: r3 * Math.PI * 2,
      flipPhase: r1 * Math.PI * 2,
      flipSpeed: 0.045 + r2 * 0.048,
      angle: 0,
      scaleX: 1,
      baseOpacity: depth === 0 ? (0.42 + r3 * 0.16) : depth === 1 ? (0.82 + r3 * 0.14) : (0.58 + r3 * 0.16),
      opacity: 0,
      delay: Math.floor(4 + r2 * 44),
      age: 0,
      maxAge: 96 + Math.floor(r1 * 28)
    })
  }

  // Phase 3: Shimmering rose-champagne fairy dust motes drifting lazily on the breeze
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
      x: 40 + r1 * (W - 80),
      y: 80 + r2 * (H * 0.58),
      vx: (r3 - 0.5) * 1.4,
      vy: 1.4 + r1 * 2.0,
      size: Math.round(8 + r2 * 8),
      gravity: 0.06,
      termVy: 2.8 + r1 * 1.4,
      drag: 0.985,
      flutterAmp: 0.24,
      flutterFreq: 0.05 + r2 * 0.04,
      flutterPhase: r3 * Math.PI * 2,
      flipPhase: r1 * Math.PI * 2,
      flipSpeed: 0.11 + r3 * 0.06,
      angle: 0,
      scaleX: 1,
      baseOpacity: 0.65 + r2 * 0.3,
      opacity: 0,
      delay: Math.floor(r1 * 30),
      age: 0,
      maxAge: 88 + Math.floor(r3 * 26)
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
    if (p.age > p.maxAge || p.y > H + 80) {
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

    // Smooth cinematic fade-in & bottom/end-of-life dissolve
    const fadeIn = Math.min(1, p.age / 7)
    const fadeOutTime = Math.max(0, Math.min(1, (p.maxAge - p.age) / 16))
    const fadeOutY = p.y > H * 0.78 ? Math.max(0, 1 - (p.y - H * 0.78) / (H * 0.24)) : 1
    const twinkle = p.kind === 'mote' ? (0.45 + 0.55 * Math.abs(Math.sin(p.flipPhase))) : 1
    p.opacity = Number((p.baseOpacity * fadeIn * fadeOutTime * fadeOutY * twinkle).toFixed(2))
  }

  world.activeCount = alive
  return alive > 0
}

module.exports = {
  W, H, createRainWorld, setWind, stepRain
}
