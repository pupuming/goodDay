// Fullscreen 60fps interactive easter-egg physics engine (750 x 1620 rpx, Zero Green)
const W = 750
const H = 1620

const PUPU_LABELS = [
  '噗——！！',
  '嘣！',
  '有味儿了！',
  '快开窗！！',
  '是谁放的？！',
  '噗噗噗~',
  '💨 毒气蔓延',
  '捂住鼻子！',
  '不是我！',
  '借过借过',
  '好浓！！',
  '风太大了…'
]
const PUPU_FACES = ['smirk', 'dizzy', 'stink', 'innocent']

function seeded(n) {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

function createStarfield(count, seed, maxY = H * 0.78) {
  const stars = []
  for (let i = 0; i < count; i += 1) {
    const r1 = seeded(seed * 19 + i * 7 + 1)
    const r2 = seeded(seed * 23 + i * 11 + 2)
    const r3 = seeded(seed * 29 + i * 13 + 3)
    stars.push({
      x: 16 + r1 * (W - 32),
      y: 28 + r2 * (maxY - 28),
      radius: i < 10 ? (2.8 + r3 * 2.4) : (1.1 + r3 * 2.0),
      cross: i < 10,
      phase: r1 * Math.PI * 2,
      speed: 0.05 + r2 * 0.08,
      tone: i % 4 // 0 white, 1 warm gold, 2 lavender, 3 blush rose
    })
  }
  return stars
}

// =========================================================================
// 1. DISNEY CASTLE FIREWORKS (4-Act Choreography, 12 Shells, 400+ Trail Sparks)
// =========================================================================
function createFireworksWorld(seed = 1) {
  const particles = []
  const shells = [
    // Act 1: Opening Golden Willow Fan above castle wings
    { cx: 205, cy: 470, delay: 0, flight: 32, tone: 1, style: 'willow', count: 32, power: 1.0 },
    { cx: 545, cy: 445, delay: 24, flight: 32, tone: 1, style: 'willow', count: 32, power: 1.0 },
    // Act 2: Iconic Center Rose Heart Burst right above main spire
    { cx: 375, cy: 360, delay: 56, flight: 34, tone: 0, style: 'heart', count: 44, power: 1.15 },
    // Act 3: Magic Double Chrysanthemums + Tangerine Ring
    { cx: 170, cy: 330, delay: 108, flight: 32, tone: 2, style: 'double', count: 38, power: 1.05 },
    { cx: 580, cy: 320, delay: 132, flight: 32, tone: 4, style: 'double', count: 38, power: 1.05 },
    { cx: 375, cy: 500, delay: 162, flight: 30, tone: 3, style: 'ring', count: 32, power: 0.95 },
    // Act 4: Disney Grand Finale 6-Shell Salvo
    { cx: 155, cy: 400, delay: 196, flight: 30, tone: 0, style: 'peony', count: 34, power: 1.05 },
    { cx: 595, cy: 390, delay: 208, flight: 30, tone: 2, style: 'peony', count: 34, power: 1.05 },
    { cx: 265, cy: 290, delay: 222, flight: 32, tone: 1, style: 'willow', count: 36, power: 1.15 },
    { cx: 485, cy: 295, delay: 234, flight: 32, tone: 4, style: 'willow', count: 36, power: 1.15 },
    { cx: 375, cy: 255, delay: 252, flight: 34, tone: 1, style: 'grand', count: 52, power: 1.32 },
    { cx: 375, cy: 430, delay: 274, flight: 30, tone: 0, style: 'heart', count: 38, power: 1.02 }
  ]
  const burstEvents = []
  let idx = 0

  for (let s = 0; s < shells.length; s += 1) {
    const sh = shells[s]
    const burstTick = sh.delay + sh.flight
    const launchX = W / 2 + (sh.cx - W / 2) * 0.42 + (seeded(seed + s * 7) - 0.5) * 30
    const launchY = H - 190
    burstEvents.push({ tick: burstTick, cx: sh.cx, cy: sh.cy, tone: sh.tone, big: sh.style === 'grand' || sh.style === 'heart' })

    // Rising illuminated shell rocket with trail
    particles.push({
      id: `fw-shell-${idx++}`,
      kind: 'shell',
      tone: sh.tone,
      x: launchX,
      y: launchY,
      startX: launchX,
      startY: launchY,
      targetX: sh.cx,
      targetY: sh.cy,
      vx: (sh.cx - launchX) / sh.flight,
      vy: (sh.cy - launchY) / sh.flight,
      size: 14,
      delay: sh.delay,
      burstTick,
      age: 0,
      maxAge: sh.flight,
      opacity: 0,
      scale: 1,
      rot: 0,
      trail: []
    })

    // Expanding luminous shockwave halo at burst apex
    particles.push({
      id: `fw-ring-${idx++}`,
      kind: 'ring',
      tone: sh.tone,
      x: sh.cx,
      y: sh.cy,
      size: 28,
      maxRadius: Math.round(138 * sh.power),
      delay: burstTick,
      age: 0,
      maxAge: 28,
      opacity: 0,
      scale: 1,
      rot: 0
    })

    const count = sh.count
    for (let i = 0; i < count; i += 1) {
      const r1 = seeded(seed * 13 + s * 37 + i * 5 + 1)
      const r2 = seeded(seed * 17 + s * 41 + i * 7 + 2)
      const r3 = seeded(seed * 19 + s * 43 + i * 11 + 3)

      let vx = 0
      let vy = 0
      let sparkTone = sh.tone
      let gravity = 0.085
      let drag = 0.966
      let maxAge = 72 + Math.floor(r2 * 26)
      let size = 9 + r1 * 6
      let strobe = r3 > 0.58
      let willow = sh.style === 'willow'

      if (sh.style === 'heart') {
        const isInner = i >= Math.floor(count * 0.72)
        const t = isInner
          ? ((i - Math.floor(count * 0.72)) / Math.max(1, count - Math.floor(count * 0.72))) * Math.PI * 2
          : (i / Math.floor(count * 0.72)) * Math.PI * 2
        if (isInner) {
          // Sparkling golden inner star halo
          const speed = (3.4 + r2 * 2.2) * sh.power
          vx = Math.cos(t) * speed
          vy = Math.sin(t) * speed
          sparkTone = 1
          size = 7 + r1 * 4
          strobe = true
        } else {
          // Parametric heart burst
          const hx = 16 * Math.pow(Math.sin(t), 3)
          const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))
          const scale = (0.42 + (r2 - 0.5) * 0.04) * sh.power
          vx = hx * scale
          vy = hy * scale
          sparkTone = i % 5 === 0 ? 4 : 0
          gravity = 0.042
          drag = 0.962
          maxAge = 88 + Math.floor(r2 * 18)
          size = 11 + r1 * 5
        }
      } else if (sh.style === 'willow') {
        const angle = (i / count) * Math.PI * 2 + (r1 - 0.5) * 0.16
        const speed = (4.2 + r2 * 4.4) * sh.power
        vx = Math.cos(angle) * speed
        vy = Math.sin(angle) * speed - 1.1
        sparkTone = i % 4 === 0 ? 3 : sh.tone
        gravity = 0.115
        drag = 0.974
        maxAge = 94 + Math.floor(r2 * 26)
        size = 9 + r1 * 5
        strobe = true
      } else if (sh.style === 'double' || sh.style === 'grand') {
        const ringIdx = sh.style === 'grand' ? (i % 3) : (i % 2)
        const angle = (i / count) * Math.PI * 2 + (r1 - 0.5) * 0.18
        const baseSpeed = ringIdx === 0 ? (7.4 + r2 * 3.0) : ringIdx === 1 ? (4.8 + r2 * 2.2) : (2.6 + r2 * 1.6)
        vx = Math.cos(angle) * baseSpeed * sh.power
        vy = Math.sin(angle) * baseSpeed * sh.power
        sparkTone = ringIdx === 0 ? sh.tone : ringIdx === 1 ? ((sh.tone + 1) % 5) : 0
        gravity = ringIdx === 0 ? 0.095 : 0.068
        drag = 0.968
        maxAge = (sh.style === 'grand' ? 92 : 76) + Math.floor(r2 * 24)
        size = ringIdx === 0 ? (11 + r1 * 5) : (8 + r1 * 4)
        strobe = ringIdx !== 1 || r3 > 0.4
      } else if (sh.style === 'ring') {
        const angle = (i / count) * Math.PI * 2
        const speed = (6.6 + (r2 - 0.5) * 0.8) * sh.power
        vx = Math.cos(angle) * speed
        vy = Math.sin(angle) * speed
        sparkTone = i % 2 === 0 ? sh.tone : 1
        gravity = 0.06
        drag = 0.964
        maxAge = 72 + Math.floor(r2 * 16)
      } else {
        const angle = (i / count) * Math.PI * 2 + (r1 - 0.5) * 0.24
        const speed = (3.4 + r2 * 5.8) * sh.power
        vx = Math.cos(angle) * speed
        vy = Math.sin(angle) * speed
        sparkTone = (sh.tone + (i % 4 === 0 ? 1 : 0)) % 5
      }

      particles.push({
        id: `fw-spark-${idx++}`,
        kind: 'spark',
        tone: sparkTone,
        willow,
        strobe,
        x: sh.cx,
        y: sh.cy,
        vx,
        vy,
        size: Math.round(size),
        gravity,
        drag,
        delay: burstTick,
        age: 0,
        maxAge,
        opacity: 0,
        scale: 1,
        rot: (Math.atan2(vy, vx) * 180) / Math.PI,
        trail: []
      })
    }
  }

  return {
    type: 'fireworks',
    width: W,
    height: H,
    tick: 0,
    maxTick: 410,
    stars: createStarfield(72, seed, H * 0.72),
    burstEvents,
    flashes: [],
    dust: [],
    shake: 0,
    particles
  }
}

