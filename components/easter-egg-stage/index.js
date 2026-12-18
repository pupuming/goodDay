const physics = require('../../utils/egg-physics')
const ai = require('../../utils/ai')

const DOM_TICK_MS = 48

// Strictly Zero-Green Cinematic Palettes (matching 色彩规范.md)
const FW_PALETTE = [
  { core: '#FFF7FA', mid: '#FF6B9A', outer: '#D83B68', rgb: '255,107,154' }, // 0 Rose Crimson
  { core: '#FFFDF2', mid: '#FFE28A', outer: '#F7A83B', rgb: '255,214,112' }, // 1 Disney Champagne Gold
  { core: '#F7F8FF', mid: '#A3AEFF', outer: '#5B6CFF', rgb: '122,138,255' }, // 2 Magic Periwinkle
  { core: '#FFF7F0', mid: '#FFB37B', outer: '#F77737', rgb: '255,152,88' },  // 3 Sunset Amber
  { core: '#FDF6FF', mid: '#D9B8FF', outer: '#9B6BFF', rgb: '190,145,255' }  // 4 Fairy Violet
]

const STAR_TONES = ['#FFFFFF', '#FFE8B0', '#D9CEFF', '#FFD1E0']

const METEOR_PALETTE = [
  { head: '#FFFFFF', mid: '#FFE08A', tail: '255,188,92', glow: '255,214,112' },  // 0 Champagne Gold
  { head: '#FFFFFF', mid: '#C8B8FF', tail: '138,116,255', glow: '165,145,255' }, // 1 Magic Violet
  { head: '#FFFFFF', mid: '#FFB0CA', tail: '225,75,126', glow: '255,140,180' },  // 2 Rose Stardust
  { head: '#FFFFFF', mid: '#D6DCFF', tail: '115,134,255', glow: '215,224,255' }  // 3 Diamond Indigo
]

// Hilarious Comic Fart Palette (Zero Green: Warm Mustard / Caramel / Creamy Amber / Dusty Taupe)
const PUPU_PALETTE = [
  { fill: '#EBC374', shade: '#D49E48', highlight: '#FFF1CB', stroke: '#6E4B26', blush: '#E88B84' },
  { fill: '#DFAD72', shade: '#C2864B', highlight: '#FBE5C4', stroke: '#664224', blush: '#E6877F' },
  { fill: '#F7E1B5', shade: '#E2BA78', highlight: '#FFF9E8', stroke: '#75532E', blush: '#EC9794' },
  { fill: '#E9B99F', shade: '#CC8D70', highlight: '#FCE6D8', stroke: '#6E4335', blush: '#E57F8B' }
]

function serializeDom(particles) {
  return particles
    .filter(p => p.opacity > 0.02 && (p.kind === 'avatar' || p.kind === 'cloud' || p.kind === 'spark' || p.kind === 'shell' || p.kind === 'meteor'))
    .map(p => {
      const x = (p.x - p.size / 2).toFixed(1)
      const y = (p.y - p.size / 2).toFixed(1)
      const height = p.kind === 'meteor' ? Math.round((p.thickness || 4) * 2) : p.kind === 'cloud' ? Math.round(p.size * 0.78) : p.size
      return {
        id: p.id,
        kind: p.kind,
        tone: p.tone || 0,
        label: p.label || '',
        name: p.name || '',
        initial: p.initial || '',
        avatarUrl: p.avatarUrl || '',
        style: `width:${p.size}rpx;height:${height}rpx;opacity:${p.opacity};transform:translate3d(${x}rpx,${y}rpx,0) rotate(${(p.rot || 0).toFixed(1)}deg) scale(${p.scale || 1});`
      }
    })
}

