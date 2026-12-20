// 30 distinct paw-anchored Maltese puppy idle actions + heart-earn celebration variants.
// Pure metadata + shuffle-bag scheduler so all animations run smoothly at 60fps via CSS keyframes
// with zero extra image bloat.

const PUPPY_ACTIONS = [
  // 1. 好奇张望类 (6)
  { id: 'tilt-left', name: '左歪头', category: 'curious', duration: 2200, prop: '?', propTone: 'ink' },
  { id: 'tilt-right', name: '右歪头', category: 'curious', duration: 2200, prop: '?', propTone: 'ink' },
  { id: 'double-tilt', name: '左右连歪头', category: 'curious', duration: 2600, prop: '?!', propTone: 'brand' },
  { id: 'peek-up', name: '探头张望', category: 'curious', duration: 2400, prop: '✦', propTone: 'brand' },
  { id: 'duck-shy', name: '害羞缩头', category: 'curious', duration: 2500, prop: '···', propTone: 'muted', blush: true },
  { id: 'scan-around', name: '左顾右盼', category: 'curious', duration: 2700, prop: '✦', propTone: 'ink' },

  // 2. 撒娇卖萌类 (6)
  { id: 'wiggle-happy', name: '开心摇摆', category: 'affection', duration: 2100, prop: '♡', propTone: 'brand' },
  { id: 'snuggle-rub', name: '贴边蹭蹭', category: 'affection', duration: 2400, prop: '♡', propTone: 'brand', blush: true },
  { id: 'nod-yes', name: '乖巧点头', category: 'affection', duration: 1900, prop: '✦', propTone: 'accent' },
  { id: 'double-nod', name: '连点两下头', category: 'affection', duration: 2200, prop: '✓', propTone: 'accent' },
  { id: 'paw-bounce', name: '踩奶小弹跳', category: 'affection', duration: 2300, prop: '♡', propTone: 'brand' },
  { id: 'blush-shy', name: '害羞脸红', category: 'affection', duration: 2500, prop: '♡', propTone: 'brand', blush: true },

  // 3. 活力调皮类 (6)
  { id: 'mini-hop', name: '开心小蹦', category: 'playful', duration: 1700, prop: '✦', propTone: 'brand' },
  { id: 'double-hop', name: '连续小跳两下', category: 'playful', duration: 2100, prop: '✦', propTone: 'brand' },
  { id: 'shake-fur', name: '抖毛甩甩', category: 'playful', duration: 1800, prop: '✧', propTone: 'muted' },
  { id: 'sneeze-achoo', name: '打小喷嚏', category: 'playful', duration: 2200, prop: '!', propTone: 'brand' },
  { id: 'boing-stretch', name: '弹簧伸懒腰', category: 'playful', duration: 2200, prop: '✦', propTone: 'accent' },
  { id: 'pop-surprise', name: '突然冒头', category: 'playful', duration: 1900, prop: '!', propTone: 'brand' },

  // 4. 惬意慵懒类 (6)
  { id: 'deep-breath', name: '深呼吸打盹', category: 'cozy', duration: 2800, prop: '···', propTone: 'muted', eyeMode: 'closed' },
  { id: 'sleepy-sway', name: '犯困轻晃', category: 'cozy', duration: 2900, prop: 'zZ', propTone: 'accent', eyeMode: 'closed' },
  { id: 'yawn-stretch', name: '哈欠伸懒腰', category: 'cozy', duration: 2600, prop: 'z', propTone: 'muted', eyeMode: 'closed' },
  { id: 'nap-zzz', name: '眯眼小憩', category: 'cozy', duration: 3000, prop: 'zZ', propTone: 'accent', eyeMode: 'closed' },
  { id: 'sunbathe-lean', name: '晒太阳歪靠', category: 'cozy', duration: 2700, prop: '☀', propTone: 'brand', blush: true, eyeMode: 'closed' },
  { id: 'hum-music', name: '摇头哼歌', category: 'cozy', duration: 2600, prop: '♪', propTone: 'accent' },

  // 5. 情绪互动类 (6)
  { id: 'heart-wink', name: '比心眨眼', category: 'social', duration: 2200, prop: '♡', propTone: 'brand', blush: true, eyeMode: 'wink-right' },
  { id: 'star-sparkle', name: '星星眼期待', category: 'social', duration: 2300, prop: '✦', propTone: 'brand' },
  { id: 'sniff-curious', name: '凑近嗅嗅', category: 'social', duration: 2100, prop: '···', propTone: 'ink' },
  { id: 'cheer-sway', name: '挥舞加油摇', category: 'social', duration: 2200, prop: '♪', propTone: 'brand' },
  { id: 'pout-puff', name: '鼓腮小傲娇', category: 'social', duration: 2200, prop: '哼', propTone: 'ink', blush: true },
  { id: 'spin-wobble', name: '欢快扭摆', category: 'social', duration: 2100, prop: '✦', propTone: 'accent' }
]

const CELEBRATE_VARIANTS = [
  { id: 'celebrate-hop', duration: 1950, eyeMode: 'wink-right' },
  { id: 'celebrate-wiggle', duration: 1950, eyeMode: 'wink-left' },
  { id: 'celebrate-spin', duration: 1950, eyeMode: 'wink-right' }
]

const INTERACTION_REACTIONS = {
  pat: { actionId: 'wiggle-happy', duration: 1650, prop: '✦', propTone: 'brand', blush: true, eyeMode: 'wink-right' },
  pluck: { actionId: 'mini-hop', duration: 1550, prop: '♪', propTone: 'brand', blush: true, eyeMode: 'wink-left' },
  postcard: { actionId: 'heart-wink', duration: 1850, prop: '♡', propTone: 'brand', blush: true, eyeMode: 'wink-right' },
  mood: { actionId: 'nod-yes', duration: 1500, prop: '✦', propTone: 'accent', blush: true, eyeMode: 'blink' },
  status: { actionId: 'double-nod', duration: 1550, prop: '✓', propTone: 'accent', blush: false, eyeMode: 'blink' },
  switch: { actionId: 'scan-around', duration: 1350, prop: '', propTone: 'ink', blush: false, eyeMode: 'blink' },
  rain: { actionId: 'cheer-sway', duration: 2100, prop: '✦', propTone: 'brand', blush: true, eyeMode: 'happy-squint' }
}

function shuffleList(items, rng = Math.random) {
  const arr = items.slice()
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
  return arr
}

function createActionBag(rng = Math.random) {
  let queue = []
  let lastId = ''

  return {
    next() {
      if (!queue.length) {
        queue = shuffleList(PUPPY_ACTIONS, rng)
        // Avoid immediate back-to-back repeat across bag boundaries
        if (lastId && queue.length > 1 && queue[0].id === lastId) {
          const swapIdx = 1 + Math.floor(rng() * (queue.length - 1))
          const tmp = queue[0]
          queue[0] = queue[swapIdx]
          queue[swapIdx] = tmp
        }
      }
      const picked = queue.shift()
      lastId = picked.id
      return picked
    },
    size() {
      return PUPPY_ACTIONS.length
    }
  }
}

function pickCelebrateVariant(rng = Math.random) {
  return CELEBRATE_VARIANTS[Math.floor(rng() * CELEBRATE_VARIANTS.length)] || CELEBRATE_VARIANTS[0]
}

module.exports = {
  PUPPY_ACTIONS,
  CELEBRATE_VARIANTS,
  INTERACTION_REACTIONS,
  createActionBag,
  pickCelebrateVariant
}
