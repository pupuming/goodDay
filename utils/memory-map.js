const date = require('./date')

const DEFAULT_CENTER = { latitude: 35.8, longitude: 104.2 }
// 地图业务状态与《色彩规范.md》一致：完成使用蓝紫，待完成使用中性灰。
const MAP_COLORS = { completed: '#5B6CFF', pending: '#A0A0A0' }
const REGION_RADIUS = 20000
const REGION_TYPES = ['城市', '区域', '地区', '省份']

function coordinates(location) {
  const { latitude, longitude } = location
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90) return null
  if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) return null
  return { latitude, longitude }
}

function eventLocations(event) {
  const stops = event.stops || []
  const orderedStops = stops.every(stop => Number.isFinite(stop.order))
    ? [...stops].sort((first, second) => first.order - second.order)
    : stops
  const locations = orderedStops.length ? orderedStops : event.location ? [event.location] : []
  return locations.map(location => ({
    name: location.name || location.address || '未命名地点',
    point: coordinates(location),
    isRegion: REGION_TYPES.includes(location.type),
    radius: location.radius
  }))
}

function buildMemoryEvents(events, userId, now = Date.now()) {
  return events.filter(event => event.memberIds?.includes(userId)).map(event => {
    const completed = Number.isFinite(event.endAt) && event.endAt <= now
    const locations = eventLocations(event)
    const places = locations.filter(location => !location.isRegion)
    const hasPoints = places.some(place => place.point)
    const destination = event.region || (event.location && REGION_TYPES.includes(event.location.type) ? event.location : null)
    const region = !places.length && (destination
      ? { name: destination.name, point: coordinates(destination), radius: destination.radius }
      : locations.find(location => location.isRegion && location.point) || locations[0])
    const moments = completed
      ? (event.moments || []).filter(moment => !moment.deletedAt).sort((first, second) => second.createdAt - first.createdAt)
      : []
    const reflection = moments.find(moment => moment.phaseAtCreation === 'after' && moment.text?.trim())
    const photos = moments.flatMap(moment => (moment.images || []).filter(Boolean).map((src, index) => ({
      key: `${moment.id}-${index}`,
      src
    })))

    return {
      id: event.id,
      title: event.title,
      completed,
      endAt: event.endAt,
      endDay: date.businessDay(event.endAt),
      createdAt: event.createdAt || 0,
      dateRange: Number.isFinite(event.startAt) && Number.isFinite(event.endAt) ? date.durationLabel(event.startAt, event.endAt) : '',
      statusLabel: completed ? '已完成' : '待完成',
      places,
      placesLabel: places.map(place => place.name).join(' → '),
      region: region ? {
        name: region.name || '目的地',
        point: region.point,
        radius: Number.isFinite(region.radius) && region.radius > 0 ? region.radius : REGION_RADIUS
      } : null,
      hasPoints,
      reflection: reflection ? { text: reflection.text.trim(), authorName: reflection.authorName || '' } : null,
      photos
    }
  })
}

function mergeMemoryEvents(events, memories) {
  const personal = memories.map(memory => {
    const point = memory.place ? coordinates(memory.place) : null
    const day = value => value.replace(/-/g, '.')
    return {
      id: 'memory:' + memory.id, memoryId: memory.id, title: memory.title,
      completed: true, statusLabel: '已完成',
      endDay: memory.endDate, createdAt: memory.createdAt,
      dateRange: memory.startDate === memory.endDate ? day(memory.startDate) : day(memory.startDate) + ' 至 ' + day(memory.endDate),
      hasPoints: Boolean(point), places: memory.place ? [{ name: memory.place.name, point }] : [],
      placesLabel: memory.place?.name || '', coverPhotoId: memory.coverPhotoId, revision: memory.revision
    }
  })
  const completed = [...events.filter(event => event.completed), ...personal]
  completed.sort((a, b) => b.endDay.localeCompare(a.endDay) || b.createdAt - a.createdAt || a.id.localeCompare(b.id))
  return [...completed, ...events.filter(event => !event.completed)]
}

function defaultSelectedEvent(events) {
  const latestCompleted = events.reduce((latest, event) => {
    if (event.completed && (!latest || event.endAt > latest.endAt)) return event
    return latest
  }, null)
  return latestCompleted?.id || events[0]?.id || ''
}

function eventMapNote(event) {
  if (!event) return ''
  if (event.region?.point) return `${event.region.name} · 区域范围为示意`
  if (event.region) return `${event.region.name}暂无定位信息`
  if (!event.places.length) return '这个事件还没有添加地点'
  if (!event.hasPoints) return '这个事件的地点暂无坐标'
  if (event.places.some(place => !place.point)) return '部分地点暂无坐标'
  return ''
}

function regionFitPoints(region) {
  const { latitude, longitude } = region.point
  const latitudeDelta = region.radius / 111000
  const longitudeDelta = latitudeDelta / Math.max(0.01, Math.cos(latitude * Math.PI / 180))
  return [
    { latitude: Math.max(-90, latitude - latitudeDelta), longitude: Math.max(-180, longitude - longitudeDelta) },
    { latitude: Math.min(90, latitude + latitudeDelta), longitude: Math.min(180, longitude + longitudeDelta) }
  ]
}

function toMapOverlays(events) {
  const markers = []
  const polylines = []
  const circles = []
  const eventForMarker = {}
  const pointsByEvent = {}

  for (const event of events) {
    const color = event.completed ? MAP_COLORS.completed : MAP_COLORS.pending
    const callout = {
      content: `${event.title} · ${event.statusLabel}`,
      color: event.completed ? '#5B6CFF' : '#737373',
      bgColor: event.completed ? '#EEF0FF' : '#F5F5F5',
      fontSize: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: event.completed ? '#8A96FF' : '#E8E8E8',
      padding: 8,
      display: 'ALWAYS'
    }
    const fitPoints = []
    pointsByEvent[event.id] = fitPoints

    if (event.region?.point) {
      circles.push({
        ...event.region.point,
        radius: event.region.radius,
        color: '#A0A0A0',
        fillColor: '#F5F5F5',
        strokeWidth: 1
      })
      const id = markers.length + 1
      // A transparent icon hosts the event label without drawing a place marker.
      markers.push({
        id,
        ...event.region.point,
        iconPath: '/assets/map/region-label.png',
        width: 1,
        height: 1,
        callout: { ...callout, anchorY: -32 }
      })
      eventForMarker[id] = event.id
      fitPoints.push(...regionFitPoints(event.region))
      continue
    }

    let route = []
    const addRoute = () => {
      if (route.length > 1) polylines.push({ points: route, color, width: 4, dottedLine: !event.completed })
      route = []
    }
    for (const place of event.places) {
      if (!place.point) {
        addRoute()
        continue
      }

      const id = markers.length + 1
      markers.push({
        id,
        ...place.point,
        iconPath: event.completed ? '/assets/map/completed-place.png' : '/assets/map/pending-place.png',
        width: 18,
        height: 18,
        anchor: { x: 0.5, y: 0.5 },
        title: place.name,
        ...(fitPoints.length === 0 ? { callout } : {})
      })
      eventForMarker[id] = event.id
      route.push(place.point)
      fitPoints.push(place.point)
    }
    addRoute()
  }

  return { markers, polylines, circles, eventForMarker, pointsByEvent }
}

module.exports = { buildMemoryEvents, mergeMemoryEvents, defaultSelectedEvent, eventMapNote, toMapOverlays, DEFAULT_CENTER }