// =========================================================================
// 2. FULL-ON HILARIOUS COMIC FART PUPU (Zero Green: Mustard/Ochre/Caramel/Cream)
// =========================================================================
function createPupuWorld(seed = 1) {
  const particles = []
  let idx = 0

  // Wave 0: Pressurized fart blast rings erupting from bottom vents
  const vents = [
    { x: W * 0.5, y: H - 240, delay: 0 },
    { x: W * 0.26, y: H - 280, delay: 14 },
    { x: W * 0.74, y: H - 260, delay: 24 },
    { x: W * 0.48, y: H - 300, delay: 42 },
    { x: W * 0.34, y: H - 220, delay: 62 },
    { x: W * 0.66, y: H - 220, delay: 78 },
    { x: W * 0.5, y: H - 260, delay: 102 },
    { x: W * 0.22, y: H - 320, delay: 126 }
  ]
  for (let v = 0; v < vents.length; v += 1) {
    const vt = vents[v]
    particles.push({
      id: `pupu-blast-${idx++}`,
      kind: 'blastRing',
      tone: v % 4,
      x: vt.x,
      y: vt.y,
      size: 46,
      maxRadius: 210 + (v % 3) * 45,
      delay: vt.delay,
      age: 0,
      maxAge: 34,
      opacity: 0,
      scale: 1,
      rot: 0
    })
  }

  // Wave 1 & 2: 36 huge billowing multi-lobe fart clouds erupting & filling the ENTIRE screen
  const cloudCount = 36
  for (let i = 0; i < cloudCount; i += 1) {
    const r1 = seeded(seed * 23 + i * 9 + 1)
    const r2 = seeded(seed * 29 + i * 11 + 2)
    const r3 = seeded(seed * 31 + i * 13 + 3)
    const isJet = i < 14
    const col = i % 4
    const row = Math.floor(i / 4)
    const targetX = 72 + col * 200 + (r1 - 0.5) * 98
    const targetY = 170 + row * 145 + (r2 - 0.5) * 76
    const startX = isJet ? (W * 0.5 + (r1 - 0.5) * 260) : Math.max(46, Math.min(W - 46, targetX))
    const startY = isJet ? (H - 180 - r2 * 140) : Math.max(130, Math.min(H - 180, targetY))
    const vx = isJet ? ((targetX - startX) * 0.055 + (r3 - 0.5) * 3.2) : (r3 - 0.5) * 2.2
    const vy = isJet ? -(10.5 + r1 * 8.5) : -(0.7 + r1 * 1.4)

    particles.push({
      id: `pupu-${i}`,
      kind: 'cloud',
      tone: i % 4,
      face: PUPU_FACES[i % PUPU_FACES.length],
      label: i % 2 === 0 ? PUPU_LABELS[(i / 2) % PUPU_LABELS.length] : '',
      x: startX,
      y: startY,
      vx,
      vy,
      size: Math.round((isJet ? 128 : 114) + r2 * 78),
      wobbleFreq: 0.14 + r3 * 0.1,
      wobblePhase: r1 * Math.PI * 2,
      delay: isJet ? Math.floor(i * 4 + r2 * 6) : Math.floor(28 + (i - 14) * 5 + r2 * 14),
      age: 0,
      maxAge: 215 + Math.floor(r3 * 45),
      opacity: 0,
      scale: 0.15,
      scaleX: 1,
      scaleY: 1,
      rot: (r1 - 0.5) * 18
    })
  }

  // Wave 3: 24 rising cartoon wavy stink lines (S-curve fumes)
  for (let i = 0; i < 24; i += 1) {
    const r1 = seeded(seed * 53 + i * 7 + 1)
    const r2 = seeded(seed * 59 + i * 11 + 2)
    const r3 = seeded(seed * 61 + i * 13 + 3)
    particles.push({
      id: `pupu-stink-${idx++}`,
      kind: 'stinkWave',
      tone: i % 4,
      x: 56 + r1 * (W - 112),
      y: 340 + r2 * (H - 520),
      vx: (r3 - 0.5) * 0.9,
      vy: -(2.0 + r1 * 2.2),
      size: Math.round(74 + r2 * 44),
      wobblePhase: r3 * Math.PI * 2,
      delay: Math.floor(10 + i * 7 + r2 * 10),
      age: 0,
      maxAge: 130 + Math.floor(r3 * 36),
      opacity: 0,
      scale: 1,
      rot: 0
    })
  }

  // Wave 4: 16 swirling comic gas curls
  for (let i = 0; i < 16; i += 1) {
    const r1 = seeded(seed * 67 + i * 5 + 1)
    const r2 = seeded(seed * 71 + i * 9 + 2)
    particles.push({
      id: `pupu-swirl-${idx++}`,
      kind: 'swirl',
      tone: i % 4,
      x: 70 + r1 * (W - 140),
      y: 260 + r2 * (H - 460),
      vx: (r1 - 0.5) * 2.4,
      vy: -(1.4 + r2 * 1.8),
      size: Math.round(38 + r1 * 26),
      delay: Math.floor(12 + i * 8),
      age: 0,
      maxAge: 140 + Math.floor(r2 * 40),
      opacity: 0,
      scale: 0.4,
      rot: r1 * 360,
      vrot: (r2 > 0.5 ? 1 : -1) * (4 + r1 * 5)
    })
  }

  return {
    type: 'pupu',
    width: W,
    height: H,
    tick: 0,
    maxTick: 350,
    burstEvents: vents.map(v => ({ tick: v.delay, big: true })),
    shake: 0,
    particles
  }
}

