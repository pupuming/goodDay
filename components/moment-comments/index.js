const store = require('../../utils/store')
const date = require('../../utils/date')
const { newRequestId } = require('../../utils/moment-actions')
const ai = require('../../utils/ai')

function commentRows(moment, userId) {
  const comments = moment?.comments || []
  const byId = new Map(comments.map(comment => [comment.id, comment]))
  const threads = new Map()
  for (const comment of comments) {
    const root = comment.parentId || comment.id
    if (!threads.has(root)) threads.set(root, [])
    const thread = threads.get(root)
    if (comment.parentId && !byId.has(root) && !thread.length) {
      thread.push({ id: root, deletedAt: true })
    }
    const reply = byId.get(comment.replyToId)
    thread.push({
      ...comment, isReply: Boolean(comment.parentId),
      replyName: reply && reply.id !== root ? (reply.deletedAt ? '已删除的评论' : reply.authorName) : '',
      author: moment.authorId === comment.authorId, mine: comment.authorId === userId,
      avatarLabel: Array.from(comment.authorName || '友')[0],
      liked: (comment.likedBy || []).includes(userId), likes: (comment.likedBy || []).length,
      time: Number.isFinite(comment.createdAt) ? date.formatDate(comment.createdAt, { time: true }) : ''
    })
  }
  return [...threads.values()].flat()
}

