const test = require('node:test')
const assert = require('node:assert/strict')
const sp = require('../utils/string-physics')

test('弹性连线物理：拉动遵循非线性张力限幅，松手后按胡克定律欠阻尼震荡回弹并最终静止', () => {
  const world = sp.createStringWorld({ width: 200, height: 96, maxPull: 42, pluckThreshold: 16 })
  assert.equal(sp.isAtRest(world), true)

  // 向下大幅拖拽，位移严格受非线性 tanh 张力限幅
  sp.pullTo(world, 0, 120)
  assert.ok(world.cy > world.midY + 30 && world.cy < world.midY + 42.1, `位移应在张力范围内，实际 ${world.cy - world.midY}`)
  assert.ok(world.tension > 0.7)

  const res = sp.release(world)
  assert.equal(res.plucked, true, '大幅拉动松手应触发拨弦彩蛋')

  // 验证真实欠阻尼震荡：经过平衡点后必须产生反向过冲（cy < midY）
  let minY = world.cy
  let maxY = world.cy
  let steps = 0
  while (sp.stepString(world) && steps < 300) {
    if (world.cy < minY) minY = world.cy
    if (world.cy > maxY) maxY = world.cy
    steps += 1
  }
  assert.ok(minY < world.midY - 8, `欠阻尼琴弦应有明显反向过冲，minY=${minY}, midY=${world.midY}`)
  assert.ok(steps > 10 && steps < 240, `应在有限帧内自然阻尼收敛，实际 steps=${steps}`)
  assert.equal(sp.isAtRest(world), true)
  assert.equal(world.cy, world.midY)
})

test('弹性连线物理：解析二次贝塞尔曲线微段与中心玫瑰珠随挠度精确对齐', () => {
  const world = sp.createStringWorld({ width: 200, height: 96 })
  sp.pullTo(world, 0, 30)
  const { segments, bead } = sp.sampleSegments(world, 11)
  assert.equal(segments.length, 11)
  // 中点玫瑰珠严格通过控制点 (cx, cy)
  assert.ok(Math.abs(bead.y - world.cy) < 0.01)
  assert.ok(bead.scale > 1.1, '受拉时中心珠应轻柔放大')
  // 左半段向下倾斜（angle > 0），右半段向上回升（angle < 0）
  assert.ok(segments[1].angle > 5, `左半段切线角应向下，实际 ${segments[1].angle}`)
  assert.ok(segments[9].angle < -5, `右半段切线角应向上，实际 ${segments[9].angle}`)
})
