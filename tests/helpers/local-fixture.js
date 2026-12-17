function seedLocalStore(store) {
  const user = { id: 'test-owner', name: '测试账号', avatar: '' }
  const companion = { id: 'test-companion', name: '测试搭子', avatar: '' }
  const event = {
    id: 'fixture-event', title: '测试相聚', subtitle: '测试相聚', creatorId: user.id,
    memberIds: [user.id, companion.id], startAt: 500, endAt: 1000, visibility: 'members',
    stops: [], coverImage: '/assets/travel/travel-hero.jpg', anticipationCount: 86,
    prepItems: [{ id: 'camera', title: '相机', completed: false }],
    memberStatuses: [], memberColors: {}, anticipationScores: {}, createdAt: 1,
    moments: [
      { id: 'moment-1', authorId: user.id, authorName: user.name, text: '测试动态', phaseAtCreation: 'before', createdAt: 1, images: [], likedBy: [], comments: [] },
      { id: 'moment-companion', authorId: companion.id, authorName: companion.name, text: '测试回复', phaseAtCreation: 'before', createdAt: 2, images: [], likedBy: [], comments: [] }
    ]
  }
  const memoryEvent = {
    ...event, id: 'fixture-memory-event', title: '测试回忆', subtitle: '测试回忆', startAt: 100, endAt: 200,
    moments: [], prepItems: [], memberStatuses: []
  }
  store.saveState({ user, companions: [companion], events: [event, memoryEvent], memories: [
    { id: memoryEvent.id, eventId: memoryEvent.id, title: memoryEvent.title, startAt: memoryEvent.startAt, endAt: memoryEvent.endAt, places: [], coordinates: [] }
  ], moods: [] })
  return user
}
module.exports = { seedLocalStore }
