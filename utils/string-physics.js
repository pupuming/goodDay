// Hooke's Law damped harmonic oscillator for the interactive dual-avatar elastic silk string
function createStringWorld({
  width = 210,
  height = 96,
  stiffness = 0.32,
  damping = 0.14,
  maxPull = 44,
  pluckThreshold = 16
} = {}) {
  const midX = width / 2
  const midY = height / 2
  return {
    width,
    height,
    midX,
    midY,
    cx: midX,
    cy: midY,
    vx: 0,
    vy: 0,
    stiffness,
    damping,
    maxPull,
    pluckThreshold,
    dragging: false,
    peakPull: 0,
    tension: 0
  }
}

function pullTo(world, dx = 0, dy = 0) {
  world.dragging = true
  // Nonlinear Hooke tension resistance (feels progressively tauter like a real silk/guitar string)
  const limitedY = world.maxPull * Math.tanh((Number(dy) || 0) / world.maxPull)
  const limitedX = (world.width * 0.18) * Math.tanh((Number(dx) || 0) / (world.width * 0.25))
  world.cx = world.midX + limitedX
  world.cy = world.midY + limitedY
  world.vx = 0
  world.vy = 0
  const absY = Math.abs(limitedY)
  if (absY > world.peakPull) world.peakPull = absY
  world.tension = Math.min(1, absY / world.maxPull)
  return world
}

function release(world) {
  const displacement = Math.abs(world.cy - world.midY)
  const energy = Math.max(displacement, world.peakPull)
  const plucked = energy >= world.pluckThreshold
  world.dragging = false
  world.peakPull = 0
  return { plucked, energy }
}

function pluck(world, impulseY = -13) {
  world.dragging = false
  world.vy += impulseY
  world.tension = Math.min(1, Math.abs(impulseY) / 20)
  return world
}

function isAtRest(world) {
  if (world.dragging) return false
  const disp = Math.hypot(world.cx - world.midX, world.cy - world.midY)
  const speed = Math.hypot(world.vx, world.vy)
  return disp < 0.25 && speed < 0.25
}

function stepString(world) {
  if (world.dragging) return true
  // Exact Hooke's Law damped harmonic oscillator: a = -k * displacement - c * velocity
  const dx = world.cx - world.midX
  const dy = world.cy - world.midY
  const ax = -world.stiffness * 1.15 * dx - world.damping * 1.3 * world.vx
  const ay = -world.stiffness * dy - world.damping * world.vy
  world.vx += ax
  world.vy += ay
  world.cx += world.vx
  world.cy += world.vy
  world.tension = Math.min(1, Math.abs(world.cy - world.midY) / world.maxPull)

  if (isAtRest(world)) {
    world.cx = world.midX
    world.cy = world.midY
    world.vx = 0
    world.vy = 0
    world.tension = 0
    return false
  }
  return true
}

// Analytical quadratic Bezier sampling: B(t) = (1-t)^2 P0 + 2(1-t)t P1 + t^2 P2
// Using P1 = (cx, midY + (cy - midY) * 2) ensures the midpoint B(0.5) passes EXACTLY through (cx, cy)!
function sampleSegments(world, count = 11) {
  const p0x = 4
  const p0y = world.midY
  const p2x = world.width - 4
  const p2y = world.midY
  const p1x = world.midX + (world.cx - world.midX) * 1.8
  const p1y = world.midY + (world.cy - world.midY) * 2.0

  const segments = []
  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count
    const mt = 1 - t
    const x = mt * mt * p0x + 2 * mt * t * p1x + t * t * p2x
    const y = mt * mt * p0y + 2 * mt * t * p1y + t * t * p2y
    // Analytical first derivative B'(t) for exact tangent angle
    const dxdt = 2 * mt * (p1x - p0x) + 2 * t * (p2x - p1x)
    const dydt = 2 * mt * (p1y - p0y) + 2 * t * (p2y - p1y)
    const angle = Math.atan2(dydt, dxdt) * (180 / Math.PI)
    segments.push({ id: i, x, y, angle })
  }

  const midX = 0.25 * p0x + 0.5 * p1x + 0.25 * p2x
  const midY = 0.25 * p0y + 0.5 * p1y + 0.25 * p2y
  return {
    segments,
    bead: { x: midX, y: midY, scale: 1 + world.tension * 0.45 }
  }
}

module.exports = {
  createStringWorld,
  pullTo,
  release,
  pluck,
  isAtRest,
  stepString,
  sampleSegments
}
