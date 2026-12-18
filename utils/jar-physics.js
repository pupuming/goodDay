const W = 192
const H = 248
const CX = 96
const TOP_Y = 56
const BOT_Y = 224
const BODY_RX = 64
const NECK_RX = 24
const DEFAULT_COLORS = ['#D83B68', '#E34A75', '#F77737', '#FCAF45', '#833AB4', '#5B6CFF']

function maxHalfWidthAt(y) {
  if (y < 74) return NECK_RX
  if (y < 96) {
    const t = (y - 74) / 22
    return NECK_RX + (BODY_RX - NECK_RX) * (t * t * (3 - 2 * t))
  }
  if (y > BOT_Y - 34) {
    const dy = y - (BOT_Y - 34)
    const r = 34
    const inset = r - Math.sqrt(Math.max(0, r * r - dy * dy))
    return Math.max(18, BODY_RX - inset * 0.9)
  }
  return BODY_RX
}

function targetHeartCount(percent) {
  const p = Math.max(0, Math.min(100, Number(percent) || 0))
  if (p <= 0) return 0
  return Math.max(1, Math.min(28, Math.round(p / 3.6)))
}

function createHeart(index, color, fromNeck = false, seed = 0) {
  const pseudo = Math.sin((index + 1) * 12.9898 + seed * 78.233) * 43758.5453
  const frac = pseudo - Math.floor(pseudo)
  const frac2 = Math.abs(Math.sin((index + 3) * 4.17 + seed))
  const r = 11.5 + frac * 3.2
  return {
    x: CX + (frac - 0.5) * (fromNeck ? 18 : 68),
    y: fromNeck ? TOP_Y + 4 : (BOT_Y - 24 - frac2 * 56),
    vx: (frac - 0.5) * (fromNeck ? 3.2 : 1.2),
    vy: fromNeck ? 2.8 : 0,
    r,
    angle: (frac - 0.5) * 0.7,
    va: (frac2 - 0.5) * 0.08,
    color: color || DEFAULT_COLORS[index % DEFAULT_COLORS.length]
  }
}

function createWorld(percent = 0, colors = DEFAULT_COLORS) {
  const world = {
    width: W,
    height: H,
    cx: CX,
    topY: TOP_Y,
    botY: BOT_Y,
    gx: 0,
    gy: 0.52,
    hearts: [],
    seed: 1
  }
  syncCount(world, percent, colors, false)
  for (let i = 0; i < 16; i += 1) step(world)
  return world
}

function syncCount(world, percent, colors = DEFAULT_COLORS, fromNeck = false) {
  const palette = Array.isArray(colors) && colors.length ? colors : DEFAULT_COLORS
  const target = targetHeartCount(percent)
  while (world.hearts.length < target) {
    world.seed += 1
    const idx = world.hearts.length
    world.hearts.push(createHeart(idx, palette[idx % palette.length], fromNeck, world.seed))
  }
  if (world.hearts.length > target) {
    world.hearts.length = target
  }
  return world.hearts.length
}

function dropHeart(world, color) {
  world.seed += 1
  if (world.hearts.length >= 28) {
    world.hearts.shift()
  }
  world.hearts.push(createHeart(world.hearts.length, color || DEFAULT_COLORS[world.seed % DEFAULT_COLORS.length], true, world.seed))
}

function setGravityFromTilt(world, gammaDeg = 0, betaDeg = 0) {
  const clampedX = Math.max(-75, Math.min(75, Number(gammaDeg) || 0))
  const clampedY = Math.max(-60, Math.min(75, Number(betaDeg) || 0))
  const radX = (clampedX * Math.PI) / 180
  const radY = (clampedY * Math.PI) / 180
  world.gx = Math.sin(radX) * 0.54
  world.gy = Math.cos(radX) * Math.cos(radY) * 0.54 - Math.sin(radY) * 0.42
}

function shake(world, strength = 9) {
  world.hearts.forEach((h, i) => {
    const dir = (i % 2 === 0 ? 1 : -1) * (0.45 + ((i * 7) % 10) / 12)
    h.vx += dir * strength * 0.9
    h.vy -= (0.45 + ((i * 5) % 9) / 11) * strength
    h.va += dir * 0.24
  })
}

function step(world) {
  const { hearts, gx, gy } = world
  for (let i = 0; i < hearts.length; i += 1) {
    const h = hearts[i]
    h.vx = (h.vx + gx) * 0.985
    h.vy = (h.vy + gy) * 0.985
    h.x += h.vx
    h.y += h.vy
    h.angle += h.va
    h.va *= 0.96
  }

  for (let iter = 0; iter < 4; iter += 1) {
    for (let i = 0; i < hearts.length; i += 1) {
      const a = hearts[i]
      for (let j = i + 1; j < hearts.length; j += 1) {
        const b = hearts[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const dist = Math.hypot(dx, dy) || 0.001
        const minD = (a.r + b.r) * 0.92
        if (dist < minD) {
          const overlap = (minD - dist) * 0.5
          const nx = dx / dist
          const ny = dy / dist
          a.x -= nx * overlap
          a.y -= ny * overlap
          b.x += nx * overlap
          b.y += ny * overlap
          const rvx = b.vx - a.vx
          const rvy = b.vy - a.vy
          const vn = rvx * nx + rvy * ny
          if (vn < 0) {
            const imp = -vn * 0.62
            a.vx -= imp * nx
            a.vy -= imp * ny
            b.vx += imp * nx
            b.vy += imp * ny
            const torque = (nx * rvy - ny * rvx) * 0.004
            a.va += torque
            b.va -= torque
          }
        }
      }
      if (a.y + a.r > BOT_Y) {
        a.y = BOT_Y - a.r
        if (a.vy > 0) a.vy *= -0.34
        a.vx *= 0.92
        a.va = a.vx * 0.035
      }
      if (a.y - a.r < TOP_Y) {
        a.y = TOP_Y + a.r
        if (a.vy < 0) a.vy *= -0.35
      }
      const hw = Math.max(4, maxHalfWidthAt(a.y) - a.r)
      if (a.x > CX + hw) {
        a.x = CX + hw
        if (a.vx > 0) a.vx *= -0.4
      } else if (a.x < CX - hw) {
        a.x = CX - hw
        if (a.vx < 0) a.vx *= -0.4
      }
    }
  }
}

module.exports = {
  W, H, CX, TOP_Y, BOT_Y, BODY_RX, NECK_RX, DEFAULT_COLORS,
  maxHalfWidthAt, targetHeartCount, createWorld, syncCount, dropHeart, setGravityFromTilt, shake, step
}
