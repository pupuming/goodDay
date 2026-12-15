const store = require('./store')

function commentRows(moment, userId) {
  const comments = moment?.comments || []
  const byId = new Map(comments.map(comment => [comment.id, comment]))
  const threads = new Map()
  for (const comment of comments) {
    const root = comment.parentId || comment.id
    if (!threads.has(root)) threads.set(root, [])
    const reply = byId.get(comment.replyToId)
    const date = new Date(comment.createdAt)
    threads.get(root).push({
      ...comment, isReply: Boolean(comment.parentId && byId.has(comment.parentId)),
      replyName: reply && reply.id !== root ? reply.authorName : '',
      author: moment.authorId === comment.authorId, mine: comment.authorId === userId,
      avatarLabel: Array.from(comment.authorName || '友')[0],
      liked: (comment.likedBy || []).includes(userId), likes: (comment.likedBy || []).length,
      time: Number.isFinite(date.getTime()) ? (date.getMonth() + 1) + '月' + date.getDate() + '日 ' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0') : ''
    })
  }
  return [...threads.values()].flat()
}

module.exports = {
  refreshComments() {
    const { commentEventId, commentMomentId } = this.data
    const event = store.getMemberEvent(commentEventId)
    const moment = event?.moments?.find(item => item.id === commentMomentId && !item.deletedAt)
    const comments = commentRows(moment, store.getState()?.user?.id)
    this.setData({ comments, commentReady: Boolean(moment), commentContext: event?.title || '' })
    const ids = [...(this.data.moments || []), ...comments].map(item => item.authorId)
    store.showAvatars?.(this, ids)
  },

  onCommentInput(event) { this.setData({ commentDraft: event.detail.value }) },

  chooseCommentTarget(event) {
    if (this.data.commentBusy) return
    const { id, mode } = event.currentTarget.dataset
    const comment = this.data.comments.find(item => item.id === id)
    if (!comment || (mode === 'edit' && !comment.mine)) return
    this.setData({ commentTarget: id, commentMode: mode, targetLabel: comment.authorName,
      commentDraft: mode === 'edit' ? comment.text : '', commentFocus: true })
  },

  resetCommentInput() {
    this.setData({ commentDraft: '', commentMode: '', commentTarget: '', targetLabel: '', commentFocus: false })
  },

  async submitComment() {
    const { commentEventId, commentMomentId, commentDraft, commentMode, commentTarget } = this.data
    const text = (commentDraft || '').trim()
    if (!text || this.data.commentBusy) return
    const user = store.getState().user
    this.setData({ commentBusy: true })
    try {
      const saved = commentMode === 'edit'
        ? await store.updateMomentComment(commentEventId, commentMomentId, commentTarget, user.id, text)
        : await store.addMomentComment(commentEventId, commentMomentId, { id: user.id, name: user.name }, text, commentTarget || '')
      if (saved) {
        this.resetCommentInput()
        this.load()
      }
    } finally { this.setData({ commentBusy: false }) }
  },

  async likeComment(event) {
    if (this.data.commentBusy) return
    const comment = this.data.comments.find(item => item.id === event.currentTarget.dataset.id)
    if (!comment) return
    this.setData({ commentBusy: true })
    try {
      if (await store.setCommentLike(this.data.commentEventId, this.data.commentMomentId, comment.id, !comment.liked)) this.refreshComments()
    } finally { this.setData({ commentBusy: false }) }
  },

  deleteComment(event) {
    const id = event.currentTarget.dataset.id
    if (this.data.commentBusy) return
    wx.showModal({ title: '删除这条评论？', confirmText: '删除', confirmColor: '#ED4956',
      success: async result => {
        if (!result.confirm || this.data.commentBusy) return
        this.setData({ commentBusy: true })
        try {
          if (await store.deleteMomentComment(this.data.commentEventId, this.data.commentMomentId, id, store.getState().user.id)) {
            if (id === this.data.commentTarget) this.resetCommentInput()
            this.load()
          }
        } finally { this.setData({ commentBusy: false }) }
      }
    })
  }
}