// =========================================================================
// 3. EPIC CELESTIAL METEOR SHOWER (3 Depth Layers, 36 Meteors + Stardust Wake)
// =========================================================================
function createMeteorWorld(seed = 1) {
  const particles = []
  const count = 36
  for (let i = 0; i < count; i += 1) {
    const r1 = seeded(seed * 41 + i * 7 + 1)
    const r2 = seeded(seed * 43 + i * 11 + 2)
    const r3 = seeded(seed * 47 + i * 13 + 3)
    // Depth 2 = Hero giant bolides (8), Depth 1 = Bright mid comets (14), Depth 0 = High distant streaks (14)
    const depth = i % 5 === 0 ? 2 : i % 2 === 0 ? 1 : 0
    const angleRad = ((28 + (r3 - 0.5) * 8) * Math.PI) / 180
    const speed = depth === 2 ? (16.5 + r2 * 4.5) : depth === 1 ? (13.0 + r2 * 4.0) : (9.5 + r2 * 3.5)
    // Wave pacing: gentle opening -> dense mid-show shower -> shimmering finale
    const baseDelay = i < 6 ? i * 16 : i < 26 ? (76 + (i - 6) * 8) : (236 + (i - 26) * 11)
    particles.push({
      id: `met-${i}`,
      kind: 'meteor',
      depth,
      tone: i % 4, // 0 champagne gold, 1 magic violet, 2 rose-gold, 3 diamond-white
      x: -120 + r1 * (W * 0.82),
      y: -40 + r2 * (H * 0.52),
      vx: Math.cos(angleRad) * speed,
      vy: Math.sin(angleRad) * speed,
      size: depth === 2 ? Math.round(250 + r1 * 110) : depth === 1 ? Math.round(165 + r1 * 75) : Math.round(95 + r1 * 55),
      thickness: depth === 2 ? 7.5 : depth === 1 ? 4.4 : 2.2,
      flareTick: depth === 2 ? Math.floor(18 + r3 * 16) : -1,
      delay: Math.floor(baseDelay + r2 * 10),
      age: 0,
      maxAge: depth === 2 ? 62 : depth === 1 ? 52 : 44,
      opacity: 0,
      scale: 1,
      rot: (angleRad * 180) / Math.PI
    })
  }
  return {
    type: 'meteor',
    width: W,
    height: H,
    tick: 0,
    maxTick: 410,
    stars: createStarfield(96, seed + 5, H * 0.88),
    dust: [],
    particles
  }
}

