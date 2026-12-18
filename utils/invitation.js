const store = require('./store')
const codes = new Map()
const requests = new Map()

// 同一场相聚共用短期邀请码。移除成员会在云端递增版本，立即废弃旧码。
async function getCode(event) {
  if (Number.isFinite(event.endAt) && Date.now() >= event.endAt) return ''
  const key = event.id + ':' + event.inviteVersion
  const cached = codes.get(key)
  if (cached && cached.expiresAt > Date.now()) return cached.code
  if (!requests.has(key)) {
    const task = store.invite(event.id).then(result => {
      if (!result || result.version !== event.inviteVersion) return ''
      codes.set(key, result)
      return result.code
    }).finally(() => requests.delete(key))
    requests.set(key, task)
  }
  return requests.get(key)
}

async function prepare(page, eventId) {
  const event = store.getMemberEvent(eventId)
  const ended = Number.isFinite(event?.endAt) && Date.now() >= event.endAt
  const canInvite = !!event && !ended && event.creatorId === store.getState()?.user.id && event.memberIds.length < store.MAX_EVENT_MEMBERS
  const current = {}
  page.invitationRequest = current
  page.setData({ canInvite, invitationEnded: ended, shareEventId: eventId, shareCode: '', shareFailed: false, shareExpiresAt: 0 })
  if (!canInvite) return
  const code = await getCode(event)
  if (page.invitationRequest !== current) return
  if (store.getMemberEvent(eventId)?.inviteVersion !== event.inviteVersion) return
  const entry = codes.get(event.id + ':' + event.inviteVersion)
  page.setData({ shareCode: code, shareExpiresAt: entry?.expiresAt || 0, shareFailed: !code })
}

function card(eventId, code) {
  const event = store.getMemberEvent(eventId)
  if (!event || !code || event.creatorId !== store.getState()?.user?.id ||
      event.memberIds.length >= store.MAX_EVENT_MEMBERS ||
      (Number.isFinite(event.endAt) && Date.now() >= event.endAt)) return { title: 'gooddays', path: '/pages/home/index' }
  return {
    title: '邀请你加入「' + event.title + '」，点击即加入',
    path: '/pages/invite/index?code=' + encodeURIComponent(code),
    imageUrl: event.coverImage || '/assets/travel/travel-hero.jpg'
  }
}

function share(event) {
  if (event?.from === 'menu') return { title: 'gooddays', path: '/pages/home/index' }
  if (!this.data.shareExpiresAt || this.data.shareExpiresAt <= Date.now()) return { title: 'gooddays', path: '/pages/home/index' }
  return card(this.data.shareEventId, this.data.shareCode)
}

function retry() { return prepare(this, this.data.shareEventId) }
module.exports = { prepare, getCode, share, retry, card }