function drawFourPointStar(ctx, x, y, r, alpha, color) {
  if (alpha <= 0.01 || r <= 0.5) return
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.quadraticCurveTo(x + r * 0.14, y - r * 0.14, x + r, y)
  ctx.quadraticCurveTo(x + r * 0.14, y + r * 0.14, x, y + r)
  ctx.quadraticCurveTo(x - r * 0.14, y + r * 0.14, x - r, y)
  ctx.quadraticCurveTo(x - r * 0.14, y - r * 0.14, x, y - r)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function drawStarfield(ctx, world, sx, sy) {
  const stars = world.stars || []
  const t = world.tick
  for (let i = 0; i < stars.length; i += 1) {
    const s = stars[i]
    const twinkle = 0.32 + 0.68 * Math.abs(Math.sin(t * s.speed + s.phase))
    const x = s.x * sx
    const y = s.y * sy
    const r = s.radius * sx
    if (s.cross) {
      drawFourPointStar(ctx, x, y, r * 2.8, twinkle * 0.9, STAR_TONES[s.tone])
    } else {
      ctx.globalAlpha = twinkle * 0.85
      ctx.fillStyle = STAR_TONES[s.tone]
      ctx.beginPath()
      ctx.arc(x, y, Math.max(0.8, r * 0.65), 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.globalAlpha = 1
}

function drawDisneyCastle(ctx, cw, ch, sx, sy, flashEnergy, flashRgb) {
  const baseY = ch
  const cx = cw * 0.5
  const u = cw / 750

  // Enchanted castle aura glowing behind the central spire, reactive to firework bursts!
  const auraAlpha = 0.24 + Math.min(0.45, flashEnergy * 0.85)
  const aura = ctx.createRadialGradient(cx, baseY - 260 * u, 20 * u, cx, baseY - 260 * u, 380 * u)
  aura.addColorStop(0, `rgba(${flashRgb || '190,145,255'},${auraAlpha.toFixed(2)})`)
  aura.addColorStop(0.5, `rgba(110,126,255,${(auraAlpha * 0.42).toFixed(2)})`)
  aura.addColorStop(1, 'rgba(12,10,32,0)')
  ctx.fillStyle = aura
  ctx.fillRect(0, baseY - 640 * u, cw, 640 * u)

  // Soft magical mist around castle base
  const mist = ctx.createLinearGradient(0, baseY - 280 * u, 0, baseY)
  mist.addColorStop(0, 'rgba(30,20,56,0)')
  mist.addColorStop(1, 'rgba(10,8,24,0.92)')
  ctx.fillStyle = mist
  ctx.fillRect(0, baseY - 280 * u, cw, 280 * u)

  // Fairy-tale silhouette: main palace body + flanking walls + 7 soaring spires
  ctx.save()
  ctx.fillStyle = '#0D0B21'
  ctx.beginPath()
  // Base hillside
  ctx.moveTo(0, baseY)
  ctx.lineTo(0, baseY - 120 * u)
  ctx.quadraticCurveTo(cx, baseY - 190 * u, cw, baseY - 120 * u)
  ctx.lineTo(cw, baseY)
  ctx.closePath()
  ctx.fill()

  // Main keep + wings
  const rect = (rx, rw, rh) => ctx.fillRect(cx + rx * u, baseY - rh * u, rw * u, rh * u)
  rect(-170, 340, 175)
  rect(-125, 250, 225)
  rect(-72, 144, 290)
  rect(-28, 56, 365) // Grand central tower
  rect(-195, 42, 220) // Far left turret
  rect(153, 42, 220)  // Far right turret
  rect(-115, 36, 290) // Mid-left turret
  rect(79, 36, 290)   // Mid-right turret
  rect(-56, 24, 330)  // Inner-left needle
  rect(32, 24, 330)   // Inner-right needle

  // Pointed Disney spires + golden finials
  const spire = (offsetX, baseH, spireW, spireH) => {
    const x = cx + offsetX * u
    const y0 = baseY - baseH * u
    ctx.fillStyle = '#0D0B21'
    ctx.beginPath()
    ctx.moveTo(x - (spireW / 2) * u, y0)
    ctx.lineTo(x, y0 - spireH * u)
    ctx.lineTo(x + (spireW / 2) * u, y0)
    ctx.closePath()
    ctx.fill()
    // Rim highlight on spire tip catching firework light
    ctx.fillStyle = `rgba(255,226,145,${(0.45 + Math.min(0.5, flashEnergy)).toFixed(2)})`
    ctx.beginPath()
    ctx.arc(x, y0 - spireH * u, Math.max(1.5, 3.2 * u), 0, Math.PI * 2)
    ctx.fill()
  }

  spire(0, 365, 62, 132)     // Central grand spire
  spire(-44, 330, 30, 74)    // Inner-left spire
  spire(44, 330, 30, 74)     // Inner-right spire
  spire(-97, 290, 44, 92)    // Mid-left spire
  spire(97, 290, 44, 92)     // Mid-right spire
  spire(-174, 220, 48, 86)   // Outer-left spire
  spire(174, 220, 48, 86)    // Outer-right spire

  // Warm golden fairy-tale arched windows
  const windows = [
    [0, 322, 10, 22], [0, 255, 16, 30], [-44, 258, 9, 18], [44, 258, 9, 18],
    [-97, 242, 10, 20], [97, 242, 10, 20], [-174, 188, 9, 18], [174, 188, 9, 18],
    [-55, 196, 10, 18], [55, 196, 10, 18], [-132, 175, 8, 16], [132, 175, 8, 16]
  ]
  ctx.fillStyle = 'rgba(255,222,138,0.88)'
  for (let i = 0; i < windows.length; i += 1) {
    const [wx, wy, ww, wh] = windows[i]
    const x = cx + wx * u
    const y = baseY - wy * u
    ctx.beginPath()
    ctx.arc(x, y - (wh * 0.3) * u, (ww / 2) * u, Math.PI, 0)
    ctx.lineTo(x + (ww / 2) * u, y + (wh * 0.5) * u)
    ctx.lineTo(x - (ww / 2) * u, y + (wh * 0.5) * u)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

function renderFireworks(ctx, world, cw, ch) {
  const sx = cw / world.width
  const sy = ch / world.height

  // 1. Deep Disney midnight sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, ch)
  sky.addColorStop(0, '#050614')
  sky.addColorStop(0.55, '#110E2D')
  sky.addColorStop(1, '#24143A')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, cw, ch)

  // 2. Real-time firework sky illumination blooms
  let flashEnergy = 0
  let flashRgb = '255,214,112'
  for (let f = 0; f < world.flashes.length; f += 1) {
    const fl = world.flashes[f]
    const pal = FW_PALETTE[fl.tone % FW_PALETTE.length]
    flashEnergy += fl.alpha
    flashRgb = pal.rgb
    const grad = ctx.createRadialGradient(fl.x * sx, fl.y * sy, 0, fl.x * sx, fl.y * sy, fl.radius * sx)
    grad.addColorStop(0, `rgba(${pal.rgb},${(fl.alpha * 0.58).toFixed(2)})`)
    grad.addColorStop(0.5, `rgba(${pal.rgb},${(fl.alpha * 0.18).toFixed(2)})`)
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, cw, ch)
  }

  // 3. Twinkling night stars
  drawStarfield(ctx, world, sx, sy)

  // 4. Fairy-tale Disney Castle silhouette illuminated by fireworks
  drawDisneyCastle(ctx, cw, ch, sx, sy, flashEnergy, flashRgb)

  // 5. Additive luminous fireworks (shells, shockwave rings, trailing sparks, glitter dust)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'

  // Rising embers & glitter dust
  const dust = world.dust || []
  for (let d = 0; d < dust.length; d += 1) {
    const sp = dust[d]
    const pal = FW_PALETTE[sp.tone % FW_PALETTE.length]
    ctx.globalAlpha = sp.opacity * 0.8
    ctx.fillStyle = pal.mid
    ctx.beginPath()
    ctx.arc(sp.x * sx, sp.y * sy, Math.max(1, sp.size * sx * 0.55), 0, Math.PI * 2)
    ctx.fill()
  }

  const list = world.particles
  for (let i = 0; i < list.length; i += 1) {
    const p = list[i]
    if (p.opacity <= 0.01) continue
    const pal = FW_PALETTE[p.tone % FW_PALETTE.length]
    const px = p.x * sx
    const py = p.y * sy

    if (p.kind === 'shell') {
      // Blazing comet trail behind rising rocket
      if (p.trail && p.trail.length > 1) {
        for (let k = 1; k < p.trail.length; k += 1) {
          const frac = k / p.trail.length
          ctx.strokeStyle = `rgba(255,224,138,${(frac * p.opacity * 0.85).toFixed(2)})`
          ctx.lineWidth = Math.max(1.2, frac * 5.2 * sx)
          ctx.lineCap = 'round'
          ctx.beginPath()
          ctx.moveTo(p.trail[k - 1][0] * sx, p.trail[k - 1][1] * sy)
          ctx.lineTo(p.trail[k][0] * sx, p.trail[k][1] * sy)
          ctx.stroke()
        }
      }
      const halo = ctx.createRadialGradient(px, py, 0, px, py, 20 * sx)
      halo.addColorStop(0, `rgba(255,255,255,${p.opacity})`)
      halo.addColorStop(0.35, `rgba(${pal.rgb},${(p.opacity * 0.8).toFixed(2)})`)
      halo.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = halo
      ctx.beginPath()
      ctx.arc(px, py, 20 * sx, 0, Math.PI * 2)
      ctx.fill()
    } else if (p.kind === 'ring') {
      const r = (p.radius || 20) * sx
      ctx.strokeStyle = `rgba(${pal.rgb},${(p.opacity * 0.65).toFixed(2)})`
      ctx.lineWidth = Math.max(1, 3.2 * sx * p.opacity)
      ctx.beginPath()
      ctx.arc(px, py, r, 0, Math.PI * 2)
      ctx.stroke()
    } else if (p.kind === 'spark') {
      // Tapered luminous comet trail
      const trail = p.trail
      if (trail && trail.length > 1) {
        const tailLen = trail.length
        for (let k = 1; k < tailLen; k += 1) {
          const frac = k / tailLen
          ctx.strokeStyle = `rgba(${pal.rgb},${(frac * p.opacity * (p.willow ? 0.85 : 0.72)).toFixed(2)})`
          ctx.lineWidth = Math.max(0.8, frac * p.size * 0.42 * sx)
          ctx.lineCap = 'round'
          ctx.beginPath()
          ctx.moveTo(trail[k - 1][0] * sx, trail[k - 1][1] * sy)
          ctx.lineTo(trail[k][0] * sx, trail[k][1] * sy)
          ctx.stroke()
        }
      }
      // Luminous radial spark head
      const headR = Math.max(1.8, p.size * 0.75 * p.scale * sx)
      const glow = ctx.createRadialGradient(px, py, 0, px, py, headR * 2.1)
      glow.addColorStop(0, `rgba(255,255,255,${Math.min(1, p.opacity * 1.15).toFixed(2)})`)
      glow.addColorStop(0.38, `rgba(${pal.rgb},${(p.opacity * 0.85).toFixed(2)})`)
      glow.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(px, py, headR * 2.1, 0, Math.PI * 2)
      ctx.fill()

      // Diamond sparkle flash for strobe glitter sparks
      if (p.strobe && p.opacity > 0.55) {
        drawFourPointStar(ctx, px, py, headR * 2.6, p.opacity * 0.9, pal.core)
      }
    }
  }
  ctx.restore()
}

function renderMeteor(ctx, world, cw, ch) {
  const sx = cw / world.width
  const sy = ch / world.height

  // 1. Deep celestial night sky
  const sky = ctx.createLinearGradient(0, 0, cw, ch)
  sky.addColorStop(0, '#040615')
  sky.addColorStop(0.52, '#0E1032')
  sky.addColorStop(1, '#21143C')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, cw, ch)

  // 2. Diagonal Milky Way nebula veil (violet + rose + champagne glow, Zero Green)
  const neb1 = ctx.createRadialGradient(cw * 0.28, ch * 0.24, 20 * sx, cw * 0.28, ch * 0.24, 420 * sx)
  neb1.addColorStop(0, 'rgba(138,116,255,0.22)')
  neb1.addColorStop(0.55, 'rgba(216,59,104,0.10)')
  neb1.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = neb1
  ctx.fillRect(0, 0, cw, ch)

  const neb2 = ctx.createRadialGradient(cw * 0.76, ch * 0.54, 20 * sx, cw * 0.76, ch * 0.54, 440 * sx)
  neb2.addColorStop(0, 'rgba(225,75,126,0.18)')
  neb2.addColorStop(0.55, 'rgba(110,126,255,0.10)')
  neb2.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = neb2
  ctx.fillRect(0, 0, cw, ch)

  // 3. Starfield
  drawStarfield(ctx, world, sx, sy)

  // 4. Additive blazing meteors + stardust ablation wakes
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'

  const dust = world.dust || []
  for (let d = 0; d < dust.length; d += 1) {
    const sp = dust[d]
    const pal = METEOR_PALETTE[sp.tone % METEOR_PALETTE.length]
    const px = sp.x * sx
    const py = sp.y * sy
    ctx.globalAlpha = sp.opacity * 0.85
    ctx.fillStyle = pal.mid
    ctx.beginPath()
    ctx.arc(px, py, Math.max(0.9, sp.size * sx * 0.55), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1

  const list = world.particles
  for (let i = 0; i < list.length; i += 1) {
    const p = list[i]
    if (p.opacity <= 0.01 || p.kind !== 'meteor') continue
    const pal = METEOR_PALETTE[p.tone % METEOR_PALETTE.length]
    const speed = Math.hypot(p.vx, p.vy) || 1
    const ux = p.vx / speed
    const uy = p.vy / speed
    const headX = p.x * sx
    const headY = p.y * sy
    const tailLen = p.size * sx
    const tailX = headX - ux * tailLen
    const tailY = headY - uy * tailLen

    // Outer wide luminous plasma wake
    const outerGrad = ctx.createLinearGradient(tailX, tailY, headX, headY)
    outerGrad.addColorStop(0, 'rgba(255,255,255,0)')
    outerGrad.addColorStop(0.45, `rgba(${pal.tail},${(p.opacity * 0.28).toFixed(2)})`)
    outerGrad.addColorStop(0.86, `rgba(${pal.glow},${(p.opacity * 0.65).toFixed(2)})`)
    outerGrad.addColorStop(1, `rgba(255,255,255,${p.opacity})`)

    ctx.strokeStyle = outerGrad
    ctx.lineWidth = Math.max(1.5, p.thickness * sx * 2.2)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(tailX, tailY)
    ctx.lineTo(headX, headY)
    ctx.stroke()

    // Inner razor-bright core streak
    const coreGrad = ctx.createLinearGradient(tailX + ux * tailLen * 0.3, tailY + uy * tailLen * 0.3, headX, headY)
    coreGrad.addColorStop(0, 'rgba(255,255,255,0)')
    coreGrad.addColorStop(0.65, `rgba(${pal.glow},${(p.opacity * 0.85).toFixed(2)})`)
    coreGrad.addColorStop(1, `rgba(255,255,255,${p.opacity})`)
    ctx.strokeStyle = coreGrad
    ctx.lineWidth = Math.max(0.9, p.thickness * sx * 0.72)
    ctx.beginPath()
    ctx.moveTo(tailX + ux * tailLen * 0.3, tailY + uy * tailLen * 0.3)
    ctx.lineTo(headX, headY)
    ctx.stroke()

    // Glowing comet head coma
    const comaR = (p.depth === 2 ? 26 : p.depth === 1 ? 15 : 8) * sx * (1 + (p.flare || 0) * 0.85)
    const coma = ctx.createRadialGradient(headX, headY, 0, headX, headY, comaR)
    coma.addColorStop(0, `rgba(255,255,255,${p.opacity})`)
    coma.addColorStop(0.32, `rgba(${pal.glow},${(p.opacity * 0.82).toFixed(2)})`)
    coma.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = coma
    ctx.beginPath()
    ctx.arc(headX, headY, comaR, 0, Math.PI * 2)
    ctx.fill()

    // Hero bolide 4-point diamond flare star!
    if (p.depth === 2) {
      const flareScale = 1 + (p.flare || 0) * 1.4
      drawFourPointStar(ctx, headX, headY, 22 * sx * flareScale, p.opacity * (0.78 + (p.flare || 0) * 0.22), '#FFFFFF')
    }
  }
  ctx.restore()
}

function drawComicFartCloud(ctx, p, sx, sy) {
  const pal = PUPU_PALETTE[p.tone % PUPU_PALETTE.length]
  const px = p.x * sx
  const py = p.y * sy
  const r = (p.size * 0.5) * sx

  ctx.save()
  ctx.globalAlpha = p.opacity
  ctx.translate(px, py)
  ctx.rotate((p.rot * Math.PI) / 180)
  ctx.scale((p.scale || 1) * (p.scaleX || 1), (p.scale || 1) * (p.scaleY || 1))

  // Multi-lobe billowing comic puff silhouette (6 plump overlapping cloud puffs)
  const lobes = [
    [-0.58, 0.12, 0.42],
    [-0.32, -0.34, 0.46],
    [0.14, -0.40, 0.50],
    [0.56, -0.06, 0.44],
    [0.44, 0.30, 0.38],
    [-0.18, 0.34, 0.44]
  ]

  // Drop shadow & dark comic outline pass
  ctx.fillStyle = pal.stroke
  ctx.beginPath()
  for (let i = 0; i < lobes.length; i += 1) {
    const [lx, ly, lr] = lobes[i]
    ctx.moveTo((lx + lr) * r + 4 * sx, ly * r + 3 * sx)
    ctx.arc(lx * r, ly * r + 2 * sx, lr * r + 3.8 * sx, 0, Math.PI * 2)
  }
  ctx.fill()

  // Main warm ochre/caramel fart fill
  ctx.fillStyle = pal.fill
  ctx.beginPath()
  for (let i = 0; i < lobes.length; i += 1) {
    const [lx, ly, lr] = lobes[i]
    ctx.moveTo((lx + lr) * r, ly * r)
    ctx.arc(lx * r, ly * r, lr * r, 0, Math.PI * 2)
  }
  ctx.fill()

  // Lower warm shading puff for 3D comic volume
  ctx.fillStyle = pal.shade
  ctx.globalAlpha = p.opacity * 0.42
  ctx.beginPath()
  ctx.ellipse(0, r * 0.28, r * 0.72, r * 0.28, 0, 0, Math.PI * 2)
  ctx.fill()

  // Top creamy specular highlight
  ctx.fillStyle = pal.highlight
  ctx.globalAlpha = p.opacity * 0.65
  ctx.beginPath()
  ctx.ellipse(-r * 0.18, -r * 0.36, r * 0.26, r * 0.14, -0.3, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = p.opacity

  // Hilarious comic expressions!
  const ink = '#4A2F16'
  ctx.strokeStyle = ink
  ctx.fillStyle = ink
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = Math.max(1.8, 3.2 * sx)

  // Cheek blush
  ctx.fillStyle = pal.blush
  ctx.globalAlpha = p.opacity * 0.55
  ctx.beginPath()
  ctx.ellipse(-r * 0.34, r * 0.10, r * 0.11, r * 0.065, 0, 0, Math.PI * 2)
  ctx.ellipse(r * 0.34, r * 0.10, r * 0.11, r * 0.065, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = p.opacity
  ctx.fillStyle = ink

  if (p.face === 'stink') {
    // Squeezed >_< eyes + puffed mouth ("好臭！！")
    ctx.beginPath()
    ctx.moveTo(-r * 0.28, -r * 0.10)
    ctx.lineTo(-r * 0.13, -r * 0.02)
    ctx.lineTo(-r * 0.28, r * 0.06)
    ctx.moveTo(r * 0.28, -r * 0.10)
    ctx.lineTo(r * 0.13, -r * 0.02)
    ctx.lineTo(r * 0.28, r * 0.06)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-r * 0.12, r * 0.18)
    ctx.quadraticCurveTo(0, r * 0.10, r * 0.12, r * 0.18)
    ctx.stroke()
  } else if (p.face === 'dizzy') {
    // Spiral dizzy eyes + wavy queasy mouth
    ctx.beginPath()
    ctx.arc(-r * 0.20, -r * 0.03, r * 0.09, 0, Math.PI * 1.7)
    ctx.moveTo(r * 0.29, -r * 0.03)
    ctx.arc(r * 0.20, -r * 0.03, r * 0.09, 0, Math.PI * 1.7)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-r * 0.16, r * 0.16)
    ctx.bezierCurveTo(-r * 0.06, r * 0.08, r * 0.06, r * 0.24, r * 0.16, r * 0.14)
    ctx.stroke()
  } else if (p.face === 'smirk') {
    // Mischievous half-lidded eyes + cheeky smirk
    ctx.beginPath()
    ctx.moveTo(-r * 0.28, -r * 0.07)
    ctx.lineTo(-r * 0.11, -r * 0.04)
    ctx.moveTo(r * 0.11, -r * 0.04)
    ctx.lineTo(r * 0.28, -r * 0.07)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(-r * 0.19, r * 0.01, r * 0.045, 0, Math.PI * 2)
    ctx.arc(r * 0.19, r * 0.01, r * 0.045, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(-r * 0.12, r * 0.15)
    ctx.quadraticCurveTo(r * 0.05, r * 0.25, r * 0.18, r * 0.10)
    ctx.stroke()
  } else {
    // Innocent whistling "o" face ("不是我！")
    ctx.beginPath()
    ctx.arc(-r * 0.20, -r * 0.04, r * 0.055, 0, Math.PI * 2)
    ctx.arc(r * 0.20, -r * 0.04, r * 0.055, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(0, r * 0.15, r * 0.065, 0, Math.PI * 2)
    ctx.stroke()
  }

  // Bold comic speech badge floating above the puff
  if (p.label) {
    const fontSize = Math.max(10, Math.round(21 * sx))
    ctx.font = `bold ${fontSize}px sans-serif`
    const textW = ctx.measureText(p.label).width
    const padX = 12 * sx
    const boxW = textW + padX * 2
    const boxH = fontSize + 10 * sx
    const bx = -boxW / 2
    const by = -r * 0.96 - boxH * 0.55

    ctx.fillStyle = '#FFF9EB'
    ctx.strokeStyle = '#5A3B22'
    ctx.lineWidth = Math.max(1.4, 2.2 * sx)
    ctx.beginPath()
    const rr = boxH / 2
    ctx.moveTo(bx + rr, by)
    ctx.lineTo(bx + boxW - rr, by)
    ctx.arc(bx + boxW - rr, by + rr, rr, -Math.PI / 2, Math.PI / 2)
    ctx.lineTo(bx + rr, by + boxH)
    ctx.arc(bx + rr, by + rr, rr, Math.PI / 2, -Math.PI / 2)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = '#4A2F16'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(p.label, 0, by + boxH / 2 + 0.5)
  }

  ctx.restore()
}

function renderPupu(ctx, world, cw, ch) {
  const sx = cw / world.width
  const sy = ch / world.height
  ctx.clearRect(0, 0, cw, ch)

  // Warm comic smog haze rising from bottom (Zero Green!)
  const haze = ctx.createRadialGradient(cw * 0.5, ch * 0.85, 30 * sx, cw * 0.5, ch * 0.65, ch * 0.72)
  haze.addColorStop(0, 'rgba(226,178,96,0.44)')
  haze.addColorStop(0.55, 'rgba(205,152,98,0.22)')
  haze.addColorStop(1, 'rgba(80,52,32,0.06)')
  ctx.fillStyle = haze
  ctx.fillRect(0, 0, cw, ch)

  // Micro comic screen-shake on big fart blasts!
  ctx.save()
  if (world.shake > 0.4) {
    const jx = (Math.sin(world.tick * 1.9) * world.shake) * sx
    const jy = (Math.cos(world.tick * 2.3) * world.shake * 0.6) * sy
    ctx.translate(jx, jy)
  }

  const list = world.particles
  // Pass 1: Pressurized fart blast rings
  for (let i = 0; i < list.length; i += 1) {
    const p = list[i]
    if (p.opacity <= 0.01 || p.kind !== 'blastRing') continue
    const r = (p.radius || 30) * sx
    ctx.save()
    ctx.globalAlpha = p.opacity
    ctx.strokeStyle = '#E5B263'
    ctx.lineWidth = Math.max(2, 6 * sx * p.opacity)
    ctx.setLineDash([14 * sx, 10 * sx])
    ctx.beginPath()
    ctx.ellipse(p.x * sx, p.y * sy, r * 1.22, r * 0.62, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  // Pass 2: Billowing cartoon fart clouds
  for (let i = 0; i < list.length; i += 1) {
    const p = list[i]
    if (p.opacity <= 0.01 || p.kind !== 'cloud') continue
    drawComicFartCloud(ctx, p, sx, sy)
  }

  // Pass 3: Iconic wavy cartoon stink lines (S-curve rising fumes)
  for (let i = 0; i < list.length; i += 1) {
    const p = list[i]
    if (p.opacity <= 0.01 || p.kind !== 'stinkWave') continue
    const pal = PUPU_PALETTE[p.tone % PUPU_PALETTE.length]
    const px = p.x * sx
    const py = p.y * sy
    const h = p.size * sy
    const amp = 11 * sx
    const phase = p.age * 0.18 + p.wobblePhase

    ctx.save()
    ctx.globalAlpha = p.opacity
    ctx.strokeStyle = pal.stroke
    ctx.lineWidth = Math.max(2, 4.2 * sx)
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (let s = 0; s <= 10; s += 1) {
      const frac = s / 10
      const wx = px + Math.sin(frac * Math.PI * 2.4 + phase) * amp
      const wy = py - frac * h
      if (s === 0) ctx.moveTo(wx, wy)
      else ctx.lineTo(wx, wy)
    }
    ctx.stroke()

    // Warm inner highlight wave
    ctx.strokeStyle = pal.fill
    ctx.lineWidth = Math.max(1.2, 2.2 * sx)
    ctx.stroke()
    ctx.restore()
  }

  // Pass 4: Spinning cartoon gas swirls
  for (let i = 0; i < list.length; i += 1) {
    const p = list[i]
    if (p.opacity <= 0.01 || p.kind !== 'swirl') continue
    const pal = PUPU_PALETTE[p.tone % PUPU_PALETTE.length]
    ctx.save()
    ctx.globalAlpha = p.opacity
    ctx.translate(p.x * sx, p.y * sy)
    ctx.rotate((p.rot * Math.PI) / 180)
    ctx.scale(p.scale || 1, p.scale || 1)
    ctx.strokeStyle = pal.stroke
    ctx.lineWidth = Math.max(1.8, 3.2 * sx)
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (let a = 0; a <= 18; a += 1) {
      const theta = a * 0.52
      const sr = (a * 1.15) * sx
      const x = Math.cos(theta) * sr
      const y = Math.sin(theta) * sr
      if (a === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
    ctx.restore()
  }

  ctx.restore()
}

Component({
  data: {
    visible: false,
    stagePhase: 'entering', // entering | active | fading
    useCanvas: false,
    useDomFallback: false,
    eggType: 'fireworks',
    caption: '',
    fromUserId: '',
    fromName: '',
    eventId: '',
    canCounter: false,
    rendered: [],
    wishDraft: '',
    wishSending: false,
    wishes: []
  },
  lifetimes: {
    detached() {
      this.detached = true
      this.stop()
    }
  },
  methods: {
    noop() {},
    play(egg = {}) {
      if (this.detached) return
      this.stop()
      const eggType = egg.eggType || egg.type || 'fireworks'
      const useCanvas = eggType !== 'hug'
      const seed = (Date.now() % 991) + 1
      this.world = physics.createEggWorld(eggType, {
        members: egg.members || [],
        seed
      })
      physics.stepEggWorld(this.world)
      const isRemote = Boolean(egg.isRemote && egg.fromUserId)
      const defaultCaptions = {
        pupu: '💨 噗——！！全屏毒气来袭，快开窗！',
        meteor: '🌠 银河流星雨划过天际，快许下心愿',
        hug: '🫂 全员暖暖贴贴抱抱 ✦',
        fireworks: '🎆 为你点亮一场迪士尼城堡烟花秀 ✦'
      }
      this.setData({
        visible: true,
        stagePhase: 'entering',
        useCanvas,
        useDomFallback: !useCanvas,
        eggType,
        caption: egg.caption || defaultCaptions[eggType] || defaultCaptions.fireworks,
        fromUserId: egg.fromUserId || '',
        fromName: egg.fromName || '',
        eventId: egg.eventId || '',
        canCounter: isRemote,
        rendered: useCanvas ? [] : serializeDom(this.world.particles),
        wishDraft: '',
        wishes: []
      }, () => {
        if (this.detached) return
        this.enterTimer = setTimeout(() => {
          if (!this.detached && this.data.visible) this.setData({ stagePhase: 'active' })
        }, 24)
        if (useCanvas) {
          this.initCanvasAndRun()
        } else {
          this.startDomLoop()
        }
      })

      if (eggType === 'meteor' && egg.eventId) {
        ai.getMeteorWishes(egg.eventId).then(res => {
          if (!this.detached && res.ok && Array.isArray(res.data?.wishes)) {
            this.setData({ wishes: res.data.wishes.slice(0, 4) })
          }
        })
      }
    },
    initCanvasAndRun(attempt = 0) {
      const query = this.createSelectorQuery()
      query.select('#egg-canvas-2d').fields({ node: true, size: true }).exec(res => {
        if (this.detached || !this.world || !this.data.visible) return
        const info = res && res[0]
        const canvas = info && info.node
        const cw = info && info.width
        const ch = info && info.height
        if (!canvas || !cw || !ch) {
          if (attempt < 3) {
            this.canvasRetryTimer = setTimeout(() => this.initCanvasAndRun(attempt + 1), 45)
            return
          }
          this.setData({ useCanvas: false, useDomFallback: true, rendered: serializeDom(this.world.particles) })
          this.startDomLoop()
          return
        }
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          this.setData({ useCanvas: false, useDomFallback: true, rendered: serializeDom(this.world.particles) })
          this.startDomLoop()
          return
        }
        const sys = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
        const dpr = Math.min(2.5, Math.max(1, sys.pixelRatio || 2))
        canvas.width = Math.round(cw * dpr)
        canvas.height = Math.round(ch * dpr)
        ctx.scale(dpr, dpr)
        this.canvasNode = canvas
        this.canvasCtx = ctx
        this.canvasSize = { w: cw, h: ch }
        this.lastVibrateAt = 0

        const loop = () => {
          if (this.detached || !this.world || !this.canvasNode) return
          const active = physics.stepEggWorld(this.world)
          if (this.world.justBurst) {
            const now = Date.now()
            if (now - this.lastVibrateAt > 140) {
              this.lastVibrateAt = now
              try {
                wx.vibrateShort({ type: this.world.justBurst === 'big' ? 'medium' : 'light' })
              } catch (_) {}
            }
          }
          if (this.world.type === 'fireworks') {
            renderFireworks(ctx, this.world, cw, ch)
          } else if (this.world.type === 'meteor') {
            renderMeteor(ctx, this.world, cw, ch)
          } else if (this.world.type === 'pupu') {
            renderPupu(ctx, this.world, cw, ch)
          }
          if (active) {
            this.rafId = canvas.requestAnimationFrame(loop)
          } else {
            this.rafId = null
            if (this.data.eggType !== 'meteor' || !this.data.wishDraft) {
              this.autoCloseTimer = setTimeout(() => this.dismiss(), this.data.eggType === 'meteor' ? 2200 : 520)
            }
          }
        }
        this.rafId = canvas.requestAnimationFrame(loop)
      })
    },
    startDomLoop() {
      this.timer = setInterval(() => {
        if (this.detached || !this.world) {
          this.stop()
          return
        }
        // Step 2 logical 60fps substeps per ~48ms DOM tick
        physics.stepEggWorld(this.world)
        const active = physics.stepEggWorld(this.world)
        this.setData({ rendered: serializeDom(this.world.particles) })
        if (!active) {
          clearInterval(this.timer)
          this.timer = null
          if (this.data.eggType !== 'meteor' || !this.data.wishDraft) {
            this.autoCloseTimer = setTimeout(() => this.dismiss(), this.data.eggType === 'meteor' ? 2200 : 580)
          }
        }
      }, DOM_TICK_MS)
    },
    onWishInput(event) {
      clearTimeout(this.autoCloseTimer)
      this.setData({ wishDraft: event.detail.value })
    },
    async submitWish() {
      const text = (this.data.wishDraft || '').trim()
      const eventId = this.data.eventId
      if (!text || !eventId || this.data.wishSending) return
      this.setData({ wishSending: true })
      const res = await ai.submitMeteorWish({ eventId, text })
      if (this.detached) return
      if (!res.ok) {
        this.setData({ wishSending: false })
        wx.showToast({ title: res.error || '心愿送出失败', icon: 'none' })
        return
      }
      this.setData({
        wishSending: false,
        wishDraft: '',
        wishes: Array.isArray(res.data?.wishes) ? res.data.wishes.slice(0, 4) : this.data.wishes
      })
      wx.showToast({ title: '流星心愿已收进相聚 ✦', icon: 'none' })
    },
    async counterEgg() {
      if (this.countering) return
      this.countering = true
      try {
        const res = await ai.sendEasterEgg({
          eventId: this.data.eventId,
          eggType: this.data.eggType,
          targetUserIds: this.data.fromUserId ? [this.data.fromUserId] : []
        })
        if (res.ok) {
          const verb = this.data.eggType === 'pupu' ? '反击了一个满屏噗噗' : this.data.eggType === 'hug' ? '回抱了 TA' : '回送了一场烟花'
          wx.showToast({ title: `已向 ${this.data.fromName || 'TA'} ${verb}！`, icon: 'none' })
          this.dismiss()
        } else {
          wx.showToast({ title: res.error || '回送失败，稍后再试', icon: 'none' })
        }
      } finally {
        this.countering = false
      }
    },
    dismiss() {
      if (!this.data.visible || this.data.stagePhase === 'fading') return
      this.stopTimersOnly()
      this.setData({ stagePhase: 'fading' })
      this.fadeTimer = setTimeout(() => {
        if (this.detached) return
        this.world = null
        this.canvasNode = null
        this.canvasCtx = null
        this.setData({ visible: false, stagePhase: 'entering', useCanvas: false, useDomFallback: false, rendered: [] })
        this.triggerEvent('done')
      }, 360)
    },
    stopTimersOnly() {
      if (this.rafId && this.canvasNode && typeof this.canvasNode.cancelAnimationFrame === 'function') {
        this.canvasNode.cancelAnimationFrame(this.rafId)
      }
      this.rafId = null
      if (this.timer) {
        clearInterval(this.timer)
        this.timer = null
      }
      clearTimeout(this.enterTimer)
      clearTimeout(this.canvasRetryTimer)
      clearTimeout(this.autoCloseTimer)
      clearTimeout(this.fadeTimer)
      this.enterTimer = null
      this.canvasRetryTimer = null
      this.autoCloseTimer = null
      this.fadeTimer = null
    },
    stop() {
      this.stopTimersOnly()
      this.world = null
      this.canvasNode = null
      this.canvasCtx = null
    }
  }
})