// =========================================================================
// 4. COZY MULTIPLAYER GROUP HUG (Up to 8 Avatars Converging)
// =========================================================================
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
      delay: i * 5,
      age: 0,
      maxAge: 210,
      opacity: 0,
      scale: 0.75,
      rot: 0
    }
  })
  return { type: 'hug', width: W, height: H, tick: 0, maxTick: 230, particles }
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

  // Trigger sky flash & haptic pulse flag on scheduled burst ticks
  world.justBurst = false
  if (Array.isArray(world.burstEvents)) {
    for (let b = 0; b < world.burstEvents.length; b += 1) {
      const ev = world.burstEvents[b]
      if (ev.tick === t) {
        world.justBurst = ev.big ? 'big' : 'normal'
        if (world.type === 'fireworks') {
          world.flashes.push({ x: ev.cx, y: ev.cy, tone: ev.tone, alpha: ev.big ? 0.52 : 0.34, radius: ev.big ? 340 : 250 })
        }
        if (world.type === 'pupu') {
          world.shake = Math.min(14, (world.shake || 0) + 9)
        }
      }
    }
  }
  if (world.shake > 0.2) world.shake *= 0.86
  else world.shake = 0

  if (Array.isArray(world.flashes) && world.flashes.length) {
    for (let f = world.flashes.length - 1; f >= 0; f -= 1) {
      world.flashes[f].alpha *= 0.91
      world.flashes[f].radius += 2.5
      if (world.flashes[f].alpha < 0.015) world.flashes.splice(f, 1)
    }
  }

  // Step dynamic stardust / crackle dust
  if (Array.isArray(world.dust) && world.dust.length) {
    for (let d = world.dust.length - 1; d >= 0; d -= 1) {
      const sp = world.dust[d]
      sp.age += 1
      sp.x += sp.vx
      sp.y += sp.vy
      sp.vx *= 0.96
      sp.vy = sp.vy * 0.96 + (sp.gravity || 0.02)
      sp.opacity = Math.max(0, 1 - sp.age / sp.maxAge)
      if (sp.age >= sp.maxAge) world.dust.splice(d, 1)
    }
  }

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
      p.trail.push([p.x, p.y])
      if (p.trail.length > 9) p.trail.shift()
      const progress = p.age / p.maxAge
      const easeOut = 1 - Math.pow(1 - progress, 1.8)
      p.x = p.startX + (p.targetX - p.startX) * progress
      p.y = p.startY + (p.targetY - p.startY) * easeOut
      p.opacity = Number(Math.min(1, p.age / 5).toFixed(2))
      p.scale = Number((0.92 + Math.sin(p.age * 0.5) * 0.14).toFixed(2))
      if (world.dust && p.age % 2 === 0 && world.dust.length < 180) {
        world.dust.push({
          x: p.x + (seeded(t * 7 + i) - 0.5) * 6,
          y: p.y + 8,
          vx: (seeded(t * 11 + i) - 0.5) * 1.4,
          vy: 1.1 + seeded(t * 13 + i) * 1.4,
          size: 3.2,
          tone: 1,
          gravity: 0.03,
          age: 0,
          maxAge: 18,
          opacity: 0.85
        })
      }
    } else if (p.kind === 'ring' || p.kind === 'blastRing') {
      const progress = p.age / p.maxAge
      const ease = 1 - Math.pow(1 - progress, 2.6)
      p.radius = Math.round(18 + p.maxRadius * ease)
      p.opacity = Number(Math.max(0, (1 - progress) * (p.kind === 'blastRing' ? 0.78 : 0.72)).toFixed(2))
    } else if (p.kind === 'spark') {
      p.trail.push([p.x, p.y])
      if (p.trail.length > (p.willow ? 11 : 7)) p.trail.shift()
      p.vx *= p.drag
      p.vy = p.vy * p.drag + p.gravity
      p.x += p.vx
      p.y += p.vy
      const lifeRatio = 1 - p.age / p.maxAge
      const twinkle = p.strobe
        ? (0.35 + 0.65 * Math.abs(Math.sin(p.age * 0.75 + i * 1.3)))
        : (0.72 + 0.28 * Math.abs(Math.sin(p.age * 0.4 + i)))
      p.opacity = Number(Math.max(0, Math.pow(lifeRatio, 0.75) * twinkle).toFixed(2))
      p.scale = Number(Math.max(0.25, 0.45 + lifeRatio * 0.8).toFixed(2))
    } else if (p.kind === 'cloud') {
      p.x += p.vx
      p.y += p.vy
      p.vx *= 0.945
      p.vy = p.vy < -1.2 ? p.vy * 0.935 : p.vy * 0.992 - 0.012
      const pop = Math.min(1, p.age / 12)
      const popEase = 1 + Math.sin(pop * Math.PI * 0.7) * 0.14
      const jelly = Math.sin(p.age * p.wobbleFreq + p.wobblePhase) * 0.09
      const fadeOut = Math.max(0, Math.min(1, (p.maxAge - p.age) / 36))
      p.scale = Number((pop * popEase).toFixed(2))
      p.scaleX = Number((1 + jelly).toFixed(2))
      p.scaleY = Number((1 - jelly * 0.85).toFixed(2))
      p.opacity = Number((Math.min(1, pop * 1.25) * fadeOut * 0.95).toFixed(2))
    } else if (p.kind === 'stinkWave') {
      p.y += p.vy
      p.x += Math.sin(p.age * 0.12 + p.wobblePhase) * 1.1 + p.vx
      const fadeIn = Math.min(1, p.age / 14)
      const fadeOut = Math.max(0, Math.min(1, (p.maxAge - p.age) / 28))
      p.opacity = Number((fadeIn * fadeOut * 0.78).toFixed(2))
    } else if (p.kind === 'swirl') {
      p.x += p.vx
      p.y += p.vy
      p.rot += p.vrot
      const fadeIn = Math.min(1, p.age / 12)
      const fadeOut = Math.max(0, Math.min(1, (p.maxAge - p.age) / 28))
      p.scale = Number((0.5 + fadeIn * 0.6).toFixed(2))
      p.opacity = Number((fadeIn * fadeOut * 0.72).toFixed(2))
    } else if (p.kind === 'meteor') {
      p.x += p.vx
      p.y += p.vy
      const fadeIn = Math.min(1, p.age / 6)
      const fadeOut = Math.max(0, Math.min(1, (p.maxAge - p.age) / 16))
      const flare = p.flareTick > 0 ? Math.max(0, 1 - Math.abs(p.age - p.flareTick) / 8) : 0
      p.flare = Number(flare.toFixed(2))
      p.opacity = Number((fadeIn * fadeOut * (p.depth === 2 ? 1 : p.depth === 1 ? 0.92 : 0.72)).toFixed(2))
      // Shed sparkling stardust behind hero & mid meteors
      if (world.dust && p.depth >= 1 && p.age % (p.depth === 2 ? 1 : 3) === 0 && world.dust.length < 220) {
        world.dust.push({
          x: p.x + (seeded(t * 5 + i) - 0.5) * 8,
          y: p.y + (seeded(t * 7 + i) - 0.5) * 8,
          vx: -p.vx * 0.08 + (seeded(t * 11 + i) - 0.5) * 1.8,
          vy: -p.vy * 0.08 + (seeded(t * 13 + i) - 0.5) * 1.8,
          size: p.depth === 2 ? (3.2 + seeded(t + i) * 3.0) : 2.2,
          tone: p.tone,
          gravity: 0.012,
          age: 0,
          maxAge: p.depth === 2 ? 32 : 20,
          opacity: 0.9
        })
      }
    } else if (p.kind === 'avatar') {
      const progress = Math.min(1, p.age / 42)
      const ease = 1 - Math.pow(1 - progress, 3)
      p.x = p.startX + (p.endX - p.startX) * ease
      p.y = p.startY + (p.endY - p.startY) * ease
      const pulse = progress >= 1 ? (1 + Math.sin((p.age - 42) * 0.12) * 0.05) : (0.75 + ease * 0.3)
      const fadeOut = Math.max(0, Math.min(1, (p.maxAge - p.age) / 26))
      p.scale = Number(pulse.toFixed(2))
      p.opacity = Number((Math.min(1, p.age / 10) * fadeOut).toFixed(2))
    }
  }

  return (alive > 0 || (world.dust && world.dust.length > 0)) && t < world.maxTick
}

module.exports = {
  W, H, createEggWorld, stepEggWorld
}
