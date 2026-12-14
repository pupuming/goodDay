// 云函数单独打包，两个运行环境共用同一份规则，由测试校验副本。
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter
  ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null

function characters(value) {
  if (segmenter) return Array.from(segmenter.segment(value), part => part.segment)
  // 旧微信内核兼容组合音标、肤色、国旗及 ZWJ 表情。
  const clusters = []
  let regional = false
  for (const char of Array.from(value)) {
    const n = char.codePointAt(0)
    const flag = n >= 0x1f1e6 && n <= 0x1f1ff
    const mark = /[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u200d\u20d0-\u20ff\ufe00-\ufe0f\ufe20-\ufe2f]/.test(char)
      || (n >= 0x1f3fb && n <= 0x1f3ff) || (n >= 0xe0020 && n <= 0xe007f)
    const i = clusters.length - 1
    if (i >= 0 && (mark || clusters[i].endsWith('\u200d') || (flag && regional))) clusters[i] += char
    else clusters.push(char)
    regional = flag && !regional
  }
  return clusters
}

function nickname(raw) {
  const name = typeof raw === 'string' ? raw.trim() : ''
  const length = characters(name).length
  let error = ''
  if (!/[^\s\u200b-\u200f\u2060\ufeff\ufe00-\ufe0f]/.test(name)) error = '昵称不能为空'
  else if (/[\x00-\x1f\x7f\u2028-\u202e\u2066-\u2069]/.test(raw)) error = '昵称不能包含换行或控制字符'
  else if (length > 8 || name.length > 256) error = '昵称最多 8 个字符'
  return { name, length, error }
}
module.exports = { nickname, characters }
