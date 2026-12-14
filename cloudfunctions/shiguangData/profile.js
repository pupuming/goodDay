const { nickname } = require('./nickname')

function publicProfile(uid, user, label) {
  return { id: uid, name: user?.displayName || label(uid), avatarVersion: user?.avatarVersion || '' }
}

// 只接受裁剪器输出的 512×512 JPEG。内容审核另行执行。
function validAvatar(value) {
  if (typeof value !== 'string' || value.length > 682668 || !/^\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(value)) return false
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length > 500 * 1024 || bytes.toString('base64') !== value || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return false
  let square = false
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 255;) {
    const marker = bytes[i + 1]
    const length = bytes.readUInt16BE(i + 2)
    if (length < 2 || i + 2 + length >= bytes.length - 2) return false
    if (marker === 0xc0 || marker === 0xc2) {
      square = length >= 8 && bytes.readUInt16BE(i + 5) === 512 && bytes.readUInt16BE(i + 7) === 512
    }
    if (marker === 0xda) return square
    i += length + 2
  }
  return false
}

async function profileAction({ db, uid, openid, action, args, check, label, securityCheck, checkImage, randomId }) {
  const users = db.collection('users')
  if (action === 'avatar') {
    const { data } = await users.doc(uid).get()
    check(data?.avatarContent && data.avatarVersion === args[0], '头像已更新，请刷新')
    return { content: data.avatarContent, version: data.avatarVersion, id: uid }
  }
  const [field, value] = args
  check(args.length === 2 && (field === 'name' || field === 'avatar'), '请重新编辑资料')
  const patch = {}
  if (field === 'name') {
    check(typeof value === 'string' && value.length <= 256, '请输入 1–8 个字符')
    const result = nickname(value)
    check(!result.error, result.error)
    await securityCheck('msgSecCheck', { openid, version: 2, scene: 1, content: result.name })
    patch.displayName = result.name
  } else {
    if (value !== '') {
      check(validAvatar(value), '头像格式无效或超过 500 KB')
      await checkImage(value)
    }
    // 头像与版本同一次写入，替换和恢复默认都不会遗留旧文件。
    patch.avatarVersion = value ? randomId() : ''
    patch.avatarContent = value
    patch.avatarFileId = ''
  }
  const updated = await users.doc(uid).update({ data: { ...patch, updatedAt: db.serverDate() } })
  check(updated.stats.updated === 1, '账号尚未就绪，请重新登录')
  return field === 'name' ? { id: uid, name: patch.displayName } : { id: uid, avatarVersion: patch.avatarVersion }
}
module.exports = { publicProfile, profileAction }
