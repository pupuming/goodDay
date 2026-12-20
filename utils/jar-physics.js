// 2D rigid-body physics engine for the luxury crystal perfume flacon (coordinate space: 156 x 210 rpx)
const W = 156
const H = 210
const CX = 78
const TOP_Y = 58
const BOT_Y = 172
const BODY_RX = 47
const NECK_RX = 23
const WALL_PAD = 4
// Exact 1:1 zero-green 8-color member jewel palette aligned with utils/store.js MEMBER_COLORS
const MEMBER_PALETTE = ['#D83B68', '#833AB4', '#F77737', '#FCAF45', '#5B6CFF', '#3A8DDE', '#A05A7A', '#6F6F9B']
const DEFAULT_COLORS = MEMBER_PALETTE
const MAX_VISIBLE_HEARTS = 20

function toneForColor(color, fallbackIndex = 0) {
  const norm = String(color || '').trim().toUpperCase()
  const idx = MEMBER_PALETTE.findIndex(c => c.toUpperCase() === norm)
  if (idx >= 0) return idx
  return Math.abs(Number(fallbackIndex) || 0) % MEMBER_PALETTE.length
}

function maxHalfWidthAt(y) {
  if (y < 66) return NECK_RX
  if (y < 102) {
    const t = (y - 66) / 36
    return NECK_RX + (BODY_RX - NECK_RX) * (t * t * (3 - 2 * t))
  }
  if (y > BOT_Y - 26) {
    const dy = y - (BOT_Y - 26)
    const r = 26
    const inset = r - Math.sqrt(Math.max(0, r * r - dy * dy))
    return Math.max(16, BODY_RX - inset * 0.65)
  }
  const taper = ((y - 102) / Math.max(1, BOT_Y - 102)) * 3.0
  return BODY_RX - taper
}

function targetHeartCount(percent) {
  const p = Math.max(0, Math.min(100, Number(percent) || 0))
  if (p <= 0) return 0
  return Math.max(1, Math.min(MAX_VISIBLE_HEARTS, Math.round(p / 5)))
}

function createHeart(index, color, fromNeck = false, seed = 0, explicitId = '') {
  const pseudo = Math.sin((index + 1) * 12.9898 + seed * 78.233) * 43758.5453
  const frac = pseudo - Math.floor(pseudo)
  const frac2 = Math.abs(Math.sin((index + 3) * 4.17 + seed))
  const r = 7.8 + frac * 1.4
  const tone = color ? toneForColor(color, index + seed) : ((index + seed) % MEMBER_PALETTE.length)
  return {
    id: explicitId || `h-${seed}-${index}`,
    x: CX + (frac - 0.5) * (fromNeck ? 8 : 44),
    y: fromNeck ? TOP_Y + r + 2 : (BOT_Y - r - 6 - frac2 * 38),
    vx: (frac - 0.5) * (fromNeck ? 1.0 : 0.65),
    vy: fromNeck ? 1.3 : 0,
    r,
    angle: (frac - 0.5) * 0.5,
    va: (frac2 - 0.5) * 0.045,
    tone,
    color: color || MEMBER_PALETTE[tone]
  }
}

function createWorld(percent = 0, colors = DEFAULT_COLORS, entries = null) {
  const world = {
    width: W,
    height: H,
    cx: CX,
    topY: TOP_Y,
    botY: BOT_Y,
    gx: 0,
    gy: 0.46,
    hearts: [],
    seed: 1
  }
  if (Array.isArray(entries)) {
    syncEntries(world, entries, false)
  } else {
    syncCount(world, percent, colors, false)
  }
  for (let i = 0; i < 24; i += 1) step(world)
  return world
}

