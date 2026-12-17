const date = require('./date')

function makeCommentRow(comment, moment, userId, byId, isReply = false) {
  const reply = comment.replyToId && byId.get(comment.replyToId)
  const text = comment.deletedAt ? '评论已删除' : comment.text || ''
  const characters = Array.from(text)
  return {
    ...comment,
    isReply,
    author: moment?.authorId === comment.authorId,
    mine: comment.authorId === userId,
    avatarLabel: Array.from(comment.authorName || '友')[0],
    liked: (comment.likedBy || []).includes(userId),
    likes: (comment.likedBy || []).length,
    time: Number.isFinite(comment.createdAt) ? date.formatDate(comment.createdAt, { time: true }) : '',
    displayText: text,
    previewText: characters.length > 30 ? characters.slice(0, 30).join('') + '…' : text,
    replyName: reply && reply.id !== (comment.parentId || comment.id)
      ? (reply.deletedAt ? '已删除的评论' : reply.authorName)
      : ''
  }
}

function commentRows(moment, userId) {
  const source = (moment?.comments || []).slice()
  const byId = new Map(source.map(comment => [comment.id, comment]))
  const children = new Map()
  const roots = []
  source.forEach(comment => {
    const rootId = comment.parentId || comment.id
    if (rootId === comment.id) roots.push(comment)
    else {
      if (!children.has(rootId)) children.set(rootId, [])
      children.get(rootId).push(comment)
    }
  })
  const byTime = (a, b) => (a.createdAt || 0) - (b.createdAt || 0)
  const rows = []
  roots.sort(byTime).forEach(root => {
    if (!root.deletedAt) rows.push(makeCommentRow(root, moment, userId, byId))
    ;(children.get(root.id) || []).sort(byTime).forEach(reply => {
      rows.push(makeCommentRow(reply, moment, userId, byId, true))
    })
    children.delete(root.id)
  })
  children.forEach((replies, rootId) => {
    rows.push({ id: 'deleted-' + rootId, deletedAt: true, isReply: false, displayText: '评论已删除', previewText: '评论已删除', avatarLabel: '友' })
    replies.sort(byTime).forEach(reply => rows.push(makeCommentRow(reply, moment, userId, byId, true)))
  })
  return rows
}

function visibleCommentCount(moment) {
  return (moment?.comments || []).filter(comment => !comment.deletedAt).length
}

module.exports = { commentRows, visibleCommentCount }
