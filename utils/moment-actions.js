const store = require('./store')
const privacy = require('./privacy')

const MODERATION_QUOTA_ERROR = '微信内容审核繁忙，请稍后重试，草稿已保留'

function isModerationQuotaError(error) {
  return /审核请求频率受限|审核额度已用完|审核次数暂时用完|内容审核繁忙/.test(error?.message || '')
}

function publishError(error) {
  if (isModerationQuotaError(error)) {
    wx.showToast({ title: MODERATION_QUOTA_ERROR, icon: 'none', duration: 3000 })
    return
  }
  wx.showToast({ title: error?.message || '云端保存失败，请重试', icon: 'none' })
}

function confirmDeleteMoment(eventId, momentId, onDeleted) {
  wx.showModal({
    title: '删除这条动态？',
    content: '动态、照片和回应会从时间线与记忆中移除。',
    confirmText: '删除',
    confirmColor: '#ED4956',
    success: async result => {
      if (!result.confirm) return
      if (await store.deleteMoment(eventId, momentId, store.getState()?.user?.id)) {
        onDeleted()
        wx.showToast({ title: '动态已删除', icon: 'success' })
      } else {
        wx.showToast({ title: '动态删除失败', icon: 'none' })
      }
    }
  })
}

function choosePhotos(options) {
  const handleFailure = error => {
    if (/cancel/i.test(error?.errMsg || '')) return options.fail?.(error)
    const message = error?.errMsg || ''
    if (/auth deny|authorize no response|permission denied|privacy/i.test(message)) wx.showModal({ title: '需要照片权限', content: '请在小程序设置中允许使用照片或相机，然后重新选择。', confirmText: '去设置', success: result => { if (result.confirm) wx.openSetting() } })
    else wx.showToast({ title: '无法读取照片，请重试', icon: 'none' })
    options.fail?.(error)
  }
  privacy.requirePrivacyAuthorization().then(allowed => {
    if (!allowed) {
      wx.showToast({ title: '同意隐私保护指引后才能选择照片', icon: 'none' })
      options.complete?.()
      return
    }
    const next = { ...options, fail: handleFailure }
    if (wx.chooseMedia) return wx.chooseMedia(next)
    wx.chooseImage({
      count: options.count, sourceType: options.sourceType, sizeType: ['compressed'], fail: handleFailure, complete: options.complete,
      success: result => next.success({ tempFiles: result.tempFilePaths.map(tempFilePath => ({ tempFilePath })) })
    })
  }).catch(() => {
    wx.showToast({ title: '隐私授权失败，请重试', icon: 'none' })
    options.complete?.()
  })
}

async function saveImages(eventId, paths, requestId) {
  if (!paths.length) return []
  const { upload } = require('./cloud-data')
  const files = []
  for (const path of paths) {
    if (!path) throw new Error('照片未加载')
    files.push(await upload(eventId, path, requestId))
  }
  return [...new Set(files)]
}

function newRequestId() {
  return Date.now() + '-' + Math.random().toString(36).slice(2, 12)
}

async function setMomentLike(page, eventId, moment, render) {
  if (!moment || page.momentLikeBusy) return
  page.momentLikeBusy = true
  try {
    if (await store.setMomentLike(eventId, moment.id, !moment.liked)) render()
  } finally { page.momentLikeBusy = false }
}

module.exports = { newRequestId, setMomentLike, confirmDeleteMoment, saveImages, choosePhotos, isModerationQuotaError, publishError }
