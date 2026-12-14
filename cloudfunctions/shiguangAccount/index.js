const cloud = require('wx-server-sdk')
const crypto = require('crypto')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async function () {
  const { APPID, OPENID } = cloud.getWXContext()
  if (APPID !== 'wx3010a5fbe5e2a213' || !OPENID) throw new Error('微信登录身份无效')
  const id = crypto.createHash('sha256').update(APPID + ':' + OPENID).digest('hex')
  const db = cloud.database()
  const users = db.collection('users')
  const { data } = await users.where({ _id: id }).field({ _id: true }).limit(1).get()
  if (!data.length) {
    try {
      await users.add({ data: {
        _id: id,
        displayName: '',
        avatarFileId: '',
        createdAt: db.serverDate(),
        updatedAt: db.serverDate()
      } })
    } catch (error) {
      // 同一账号可在两台设备上同时首次登录。
      const existing = await users.where({ _id: id }).field({ _id: true }).limit(1).get()
      if (!existing.data.length) throw error
    }
  }
  return { userId: id }
}
