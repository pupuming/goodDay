// Ambient GPU particle physics engine for seasonal skins (normalized 750 x 1620 rpx)
const W = 750
const H = 1620

function seeded(n) {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

function createParticleWorld(skin = 'default', seed = 1) {
  const items = []
  if (!skin || skin === 'default') {
    return { skin: 'default', width: W, height: H, tick: 0, wind: 0, items }
  }

  if (skin === 'christmas') {
    // 8 far bokeh snow orbs + 10 crisp crystal flakes + 4 champagne gold motes
    for (let i = 0; i < 22; i += 1) {
      const r1 = seeded(seed * 19 + i * 7 + 1)
      const r2 = seeded(seed * 29 + i * 11 + 2)
      const r3 = seeded(seed * 37 + i * 13 + 3)
      const kind = i < 8 ? 'snow-orb' : i < 18 ? 'snow-flake' : 'champagne-mote'
      const depth = kind === 'snow-orb' ? 0 : kind === 'snow-flake' ? (i % 2 === 0 ? 1 : 2) : 1
      const size = kind === 'snow-orb' ? Math.round(10 + r1 * 10) : kind === 'snow-flake' ? Math.round(18 + r1 * 14) : Math.round(8 + r1 * 6)
      items.push({
        id: `xmas-${i}`,
        kind,
        depth,
        tone: i % 3,
        x: 20 + r1 * (W - 40),
        y: r2 * H,
        vx: (r3 - 0.5) * 0.6,
        vy: depth === 0 ? (1.1 + r2 * 0.6) : depth === 1 ? (1.9 + r2 * 0.9) : (2.7 + r2 * 1.1),
        size,
        swayAmp: 0.45 + r3 * 0.55,
        swayFreq: 0.032 + r2 * 0.025,
        phase: r1 * Math.PI * 2,
        rot: r3 * 360,
        rotSpeed: (r2 - 0.5) * 2.4,
        scaleX: 1,
        opacity: kind === 'snow-orb' ? (0.38 + r3 * 0.25) : kind === 'snow-flake' ? (0.62 + r3 * 0.28) : (0.55 + r3 * 0.35)
      })
    }
  } else if (skin === 'disney') {
    // 10 golden pixie stars + 7 iridescent rising bubbles + 3 diagonal shooting comets
    for (let i = 0; i < 20; i += 1) {
      const r1 = seeded(seed * 41 + i * 7 + 4)
      const r2 = seeded(seed * 47 + i * 11 + 5)
      const r3 = seeded(seed * 53 + i * 13 + 6)
      const kind = i < 10 ? 'pixie-star' : i < 17 ? 'magic-bubble' : 'shooting-star'
      const size = kind === 'pixie-star' ? Math.round(14 + r1 * 12) : kind === 'magic-bubble' ? Math.round(28 + r1 * 24) : Math.round(74 + r1 * 28)
      items.push({
        id: `dis-${i}`,
        kind,
        depth: kind === 'magic-bubble' ? 2 : 1,
        tone: i % 3,
        x: kind === 'shooting-star' ? (r1 * W * 0.8) : (24 + r1 * (W - 48)),
        y: kind === 'shooting-star' ? (60 + r2 * 420) : (r2 * H),
        vx: kind === 'shooting-star' ? (7.5 + r3 * 3.5) : (r3 - 0.5) * 0.4,
        vy: kind === 'shooting-star' ? (3.2 + r2 * 1.6) : kind === 'magic-bubble' ? -(1.4 + r2 * 0.9) : -(0.7 + r2 * 0.6),
        size,
        swayAmp: kind === 'magic-bubble' ? (0.6 + r3 * 0.5) : 0.3,
        swayFreq: 0.03 + r2 * 0.025,
        phase: r1 * Math.PI * 2,
        rot: kind === 'shooting-star' ? 23 : r3 * 360,
        rotSpeed: kind === 'pixie-star' ? ((r2 - 0.5) * 2.2) : 0,
        scaleX: 1,
        opacity: kind === 'magic-bubble' ? (0.45 + r3 * 0.25) : kind === 'shooting-star' ? 0.72 : (0.52 + r3 * 0.38)
      })
    }
  } else if (skin === 'birthday') {
    // 16 tumbling 3D metallic confetti ribbons + 6 pastel edge balloons
    for (let i = 0; i < 22; i += 1) {
      const r1 = seeded(seed * 59 + i * 7 + 7)
      const r2 = seeded(seed * 67 + i * 11 + 8)
      const r3 = seeded(seed * 73 + i * 13 + 9)
      const kind = i < 16 ? 'confetti' : 'balloon'
      const isLeftEdge = i % 2 === 0
      const x = kind === 'balloon'
        ? (isLeftEdge ? (30 + r1 * 120) : (W - 150 + r1 * 120))
        : (24 + r1 * (W - 48))
      const size = kind === 'confetti' ? Math.round(14 + r1 * 10) : Math.round(44 + r1 * 18)
      items.push({
        id: `bday-${i}`,
        kind,
        depth: kind === 'balloon' ? 2 : (i % 2),
        tone: i % 4,
        x,
        y: r2 * H,
        vx: (r3 - 0.5) * 0.6,
        vy: kind === 'confetti' ? (2.1 + r2 * 1.4) : -(1.3 + r2 * 0.7),
        size,
        swayAmp: kind === 'confetti' ? (0.75 + r3 * 0.55) : (0.45 + r3 * 0.35),
        swayFreq: 0.045 + r2 * 0.03,
        phase: r1 * Math.PI * 2,
        rot: r3 * 360,
        rotSpeed: kind === 'confetti' ? ((r2 > 0.5 ? 1 : -1) * (3.5 + r3 * 4.5)) : ((r2 - 0.5) * 0.4),
        scaleX: 1,
        opacity: kind === 'balloon' ? (0.58 + r3 * 0.22) : (0.68 + r3 * 0.26)
      })
    }
  }

  return { skin, width: W, height: H, tick: 0, wind: 0, items }
}

function setWind(world, gammaDeg = 0) {
  if (!world) return
  const clamped = Math.max(-50, Math.min(50, Number(gammaDeg) || 0))
  world.wind = (clamped / 50) * 1.6
}

function stepParticles(world) {
  if (!world || !world.items.length) return false
  world.tick += 1
  const t = world.tick
  const breeze = world.wind + Math.sin(t * 0.028) * 0.35

  for (let i = 0; i < world.items.length; i += 1) {
    const p = world.items[i]
    p.phase += p.swayFreq

    if (p.kind === 'shooting-star') {
      p.x += p.vx
      p.y += p.vy
      p.opacity = Number((0.45 + 0.45 * Math.abs(Math.sin(p.phase * 2))).toFixed(2))
      if (p.x > W + 140 || p.y > H * 0.62) {
        p.x = -80 - (i * 45)
        p.y = 40 + ((t * 37 + i * 113) % 360)
      }
      continue
    }

    p.x += p.vx + Math.sin(p.phase) * p.swayAmp + breeze * (p.depth === 0 ? 0.3 : 0.65)
    p.y += p.vy
    p.rot = (p.rot + p.rotSpeed) % 360

    if (p.kind === 'confetti' || p.kind === 'snow-flake') {
      p.scaleX = Number((0.36 + 0.64 * Math.abs(Math.cos(p.phase * 1.4))).toFixed(2))
    } else if (p.kind === 'pixie-star' || p.kind === 'champagne-mote') {
      p.opacity = Number((0.28 + 0.62 * Math.abs(Math.sin(p.phase * 1.8))).toFixed(2))
    }

    // Wrap horizontally
    if (p.x < -60) p.x = W + 40
    if (p.x > W + 60) p.x = -40

    // Wrap vertically based on travel direction
    if (p.vy > 0 && p.y > H + 60) {
      p.y = -48
      p.x = 24 + ((t * 53 + i * 97) % (W - 48))
    } else if (p.vy < 0 && p.y < -80) {
      p.y = H + 56
      if (p.kind !== 'balloon') {
        p.x = 24 + ((t * 47 + i * 89) % (W - 48))
      }
    }
  }
  return true
}

module.exports = {
  W, H, createParticleWorld, setWind, stepParticles
}
