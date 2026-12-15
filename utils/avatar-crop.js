const size = 512

// 统一用导出图片坐标计算，边缘始终覆盖圆形预览。
function draw(crop) {
  const { canvas, image, zoom } = crop
  const ratio = size / Math.min(image.width, image.height) * zoom
  const width = image.width * ratio
  const height = image.height * ratio
  const clamp = (n, max) => Math.max(-max, Math.min(max, n))
  crop.x = clamp(crop.x, (width - size) / 2)
  crop.y = clamp(crop.y, (height - size) / 2)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, size, size)
  ctx.drawImage(image, (size - width) / 2 + crop.x, (size - height) / 2 + crop.y, width, height)
}

function create(page, path) {
  return new Promise((resolve, reject) => {
    wx.createSelectorQuery().in(page).select('#crop').fields({ node: true, size: true }).exec(([res]) => {
      if (!res?.node || !res.width) return reject(new Error('暂时无法打开裁剪工具'))
      const canvas = res.node
      canvas.width = canvas.height = size
      const image = canvas.createImage()
      image.onload = () => {
        const crop = { canvas, image, scale: size / res.width, x: 0, y: 0, zoom: 1 }
        draw(crop)
        resolve(crop)
      }
      image.onerror = () => reject(new Error('无法打开图片，请重新选择'))
      image.src = path
    })
  })
}

function exportImage(crop) {
  return new Promise((resolve, reject) => {
    wx.canvasToTempFilePath({
      canvas: crop.canvas, fileType: 'jpg', quality: 0.92, destWidth: size, destHeight: size,
      success: ({ tempFilePath }) => wx.getFileSystemManager().readFile({
        filePath: tempFilePath, encoding: 'base64', success: ({ data }) => resolve(data), fail: reject
      }),
      fail: reject
    })
  })
}
module.exports = { create, draw, exportImage }