Component({
  properties: { themeClass: String },
  data: {
    visible: false, keyboardHeight: 0, comments: [], profileAvatars: {},
    commentDraft: '', canSend: false, commentMode: '', commentTarget: '', targetLabel: '', commentFocus: false,
    commentBusy: false, commentReady: false, savedPendingSync: false, syncFailed: false, syncing: false
  },
  lifetimes: {
    detached() { this.detached = true }
  },
  methods: {
    open(eventId, momentId) {
      if (!eventId || !momentId || this.data.visible) return
      this.ownerPage = getCurrentPages().slice(-1)[0]
      this.openSession = {}
      this.resetCommentInput()
      this.setData({ visible: true, commentEventId: eventId, commentMomentId: momentId, syncFailed: false, syncing: false, savedPendingSync: false })
      this.refreshComments()
      this.triggerEvent('visibilitychange', { visible: true })
    },

    close() {
      if (!this.data.visible || this.data.commentBusy) return
      this.resetCommentInput()
      this.setData({ visible: false, keyboardHeight: 0, comments: [], profileAvatars: {} })
      this.profileAvatarKeys = new Map()
      this.triggerEvent('visibilitychange', { visible: false })
    },

    keepOpen() {},

    onKeyboardHeightChange(event) {
      if (this.data.visible) this.setData({ keyboardHeight: event.detail.height || 0 })
    },

    onCommentBlur() {
      this.setData({ keyboardHeight: 0, commentFocus: false })
    },

    sync(synced) {
      if (this.detached || !this.data.visible) return
      this.setData({ syncFailed: !synced, savedPendingSync: !synced && this.data.savedPendingSync })
      if (synced) this.refreshComments()
      else {
        this.profileAvatarKeys = new Map()
        this.setData({ comments: [], profileAvatars: {}, commentReady: false, commentContext: '', visibleCommentCount: 0 })
      }
    },

    async retrySync() {
      if (this.data.syncing) return
      const session = this.openSession
      this.setData({ syncing: true })
      const synced = await store.refresh()
      if (this.detached || !this.data.visible || session !== this.openSession) return
      this.setData({ syncing: false })
      this.sync(synced)
      if (synced) this.triggerEvent('change', { resynced: true })
    },

    applyWriteResult(saved, updateParent = false) {
      if (saved.refreshRequired && !saved.state) {
        this.setData({ savedPendingSync: true })
        this.sync(false)
        return
      }
      this.refreshComments()
      if (updateParent) this.triggerEvent('change')
    },

    refreshComments() {
      if (!this.data.visible || this.detached) return
      const { commentEventId, commentMomentId } = this.data
      const event = store.getMemberEvent(commentEventId)
      const moment = event?.moments?.find(item => item.id === commentMomentId && !item.deletedAt)
      const comments = commentRows(moment, store.getState()?.user?.id)
      this.setData({ comments, visibleCommentCount: comments.filter(comment => !comment.deletedAt).length, commentReady: Boolean(moment), commentContext: event?.title || '' })
      const ids = comments.filter(item => item.authorId && !item.authorRemoved).map(item => item.authorId)
      store.showAvatars?.(this, ids, () => !this.detached && this.data.visible && getCurrentPages().slice(-1)[0] === this.ownerPage)
    },

    onCommentInput(event) {
      const commentDraft = event.detail.value
      this.setData({ commentDraft, canSend: Boolean(commentDraft.trim()) })
    },

    chooseCommentTarget(event) {
      if (this.data.commentBusy || !this.data.commentReady) return
      const { id, mode } = event.currentTarget.dataset
      const comment = this.data.comments.find(item => item.id === id)
      if (!comment || comment.deletedAt || (mode === 'edit' && !comment.mine)) return
      this.commentRequestId = ''
      this.setData({ commentTarget: id, commentMode: mode, targetLabel: comment.authorName,
        commentDraft: mode === 'edit' ? comment.text : '', canSend: mode === 'edit', commentFocus: true })
    },

    resetCommentInput() {
      this.commentRequestId = ''
      this.setData({ commentDraft: '', canSend: false, commentMode: '', commentTarget: '', targetLabel: '', commentFocus: false })
    },

    async submitComment() {
      const { commentEventId, commentMomentId, commentDraft, commentMode, commentTarget } = this.data
      const text = (commentDraft || '').trim()
      if (!text || this.data.commentBusy) return
      const user = store.getState()?.user
      if (!user || !this.data.commentReady) return
      const requestId = this.commentRequestId ||= newRequestId()
      this.setData({ commentBusy: true })
      try {
        const saved = commentMode === 'edit'
          ? await store.updateMomentComment(commentEventId, commentMomentId, commentTarget, user.id, text)
          : await store.addMomentComment(commentEventId, commentMomentId, { id: user.id, name: user.name }, text, commentTarget || '', requestId)
        if (saved && !this.detached) {
          this.resetCommentInput()
          this.applyWriteResult(saved, true)
          if (commentMode !== 'edit' && commentEventId) {
            ai.claimHeartTask({ eventId: commentEventId, taskType: 'social' }).catch(() => {})
          }
        }
      } finally { if (!this.detached) this.setData({ commentBusy: false }) }
    },

    async likeComment(event) {
      if (this.data.commentBusy) return
      const comment = this.data.comments.find(item => item.id === event.currentTarget.dataset.id)
      if (!comment || comment.deletedAt || !this.data.commentReady) return
      this.setData({ commentBusy: true })
      try {
        const saved = await store.setCommentLike(this.data.commentEventId, this.data.commentMomentId, comment.id, !comment.liked)
        if (saved && !this.detached) this.applyWriteResult(saved)
      } finally { if (!this.detached) this.setData({ commentBusy: false }) }
    },

    deleteComment(event) {
      const id = event.currentTarget.dataset.id
      const comment = this.data.comments.find(item => item.id === id)
      if (!comment?.mine || comment.deletedAt || this.data.commentBusy || this.confirmingDelete) return
      const { commentEventId, commentMomentId } = this.data
      const session = this.openSession
      this.confirmingDelete = true
      wx.showModal({ title: '删除这条评论？', confirmText: '删除', confirmColor: '#ED4956',
        success: async result => {
          if (!result.confirm || this.detached || session !== this.openSession || !this.data.visible || this.data.commentBusy || !this.data.commentReady) return
          this.setData({ commentBusy: true })
          try {
            const saved = await store.deleteMomentComment(commentEventId, commentMomentId, id, store.getState()?.user?.id)
            if (saved && !this.detached) {
              if (id === this.data.commentTarget) this.resetCommentInput()
              this.applyWriteResult(saved, true)
            }
          } finally { if (!this.detached) this.setData({ commentBusy: false }) }
        },
        complete: () => { this.confirmingDelete = false }
      })
    }
  }
})
