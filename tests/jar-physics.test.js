const test = require('node:test')
const assert = require('node:assert/strict')
const physics = require('../utils/jar-physics')

test('心愿瓶 2D 刚体物理：倾斜重力真实改变心心堆积位置（左倾偏左、右倾偏右、仰倾上浮）', () => {
  const world = physics.createWorld(60)
  assert.ok(world.hearts.length >= 10)

  // 右倾 +45°
  physics.setGravityFromTilt(world, 45, 0)
  for (let i = 0; i < 80; i += 1) physics.step(world)
  const avgXRight = world.hearts.reduce((s, h) => s + h.x, 0) / world.hearts.length
  assert.ok(avgXRight > physics.CX + 6, `右倾后心心质心应偏右，实际 ${avgXRight}`)

  // 左倾 -45°
  physics.setGravityFromTilt(world, -45, 0)
  for (let i = 0; i < 100; i += 1) physics.step(world)
  const avgXLeft = world.hearts.reduce((s, h) => s + h.x, 0) / world.hearts.length
  assert.ok(avgXLeft < physics.CX - 6, `左倾后心心质心应偏左，实际 ${avgXLeft}`)
  assert.ok(avgXRight - avgXLeft > 12, `左右倾倒质心位移差应明显，实际 ${avgXRight - avgXLeft}`)

  // 倒置/大幅前倾（beta = 65°）让重力产生向上分量
  physics.setGravityFromTilt(world, 0, 0)
  for (let i = 0; i < 60; i += 1) physics.step(world)
  const avgYRest = world.hearts.reduce((s, h) => s + h.y, 0) / world.hearts.length

  physics.setGravityFromTilt(world, 0, 75)
  for (let i = 0; i < 60; i += 1) physics.step(world)
  const avgYUp = world.hearts.reduce((s, h) => s + h.y, 0) / world.hearts.length
  assert.ok(avgYUp < avgYRest - 15, `前倾/倒置后心心应明显上移，静止 ${avgYRest}，前倾 ${avgYUp}`)
})

test('心愿瓶 2D 刚体物理：所有心心严格限制在曲面玻璃瓶轮廓内且不会穿透底部与瓶口', () => {
  const world = physics.createWorld(90)
  physics.dropHeart(world, '#D83B68')
  physics.shake(world, 12)
  for (let i = 0; i < 120; i += 1) {
    physics.step(world)
    for (const h of world.hearts) {
      assert.ok(h.y + h.r <= physics.BOT_Y + 0.5, `心心不应穿透瓶底: y+r=${h.y + h.r}`)
      assert.ok(h.y - h.r >= physics.TOP_Y - 0.5, `心心不应穿透瓶口: y-r=${h.y - h.r}`)
      const maxX = physics.CX + Math.max(4, physics.maxHalfWidthAt(h.y) - physics.WALL_PAD - h.r)
      const minX = physics.CX - Math.max(4, physics.maxHalfWidthAt(h.y) - physics.WALL_PAD - h.r)
      assert.ok(h.x <= maxX + 0.5 && h.x >= minX - 0.5, `心心应在瓶壁内: x=${h.x}, [${minX}, ${maxX}]`)
    }
  }
})

test('心愿瓶 2D 刚体物理：拍一拍投入心心从瓶口落下并产生有效碰撞分离与晃动动能', () => {
  const world = physics.createWorld(20)
  const beforeCount = world.hearts.length
  physics.dropHeart(world, '#F77737')
  assert.equal(world.hearts.length, beforeCount + 1)
  const dropped = world.hearts[world.hearts.length - 1]
  assert.ok(dropped.y - dropped.r <= physics.TOP_Y + 4, '新投入的心心应从瓶口落下')

  for (let i = 0; i < 90; i += 1) physics.step(world)
  assert.ok(dropped.y > physics.TOP_Y + 60, '自由落体后应沉入瓶底区域')

  const keBefore = world.hearts.reduce((s, h) => s + h.vx * h.vx + h.vy * h.vy, 0)
  physics.shake(world, 10)
  const keAfter = world.hearts.reduce((s, h) => s + h.vx * h.vx + h.vy * h.vy, 0)
  assert.ok(keAfter > keBefore + 50, '晃动应注入显著动能')

  // 稳定后检验两两刚体无严重穿模
  for (let i = 0; i < 80; i += 1) physics.step(world)
  for (let i = 0; i < world.hearts.length; i += 1) {
    for (let j = i + 1; j < world.hearts.length; j += 1) {
      const a = world.hearts[i]
      const b = world.hearts[j]
      const dist = Math.hypot(b.x - a.x, b.y - a.y)
      assert.ok(dist >= (a.r + b.r) * 0.7, `心心之间不应严重重叠: dist=${dist}, rSum=${a.r + b.r}`)
    }
  }
})
