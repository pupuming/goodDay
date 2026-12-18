// Fullscreen interactive easter-egg physics engine (750 x 1620 rpx, Zero Green)
const W = 750
const H = 1620
const PUPU_LABELS = ['噗~', '噗噗!', '借过借过', '风太大不是我', '噗噗噗~', '悄悄的…']

function seeded(n) {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

function createFireworksWorld(seed = 1) {
  const particles = []
  const shells = [
    { cx: 190, cy: 420, delay: 0, tone: 0 },
    { cx: 540, cy: 360, delay: 18, tone: 1 },
    { cx: 375, cy: 300, delay: 36, tone: 2 },
    { cx: 230, cy: 520, delay: 56, tone: 3 },
    { cx: 510, cy: 480, delay: 74, tone: 4 }
  ]
  let idx = 0

  for (let s = 0; s < shells.length; s += 1) {
    const sh = shells[s]
    const burstTick = sh.delay + 18
    // Rising golden shell rocket
    particles.push({
      id: `fw-shell-${idx++}`,
      kind: 'shell',
      tone: sh.tone,
      x: sh.cx + (seeded(seed + s * 7) - 0.5) * 40,
      y: H - 140,
      targetX: sh.cx,
      targetY: sh.cy,
      vx: 0,
      vy: -(H - 140 - sh.cy) / 18,
      size: 16,
      delay: sh.delay,
      burstTick,
      age: 0,
      maxAge: 18,
      opacity: 0,
      scale: 1,
      rot: 0
    })

    // Radial starburst sparks (16 per shell across 2 concentric rings)
    const count = 16
    for (let i = 0; i < count; i += 1) {
      const r1 = seeded(seed * 13 + s * 31 + i * 5 + 1)
      const r2 = seeded(seed * 17 + s * 37 + i * 7 + 2)
      const angle = (i / count) * Math.PI * 2 + (r1 - 0.5) * 0.22
      const ringSpeed = i % 2 === 0 ? (9.5 + r2 * 4.5) : (5.2 + r2 * 2.8)
      particles.push({
        id: `fw-spark-${idx++}`,
        kind: 'spark',
        tone: (sh.tone + (i % 3 === 0 ? 1 : 0)) % 5,
        x: sh.cx,
        y: sh.cy,
        vx: Math.cos(angle) * ringSpeed,
        vy: Math.sin(angle) * ringSpeed,
        size: i % 2 === 0 ? Math.round(14 + r1 * 8) : Math.round(9 + r1 * 6),
        gravity: 0.22,
        drag: 0.945,
        delay: burstTick,
        age: 0,
        maxAge: 54 + Math.floor(r2 * 18),
        opacity: 0,
        scale: 1,
        rot: (angle * 180) / Math.PI
      })
    }
  }

  return { type: 'fireworks', width: W, height: H, tick: 0, maxTick: 164, particles }
}

function createPupuWorld(seed = 1) {
  const particles = []
  // 28 bouncy Kawaii pastel fart clouds filling the entire screen
  for (let i = 0; i < 28; i += 1) {
    const r1 = seeded(seed * 23 + i * 9 + 1)
    const r2 = seeded(seed * 29 + i * 11 + 2)
    const r3 = seeded(seed * 31 + i * 13 + 3)
    const col = i % 4
    const row = Math.floor(i / 4)
    const startX = 76 + col * 196 + (r1 - 0.5) * 90
    const startY = 180 + row * 185 + (r2 - 0.5) * 84
    particles.push({
      id: `pupu-${i}`,
      kind: 'cloud',
      tone: i % 4,
      label: i % 3 === 0 ? PUPU_LABELS[i % PUPU_LABELS.length] : '',
      x: Math.max(40, Math.min(W - 40, startX)),
      y: Math.max(120, Math.min(H - 180, startY)),
      vx: (r3 - 0.5) * 3.8,
      vy: -(1.2 + r1 * 2.4),
      size: Math.round(92 + r2 * 64),
      wobbleFreq: 0.16 + r3 * 0.1,
      wobblePhase: r1 * Math.PI * 2,
      delay: Math.floor((i % 14) * 2.5 + r2 * 8),
      age: 0,
      maxAge: 92 + Math.floor(r3 * 24),
      opacity: 0,
      scale: 0.2,
      rot: (r1 - 0.5) * 22
    })
  }
  return { type: 'pupu', width: W, height: H, tick: 0, maxTick: 130, particles }
}

function createMeteorWorld(seed = 1) {
  const particles = []
  for (let i = 0; i < 14; i += 1) {
    const r1 = seeded(seed * 41 + i * 7 + 1)
    const r2 = seeded(seed * 43 + i * 11 + 2)
    const r3 = seeded(seed * 47 + i * 13 + 3)
    particles.push({
      id: `met-${i}`,
      kind: 'meteor',
      tone: i % 3,
      x: -60 + r1 * 480,
      y: 40 + r2 * 560,
      vx: 14 + r3 * 8,
      vy: 7.5 + r2 * 4.5,
      size: Math.round(130 + r1 * 70),
      delay: Math.floor(i * 9 + r2 * 6),
      age: 0,
      maxAge: 42 + Math.floor(r3 * 16),
      opacity: 0,
      scale: 1,
      rot: 28
    })
  }
  return { type: 'meteor', width: W, height: H, tick: 0, maxTick: 175, particles }
}

function createHugWorld(members = [], seed = 1) {
  const list = Array.isArray(members) && members.length ? members.slice(0, 8) : [{ id: 'self', name: '你', initial: '你' }]
  const cx = W / 2
  const cy = H * 0.44
  const particles = list.map((m, i) => {
    const angle = (i / Math.max(1, list.length)) * Math.PI * 2 - Math.PI / 2
    const startRadius = 290
    const endRadius = list.length === 1 ? 0 : list.length === 2 ? 56 : Math.min(96, 54 + list.length * 6)
    return {
      id: `hug-${m.id || i}`,
      kind: 'avatar',
      tone: i % 4,
      name: m.name || '搭子',
      initial: m.initial || (m.name ? m.name[0] : '友'),
      avatarUrl: m.avatarUrl || '',
      startX: cx + Math.cos(angle) * startRadius,
      startY: cy + Math.sin(angle) * startRadius,
      endX: cx + Math.cos(angle) * endRadius,
      endY: cy + Math.sin(angle) * endRadius,
      x: cx + Math.cos(angle) * startRadius,
      y: cy + Math.sin(angle) * startRadius,
      size: 112,
      delay: i * 3,
      age: 0,
      maxAge: 90,
      opacity: 0,
      scale: 0.75,
      rot: 0
    }
  })
  return { type: 'hug', width: W, height: H, tick: 0, maxTick: 96, particles }
}

function createEggWorld(type, { members = [], seed = 1 } = {}) {
  if (type === 'pupu') return createPupuWorld(seed)
  if (type === 'meteor') return createMeteorWorld(seed)
  if (type === 'hug') return createHugWorld(members, seed)
  return createFireworksWorld(seed)
}

function stepEggWorld(world) {
  if (!world) return false
  world.tick += 1
  const t = world.tick
  let alive = 0

  for (let i = 0; i < world.particles.length; i += 1) {
    const p = world.particles[i]
    if (t < p.delay) {
      alive += 1
      continue
    }
    p.age += 1
    if (p.age > p.maxAge) {
      p.opacity = 0
      continue
    }
    alive += 1

    if (p.kind === 'shell') {
      p.y += p.vy
      p.opacity = Number(Math.min(1, p.age / 4).toFixed(2))
      p.scale = Number((0.9 + Math.sin(p.age * 0.4) * 0.15).toFixed(2))
    } else if (p.kind === 'spark') {
      p.vx *= p.drag
      p.vy = p.vy * p.drag + p.gravity
      p.x += p.vx
      p.y += p.vy
      const lifeRatio = 1 - p.age / p.maxAge
      const twinkle = 0.65 + 0.35 * Math.abs(Math.sin(p.age * 0.55 + i))
      p.opacity = Number(Math.max(0, lifeRatio * twinkle).toFixed(2))
      p.scale = Number(Math.max(0.3, 0.5 + lifeRatio * 0.75).toFixed(2))
    } else if (p.kind === 'cloud') {
      p.x += p.vx
      p.y += p.vy
      p.vx *= 0.985
      p.vy *= 0.988
      const pop = Math.min(1, p.age / 8)
      const wobble = 1 + Math.sin(p.age * p.wobbleFreq + p.wobblePhase) * 0.08
      const fadeOut = Math.max(0, Math.min(1, (p.maxAge - p.age) / 16))
      p.scale = Number((pop * wobble).toFixed(2))
      p.opacity = Number((Math.min(1, pop * 1.1) * fadeOut * 0.94).toFixed(2))
    } else if (p.kind === 'meteor') {
      p.x += p.vx
      p.y += p.vy
      const fadeIn = Math.min(1, p.age / 5)
      const fadeOut = Math.max(0, Math.min(1, (p.maxAge - p.age) / 14))
      p.opacity = Number((fadeIn * fadeOut * 0.95).toFixed(2))
    } else if (p.kind === 'avatar') {
      const progress = Math.min(1, p.age / 24)
      // Cubic ease-out convergence into cozy center huddle
      const ease = 1 - Math.pow(1 - progress, 3)
      p.x = p.startX + (p.endX - p.startX) * ease
      p.y = p.startY + (p.endY - p.startY) * ease
      const pulse = progress >= 1 ? (1 + Math.sin((p.age - 24) * 0.2) * 0.05) : (0.75 + ease * 0.3)
      const fadeOut = Math.max(0, Math.min(1, (p.maxAge - p.age) / 14))
      p.scale = Number(pulse.toFixed(2))
      p.opacity = Number((Math.min(1, p.age / 6) * fadeOut).toFixed(2))
    }
  }

  return alive > 0 && t < world.maxTick
}

module.exports = {
  W, H, createEggWorld, stepEggWorld
}
