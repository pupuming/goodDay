function resolveEventId(routeId, activeId, events) {
  const ids = (events || []).map(event => event.id)
  if (routeId) return ids.includes(routeId) ? routeId : ''
  if (activeId && ids.includes(activeId)) return activeId
  return ids[0] || ''
}

function resolveComposerTarget(events, targetId, selectedGroupId) {
  const available = events || []
  if (targetId && available.some(event => event.id === targetId)) return targetId
  return selectedGroupId && available.some(event => event.id === selectedGroupId) ? selectedGroupId : ''
}

module.exports = { resolveEventId, resolveComposerTarget }
