const ai = require('../../utils/ai')
const store = require('../../utils/store')
const themeManager = require('../../utils/theme-manager')

const WELCOME_MSG = {
  id: 'msg-welcome',
  role: 'ai',
  text: '你好呀，我是趴在卡片上的云朵小精灵 ✦ 可以随时问我大家的相聚进度与心情、抽今日群任务、画宫崎骏风封面，发「放烟花」「噗噗」「流星雨」「贴贴」还能给搭子埋跨端彩蛋！'
}

function activeEventContext() {
  const state = store.getState()
  const userId = state?.user?.id || ''
  const activeId = store.getActiveEventId?.() || ''
  const events = store.getMemberEvents ? store.getMemberEvents(userId) : []
  const event = events.find(e => e.id === activeId) || events[0] || null
  const members = event ? store.getEventMembers(event) : []
  const peers = members.filter(m => m.id !== userId)
  return { userId, event, members, peers }
}

Component({
  properties: {
    themeClass: { type: String, value: '' },
    hidden: { type: Boolean, value: false }
  },
  data: {
    drawerVisible: false,
    drawerPhase: 'closed', // opening | open | closing | closed
    dragging: false,
    sheetStyle: '',
    backdropStyle: '',
    textDraft: '',
    keyboardHeight: 0,
    thinking: false,
    thinkingLabel: '正在思考中…',
    scrollAnchor: '',
    eventId: '',
    eventTitle: '',
    memberCount: 1,
    peers: [],
    selectedTargetId: '',
    messages: [WELCOME_MSG]
  },
  lifetimes: {
    detached() {
      this.detached = true
      clearTimeout(this.closeTimer)
      clearTimeout(this.openTimer)
      clearTimeout(this.effectLaunchTimer)
    }
  },
  methods: {
    noop() {},
    buildSheetStyle(offsetY = 0, kbHeight = this.data.keyboardHeight) {
      const parts = []
      if (offsetY !== 0) parts.push(`transform: translate3d(0, ${offsetY.toFixed(1)}px, 0);`)
      if (kbHeight) parts.push(`padding-bottom: ${kbHeight + 12}px;`)
      return parts.join(' ')
    },
    refreshContext() {
      const { event, members, peers } = activeEventContext()
      const eventId = event?.id || ''
      const eventTitle = event?.title || ''
      const memberCount = Math.max(1, members.length)
      const peerList = peers.map(p => ({ id: p.id, name: p.name }))
      const sig = `${eventId}|${eventTitle}|${memberCount}|${peerList.map(p => p.id + ':' + p.name).join(',')}`
      if (this.lastContextSig === sig) return eventId
      this.lastContextSig = sig
      const keepSelected = peerList.some(p => p.id === this.data.selectedTargetId) ? this.data.selectedTargetId : ''
      this.setData({
        eventId,
        eventTitle,
        memberCount,
        peers: peerList,
        selectedTargetId: keepSelected
      })
      return eventId
    },
    openDrawer() {
      clearTimeout(this.closeTimer)
      clearTimeout(this.openTimer)
      this.suspendedForEffect = false
      const eventId = this.refreshContext()
      // Silently pre-warm cloud container, DB context cache & MiniMax TLS while user reads/types
      ai.warmupAssistant(eventId)
      if (this.data.drawerVisible && this.data.drawerPhase === 'open') return
      this.setData({
        drawerVisible: true,
        drawerPhase: 'opening',
        dragging: false,
        sheetStyle: this.buildSheetStyle(0, 0),
        backdropStyle: '',
        scrollAnchor: 'ai-bottom-anchor'
      })
      this.openTimer = setTimeout(() => {
        if (this.detached || !this.data.drawerVisible) return
        this.setData({ drawerPhase: 'open', scrollAnchor: 'ai-bottom-anchor' })
      }, 24)
    },
    closeDrawer() {
      this.suspendedForEffect = false
      if (!this.data.drawerVisible || this.data.drawerPhase === 'closing') return
      clearTimeout(this.openTimer)
      clearTimeout(this.closeTimer)
      this.sheetTouch = null
      this.setData({
        drawerPhase: 'closing',
        dragging: false,
        keyboardHeight: 0,
        sheetStyle: '',
        backdropStyle: ''
      })
      this.closeTimer = setTimeout(() => {
        if (this.detached) return
        this.setData({ drawerVisible: false, drawerPhase: 'closed' })
      }, 230)
    },
    suspendForEffect() {
      if (!this.data.drawerVisible || this.data.drawerPhase === 'closing') return false
      this.suspendedForEffect = true
      clearTimeout(this.openTimer)
      clearTimeout(this.closeTimer)
      this.sheetTouch = null
      this.setData({
        drawerPhase: 'closing',
        dragging: false,
        keyboardHeight: 0,
        sheetStyle: '',
        backdropStyle: ''
      })
      this.closeTimer = setTimeout(() => {
        if (this.detached) return
        this.setData({ drawerVisible: false, drawerPhase: 'closed' })
      }, 230)
      return true
    },
    resumeAfterEffect() {
      if (!this.suspendedForEffect || this.detached) return
      this.suspendedForEffect = false
      this.openDrawer()
    },
    onSheetTouchStart(event) {
      const touch = event.touches?.[0]
      if (!touch || this.data.drawerPhase !== 'open') return
      this.sheetTouch = { y: touch.pageY, t: Date.now(), dy: 0 }
      this.setData({ dragging: true })
    },
    onSheetTouchMove(event) {
      const touch = event.touches?.[0]
      if (!touch || !this.sheetTouch) return
      const rawDy = touch.pageY - this.sheetTouch.y
      const dy = rawDy >= 0 ? rawDy : rawDy * 0.22
      this.sheetTouch.dy = dy
      const progress = Math.max(0, Math.min(1, dy / 320))
      const backdropAlpha = (0.42 * (1 - progress * 0.85)).toFixed(3)
      this.setData({
        sheetStyle: this.buildSheetStyle(dy),
        backdropStyle: `background: rgba(17,17,17,${backdropAlpha});`
      })
    },
    onSheetTouchEnd() {
      const start = this.sheetTouch
      this.sheetTouch = null
      if (!start) return
      const elapsed = Math.max(16, Date.now() - start.t)
      const velocity = start.dy / elapsed
      if (start.dy > 88 || velocity > 0.65) {
        this.closeDrawer()
      } else {
        this.setData({
          dragging: false,
          sheetStyle: this.buildSheetStyle(0),
          backdropStyle: ''
        })
      }
    },
    selectTarget(event) {
      this.setData({ selectedTargetId: event.currentTarget.dataset.id || '' })
    },
    onTextDraft(event) { this.setData({ textDraft: event.detail.value }) },
    onKeyboardChange(event) {
      const keyboardHeight = event.detail.height || 0
      this.setData({ keyboardHeight, sheetStyle: this.buildSheetStyle(0, keyboardHeight) })
    },
    onInputBlur() {
      this.setData({ keyboardHeight: 0, sheetStyle: this.buildSheetStyle(0, 0) })
    },
    tapQuickChip(event) {
      const text = event.currentTarget.dataset.text || ''
      if (!text || this.data.thinking) return
      this.dispatchTurn(text)
    },
    sendTextMessage() {
      const text = (this.data.textDraft || '').trim()
      if (!text || this.data.thinking) return
      this.setData({ textDraft: '', keyboardHeight: 0 })
      this.dispatchTurn(text)
    },
    async dispatchTurn(text) {
      if (this.data.thinking || !text) return
      this.refreshContext()
      const isDrawing = /画一张|画个|画幅|帮我画|封面|插画/.test(text)
      const userMsgId = `u-${Date.now()}`
      const nextMsgs = [...this.data.messages.slice(-16), { id: userMsgId, role: 'user', text }]
      this.setData({
        messages: nextMsgs,
        thinking: true,
        thinkingLabel: isDrawing ? '正在落笔绘制专属插画…' : '正在思考中…',
        scrollAnchor: 'ai-thinking-anchor'
      })

      const history = nextMsgs
        .filter(m => m.id !== 'msg-welcome' && m.text)
        .slice(-4)
        .map(m => ({ role: m.role, text: m.text }))

      const res = await ai.assistantTurn({
        text,
        eventId: this.data.eventId,
        targetUserIds: this.data.selectedTargetId ? [this.data.selectedTargetId] : [],
        history,
        skin: themeManager.getSkin(),
        enableVoice: false
      })

      if (this.detached) return
      this.setData({ thinking: false })

      if (!res.ok || !res.data) {
        const errMsg = res.error || '暂时连接不上 AI 助手，请稍后再试'
        const updated = [...this.data.messages, { id: `e-${Date.now()}`, role: 'ai', text: errMsg }]
        this.setData({ messages: updated, scrollAnchor: 'ai-bottom-anchor' })
        return
      }

      const data = res.data
      const aiMsgId = `a-${Date.now()}`
      const msgs = [
        ...this.data.messages,
        {
          id: aiMsgId,
          role: 'ai',
          text: data.reply || '收到啦 ✦',
          artwork: data.artwork || null,
          quest: data.quest || null
        }
      ]
      this.setData({ messages: msgs.slice(-24), scrollAnchor: 'ai-bottom-anchor' })

      if (data.uiAction?.type === 'setSkin' && data.uiAction.skin) {
        this.triggerEvent('skinchange', { skin: data.uiAction.skin })
      }
      if (data.easterEgg) {
        const eggPayload = { ...data.easterEgg, isRemote: false }
        // Let the user glimpse the AI reply, then smoothly slide the drawer down before launching the fullscreen show
        clearTimeout(this.effectLaunchTimer)
        this.suspendForEffect()
        this.effectLaunchTimer = setTimeout(() => {
          if (this.detached) return
          this.triggerEvent('playegg', eggPayload)
        }, 190)
      }
      if (data.quest) {
        this.triggerEvent('questupdate', { quest: data.quest })
      }
    },
    previewArt(event) {
      const src = event.currentTarget.dataset.src
      if (src) wx.previewImage({ current: src, urls: [src] })
    },
    async applyArtAsCover(event) {
      const msg = this.data.messages.find(m => m.id === event.currentTarget.dataset.id)
      const art = msg?.artwork
      const { event: currentEvent } = activeEventContext()
      if (!art?.imageUrl || !currentEvent?.id) return
      wx.showLoading({ title: '正在设为封面…', mask: true })
      try {
        const dl = await new Promise((resolve, reject) => {
          wx.downloadFile({
            url: art.imageUrl,
            success: r => (r.statusCode === 200 && r.tempFilePath ? resolve(r.tempFilePath) : reject(new Error('下载插画失败'))),
            fail: reject
          })
        })
        const existing = Array.isArray(currentEvent.covers) ? currentEvent.covers.map(c => ({ id: c.id, fileID: c.fileID, crop: c.crop })) : []
        const items = [{ path: dl, src: dl, id: `ai-art-${Date.now()}`, crop: { zoom: 1, x: 50, y: 50 } }, ...existing].slice(0, 6)
        const saved = await store.saveEventCovers(currentEvent.id, items, currentEvent.coverVersion || 0)
        wx.hideLoading()
        if (saved) {
          wx.showToast({ title: '已设为全员共享封面 ✦', icon: 'none' })
          this.triggerEvent('datarefresh')
        } else {
          wx.showToast({ title: '封面保存失败，请重试', icon: 'none' })
        }
      } catch (_) {
        wx.hideLoading()
        wx.showToast({ title: '封面设置失败，请稍后重试', icon: 'none' })
      }
    },
    async publishArtMoment(event) {
      const msg = this.data.messages.find(m => m.id === event.currentTarget.dataset.id)
      const art = msg?.artwork
      const { event: currentEvent, userId } = activeEventContext()
      if (!art?.imageUrl || !currentEvent?.id || !userId) return
      wx.showLoading({ title: '正在发布动态…', mask: true })
      try {
        const dl = await new Promise((resolve, reject) => {
          wx.downloadFile({
            url: art.imageUrl,
            success: r => (r.statusCode === 200 && r.tempFilePath ? resolve(r.tempFilePath) : reject(new Error('下载插画失败'))),
            fail: reject
          })
        })
        const saved = await store.addMoment(currentEvent.id, {
          authorId: userId,
          text: art.brief ? `✦ AI 绘制：${art.brief}` : '✦ 和大家一起的专属插画',
          images: [dl],
          mood: '开心'
        })
        wx.hideLoading()
        if (saved) {
          wx.showToast({ title: '已发布到群动态 ✦', icon: 'none' })
          this.triggerEvent('datarefresh')
        } else {
          wx.showToast({ title: '发布失败，请重试', icon: 'none' })
        }
      } catch (_) {
        wx.hideLoading()
        wx.showToast({ title: '发布动态失败，请重试', icon: 'none' })
      }
    },
    async completeQuestFromDrawer(event) {
      const id = event.currentTarget.dataset.id
      const msgIdx = this.data.messages.findIndex(m => m.id === id)
      const quest = this.data.messages[msgIdx]?.quest
      if (!quest?.eventId || quest.mineCompleted) return
      const res = await ai.completeGroupQuest(quest.eventId)
      if (!res.ok || !res.data?.quest) {
        wx.showToast({ title: res.error || '打卡失败，请重试', icon: 'none' })
        return
      }
      const nextQuest = res.data.quest
      this.setData({ [`messages[${msgIdx}].quest`]: nextQuest })
      this.triggerEvent('questupdate', { quest: nextQuest, rewardUnlocked: Boolean(res.data.rewardUnlocked) })
      wx.showToast({ title: res.data.rewardUnlocked ? nextQuest.rewardText : '打卡成功，快叫其他搭子接力！', icon: 'none' })
    }
  }
})
