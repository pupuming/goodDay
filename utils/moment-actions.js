const store = require('./store')
const navigation = require('./navigation')

function openComments(eventId, momentId) {
  navigation.openPage(navigation.eventUrl('comments', eventId) + '&momentId=' + encodeURIComponent(momentId))
}

function confirmDeleteMoment(eventId, momentId, onDeleted) {
  wx.showModal({
    title: '删除这条动态？',
    content: '动态、照片和回应会从时间线与记忆中移除。',
    confirmText: '删除',
    confirmColor: '#ad2b55',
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
  if (wx.chooseMedia) return wx.chooseMedia(options)
  wx.chooseImage({
    count: options.count, sourceType: options.sourceType, sizeType: ['compressed'],
    success: async result => options.success({ tempFiles: result.tempFilePaths.map(tempFilePath => ({ tempFilePath })) })
  })
}

async function saveImages(eventId, paths) {
  const { upload } = require('./cloud-data')
  const files = []
  let index = 0
  let failure
  async function worker() {
    while (!failure && index < paths.length) {
      const i = index++
      try {
        if (!paths[i]) throw new Error('照片未加载')
        files[i] = await upload(eventId, paths[i])
      } catch (error) { failure = error }
    }
  }
  await Promise.all([worker(), worker()])
  if (failure) throw failure
  return files
}

module.exports = { openComments, confirmDeleteMoment, saveImages, choosePhotos }
