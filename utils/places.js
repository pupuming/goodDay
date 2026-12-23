const privacy = require('./privacy')

function hasCoordinates(place) {
  return Number.isFinite(place?.latitude) && Math.abs(place.latitude) <= 90
    && Number.isFinite(place?.longitude) && Math.abs(place.longitude) <= 180
}

function samePlace(first, second) {
  if (!first || !second) return false
  if (first.id && first.id === second.id) return true
  return first.name === second.name && hasCoordinates(first) && hasCoordinates(second)
    && Math.abs(first.latitude - second.latitude) < 0.0001
    && Math.abs(first.longitude - second.longitude) < 0.0001
}

function fromMapSelection(result) {
  if (!hasCoordinates(result)) return null
  const { latitude, longitude } = result
  const address = result.address?.trim() || ''
  const name = result.name?.trim() || address || '地图选点'
  // The native picker returns no place category. Keep clear city/province results as areas.
  const parentRegion = address.endsWith(name) ? address.slice(0, -name.length) : null
  const isRegion = /^[\u4e00-\u9fff]+(?:市|省|自治州|自治区|特别行政区)$/.test(name)
    && (parentRegion === '' || /^(?:[\u4e00-\u9fff]+)(?:省|自治区)$/.test(parentRegion || ''))
  return {
    id: `map-${latitude.toFixed(6)},${longitude.toFixed(6)}-${name}`,
    name,
    address,
    latitude,
    longitude,
    type: isRegion ? '区域' : '地点'
  }
}

function showLocationFailure(error) {
  const message = error?.errMsg || ''
  if (/cancel/i.test(message)) return
  if (/auth deny|authorize no response|scope\.userLocation.*denied/i.test(message)) {
    wx.showModal({
      title: '需要位置权限',
      content: '请在小程序设置中允许使用位置信息，然后重新打开地图。',
      confirmText: '去设置',
      success: result => { if (result.confirm) wx.openSetting() }
    })
    return
  }
  wx.showToast({ title: '暂时无法打开地图，请稍后重试', icon: 'none' })
}

function chooseEventPlace(previous, onSelect, onClose) {
  const center = hasCoordinates(previous) ? { latitude: previous.latitude, longitude: previous.longitude } : {}
  privacy.requirePrivacyAuthorization().then(allowed => {
    if (!allowed) {
      wx.showToast({ title: '同意隐私保护指引后才能选择地点', icon: 'none' })
      onClose?.()
      return
    }
    wx.chooseLocation({
      ...center,
      success(result) {
        const place = fromMapSelection(result)
        if (place) {
          if (samePlace(previous, place)) {
            place.id = previous.id || place.id
            place.type = previous.type || place.type
          }
          onSelect(place)
        } else {
          wx.showToast({ title: '未能获取地点坐标，请重新选择', icon: 'none' })
        }
      },
      fail: showLocationFailure,
      complete: onClose
    })
  }).catch(() => {
    wx.showToast({ title: '隐私授权失败，请重试', icon: 'none' })
    onClose?.()
  })
}

function destinationImage(event) {
  const title = String(event.title || '')
  const stops = (event.stops || []).slice().sort((left, right) => (left.order || 0) - (right.order || 0))
  const locations = [...stops.map(stop => stop.name), event.location?.name, event.location?.address]
    .filter(Boolean).join(' ')
  const detail = title + ' ' + locations
  if (/迪士尼|Disney/i.test(detail)) return '/assets/destinations/disney-castle.jpg'
  if (/外滩/i.test(detail)) return '/assets/destinations/shanghai-bund.jpg'
  if (/灵隐/i.test(detail)) return '/assets/destinations/lingyin.jpg'
  if (/西湖/i.test(detail)) return '/assets/destinations/west-lake.jpg'
  if (/鼓浪屿/i.test(detail)) return '/assets/destinations/gulangyu.jpg'
  if (/厦门/i.test(detail)) return '/assets/destinations/xiamen-ring.jpg'
  if (/上海/i.test(detail)) return '/assets/destinations/shanghai-bund.jpg'
  if (/杭州/i.test(detail)) return '/assets/destinations/west-lake.jpg'
  if (/海边|看海|海岛/.test(title)) return '/assets/travel/ocean-memory.jpg'
  if (/徒步|登山|爬山|山顶/.test(title)) return '/assets/travel/mountain-memory.jpg'
  return '/assets/travel/travel-hero.jpg'
}

module.exports = { chooseEventPlace, samePlace, destinationImage, hasCoordinates }