function syncEntries(world, entries = [], fromNeck = false) {
  const list = (Array.isArray(entries) ? entries : []).slice(-MAX_VISIBLE_HEARTS)
  const existingMap = new Map(world.hearts.map(h => [h.id, h]))
  const nextHearts = []
  list.forEach((entry, idx) => {
    const id = entry?.id || `e-${idx}`
    const color = entry?.color || MEMBER_PALETTE[idx % MEMBER_PALETTE.length]
    const prev = existingMap.get(id)
    if (prev) {
      prev.tone = toneForColor(color, idx)
      prev.color = color
      nextHearts.push(prev)
    } else {
      world.seed += 1
      nextHearts.push(createHeart(idx, color, fromNeck, world.seed, id))
    }
  })
  world.hearts = nextHearts
  return world.hearts.length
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

function dropHeart(world, color, explicitId = '') {
  world.seed += 1
  if (world.hearts.length >= MAX_VISIBLE_HEARTS) {
    world.hearts.shift()
  }
  const chosenColor = color || MEMBER_PALETTE[world.seed % MEMBER_PALETTE.length]
  world.hearts.push(createHeart(world.hearts.length, chosenColor, true, world.seed, explicitId))
}

function setGravityFromTilt(world, gammaDeg = 0, betaDeg = 0) {
  const clampedX = Math.max(-75, Math.min(75, Number(gammaDeg) || 0))
  const clampedY = Math.max(-60, Math.min(75, Number(betaDeg) || 0))
  const radX = (clampedX * Math.PI) / 180
  const radY = (clampedY * Math.PI) / 180
  world.gx = Math.sin(radX) * 0.58
  world.gy = Math.cos(radX) * Math.cos(radY) * 0.50 - Math.sin(radY) * 0.42
}

function shake(world, strength = 6.5) {
  world.hearts.forEach((h, i) => {
    const dir = (i % 2 === 0 ? 1 : -1) * (0.42 + ((i * 7) % 10) / 12)
    h.vx += dir * strength * 0.78
    h.vy -= (0.42 + ((i * 5) % 9) / 11) * strength
    h.va += dir * 0.18
  })
}

function kineticEnergy(world) {
  let sum = 0
  for (let i = 0; i < world.hearts.length; i += 1) {
    const h = world.hearts[i]
    sum += h.vx * h.vx + h.vy * h.vy + h.va * h.va * 4
  }
  return sum
}

function step(world) {
  const { hearts, gx, gy } = world
  for (let i = 0; i < hearts.length; i += 1) {
    const h = hearts[i]
    h.vx = (h.vx + gx) * 0.98
    h.vy = (h.vy + gy) * 0.98
    h.x += h.vx
    h.y += h.vy
    h.angle += h.va
    h.va *= 0.94
  }

  for (let iter = 0; iter < 4; iter += 1) {
    for (let i = 0; i < hearts.length; i += 1) {
      const a = hearts[i]
      for (let j = i + 1; j < hearts.length; j += 1) {
        const b = hearts[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const dist = Math.hypot(dx, dy) || 0.001
        const minD = (a.r + b.r) * 0.95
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
            const imp = -vn * 0.55
            a.vx -= imp * nx
            a.vy -= imp * ny
            b.vx += imp * nx
            b.vy += imp * ny
            const torque = (nx * rvy - ny * rvx) * 0.0034
            a.va += torque
            b.va -= torque
          }
        }
      }
      if (a.y + a.r > BOT_Y) {
        a.y = BOT_Y - a.r
        if (a.vy > 0) a.vy *= -0.28
        a.vx *= 0.9
        a.va = a.vx * 0.03
      }
      if (a.y - a.r < TOP_Y) {
        a.y = TOP_Y + a.r
        if (a.vy < 0) a.vy *= -0.28
      }
      const hw = Math.max(4, maxHalfWidthAt(a.y) - WALL_PAD - a.r)
      if (a.x > CX + hw) {
        a.x = CX + hw
        if (a.vx > 0) a.vx *= -0.35
      } else if (a.x < CX - hw) {
        a.x = CX - hw
        if (a.vx < 0) a.vx *= -0.35
      }
    }
  }
}

module.exports = {
  W, H, CX, TOP_Y, BOT_Y, BODY_RX, NECK_RX, WALL_PAD, DEFAULT_COLORS, MEMBER_PALETTE, MAX_VISIBLE_HEARTS,
  toneForColor, maxHalfWidthAt, targetHeartCount, createWorld, syncEntries, syncCount, dropHeart, setGravityFromTilt, shake, kineticEnergy, step
}
