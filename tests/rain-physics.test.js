const test = require('node:test')
const assert = require('node:assert/strict')
const rain = require('../utils/rain-physics')

test('空气动力学心心雨：首波心形从瓶口向上抛物线喷涌，随后在重力与空气阻力下优雅转为飘落', () => {
  const world = rain.createRainWorld({ originX: 565, originY: 255, burstCount: 10, petalCount: 16, moteCount: 8, seed: 7 })
  const burstHearts = world.particles.filter(p => p.phase === 'burst')
  assert.equal(burstHearts.length, 10)
  // 初始向上喷涌速度 vy < 0
  assert.ok(burstHearts.every(p => p.vy < 0), '喷涌阶段初始垂直速度应向上')

  const initialY = burstHearts[0].y
  for (let i = 0; i < 6; i += 1) rain.stepRain(world)
  assert.ok(burstHearts[0].y < initialY - 20, '喷涌初期心形应明显向上跃起')

  // 经过最高点后在重力作用下优雅转为向下飘落，且受终端速度限制不失控加速
  for (let i = 0; i < 45; i += 1) rain.stepRain(world)
  assert.ok(burstHearts[0].vy > 0, '越过抛物线顶点后应转为向下飘落')
  assert.ok(burstHearts[0].vy <= burstHearts[0].termVy * 1.3, '垂直速度应受空气阻力终端速度约束')
})

test('空气动力学心心雨：三层景深终端速度分层，陀螺仪风场可真实吹偏飘落轨迹，并在生命周期结束前自然消散', () => {
  const worldRight = rain.createRainWorld({ burstCount: 0, petalCount: 24, moteCount: 6, seed: 11 })
  rain.setWind(worldRight, 40)
  for (let i = 0; i < 70; i += 1) rain.stepRain(worldRight)
  const rightAvgX = worldRight.particles.filter(p => p.kind === 'heart').reduce((s, p) => s + p.x, 0) / 24

  const worldLeft = rain.createRainWorld({ burstCount: 0, petalCount: 24, moteCount: 6, seed: 11 })
  rain.setWind(worldLeft, -40)
  for (let i = 0; i < 70; i += 1) rain.stepRain(worldLeft)
  const leftAvgX = worldLeft.particles.filter(p => p.kind === 'heart').reduce((s, p) => s + p.x, 0) / 24

  assert.ok(rightAvgX > leftAvgX + 60, `右倾风场应明显将心雨吹向右侧，实际差值 ${rightAvgX - leftAvgX}`)

  // 三层景深粒子具备不同的终端下落速度（远慢近快）
  const farTerm = worldRight.particles.filter(p => p.kind === 'heart' && p.depth === 0).reduce((s, p) => s + p.termVy, 0) / 9
  const nearTerm = worldRight.particles.filter(p => p.kind === 'heart' && p.depth === 2).reduce((s, p) => s + p.termVy, 0) / 3
  assert.ok(nearTerm > farTerm * 1.6, `近景心形终端速度应快于远景，far=${farTerm}, near=${nearTerm}`)

  // 全部生命周期结束后应归零透明并停止活跃
  let running = true
  for (let i = 0; i < 200 && running; i += 1) running = rain.stepRain(worldRight)
  assert.equal(running, false, '心心雨应在生命周期结束时自然收束停止')
})

test('空气动力学心心雨：10秒扩展模式可自然飘落至屏幕下方区域并持续约10秒', () => {
  const world = rain.createRainWorld({ originX: 565, originY: 255, burstCount: 16, petalCount: 44, moteCount: 20, durationTicks: 384, seed: 19 })
  let maxVisibleY = 0
  for (let i = 0; i < 360; i += 1) {
    rain.stepRain(world)
    for (const p of world.particles) {
      if (p.kind === 'heart' && p.opacity > 0.2 && p.y > maxVisibleY) {
        maxVisibleY = p.y
      }
    }
  }
  assert.ok(maxVisibleY > 1550, `10秒心心雨应飘落到屏幕下方区域，实际最大可见 y=${maxVisibleY}`)
})
