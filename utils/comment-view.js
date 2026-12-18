const date = require('./date')
const { renderEmoji, splitGraphemes, firstGrapheme } = require('./emoji')

function formatRelativeTime(timestamp) {
  if (!Number.isFinite(timestamp)) return ''
  const minutes = Math.floor((Date.now() - timestamp) / 60000)
  if (minutes >= 0 && minutes < 1) return '刚刚'
  if (minutes >= 1 && minutes < 60) return `${minutes}分钟前`
  if (minutes >= 60 && minutes < 1440) return `${Math.floor(minutes / 60)}小时前`
  return date.formatDate(timestamp, { time: true })
}

function makeCommentRow(comment, moment, userId, byId, isReply = false) {
  const reply = comment.replyToId && byId.get(comment.replyToId)
  const text = comment.deletedAt ? '评论已删除' : renderEmoji(comment.text || '')
  const characters = splitGraphemes(text)
  const authorName = renderEmoji(comment.authorName || '朋友')
  return {
    ...comment,
    authorName,
    isReply,
    author: moment?.authorId === comment.authorId,
    mine: comment.authorId === userId,
    avatarLabel: firstGrapheme(authorName, '友'),
    liked: (comment.likedBy || []).includes(userId),
    likes: (comment.likedBy || []).length,
    time: Number.isFinite(comment.createdAt) ? date.formatDate(comment.createdAt, { time: true }) : '',
    relativeTime: formatRelativeTime(comment.createdAt),
    displayText: text,
    previewText: characters.length > 30 ? characters.slice(0, 30).join('') + '…' : text,
    replyName: reply && reply.id !== (comment.parentId || comment.id)
      ? (reply.deletedAt ? '已删除的评论' : renderEmoji(reply.authorName || '朋友'))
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
    const replies = (children.get(root.id) || []).filter(reply => !reply.deletedAt).sort(byTime)
    if (!root.deletedAt) {
      rows.push(makeCommentRow(root, moment, userId, byId))
      replies.forEach(reply => rows.push(makeCommentRow(reply, moment, userId, byId, true)))
    } else if (replies.length) {
      rows.push({ id: root.id, deletedAt: true, isReply: false, displayText: '该评论已删除', previewText: '该评论已删除', avatarLabel: '友' })
      replies.forEach(reply => rows.push(makeCommentRow(reply, moment, userId, byId, true)))
    }
    children.delete(root.id)
  })
  children.forEach((replies, rootId) => {
    const visibleReplies = replies.filter(reply => !reply.deletedAt).sort(byTime)
    if (!visibleReplies.length) return
    rows.push({ id: 'deleted-' + rootId, deletedAt: true, isReply: false, displayText: '该评论已删除', previewText: '该评论已删除', avatarLabel: '友' })
    visibleReplies.forEach(reply => rows.push(makeCommentRow(reply, moment, userId, byId, true)))
  })
  return rows
}

function commentThreads(moment, userId) {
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
  const threads = []
  roots.sort(byTime).forEach(root => {
    const replies = (children.get(root.id) || [])
      .filter(reply => !reply.deletedAt)
      .sort(byTime)
      .map(reply => makeCommentRow(reply, moment, userId, byId, true))
    if (!root.deletedAt) {
      threads.push({ ...makeCommentRow(root, moment, userId, byId, false), replies, replyCount: replies.length })
    } else if (replies.length) {
      threads.push({
        id: root.id, deletedAt: true, isReply: false, displayText: '该评论已删除',
        previewText: '该评论已删除', avatarLabel: '友', replies, replyCount: replies.length
      })
    }
    children.delete(root.id)
  })
  children.forEach((rawReplies, rootId) => {
    const replies = rawReplies.filter(reply => !reply.deletedAt).sort(byTime).map(reply => makeCommentRow(reply, moment, userId, byId, true))
    if (!replies.length) return
    threads.push({
      id: 'deleted-' + rootId, deletedAt: true, isReply: false, displayText: '该评论已删除',
      previewText: '该评论已删除', avatarLabel: '友', replies, replyCount: replies.length
    })
  })
  return threads
}

function visibleCommentCount(moment) {
  return (moment?.comments || []).filter(comment => !comment.deletedAt).length
}

module.exports = { commentRows, commentThreads, visibleCommentCount }
