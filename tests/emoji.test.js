const test = require('node:test')
const assert = require('node:assert/strict')
const { renderEmoji, firstGrapheme, splitGraphemes } = require('../utils/emoji')

test('renderEmoji 转换常见微信表情短码并保留普通方括号和原生 Emoji', () => {
  assert.equal(renderEmoji('快来看美女[哇]'), '快来看美女🤩')
  assert.equal(renderEmoji('太开心了[偷笑][玫瑰][爱心]✨'), '太开心了🤭🌹❤️✨')
  assert.equal(renderEmoji('[捂脸] 真的很好笑 [破涕为笑]'), '🤦 真的很好笑 😂')
  assert.equal(renderEmoji('[未定义标签] 保持原样'), '[未定义标签] 保持原样')
  assert.equal(renderEmoji(''), '')
})

test('firstGrapheme 与 splitGraphemes 正确保留组合 Emoji 与微信短码首字', () => {
  assert.equal(firstGrapheme('👸🏻铭铭'), '👸🏻')
  assert.equal(firstGrapheme('[哇]出发啦'), '🤩')
  assert.equal(firstGrapheme('  ', '友'), '友')
  assert.equal(splitGraphemes('星星✨[哇]').length, 4)
})
