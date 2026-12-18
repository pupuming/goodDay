const ai = require('../../utils/ai')
const store = require('../../utils/store')
const themeManager = require('../../utils/theme-manager')

const WELCOME_MSG = {
  id: 'msg-welcome',
  role: 'ai',
  text: '你好呀，我是 gooddays AI 搭子 ✦ 可以问我大家的相聚进度与心情、一键换圣诞/迪士尼/生日皮肤、画群像封面，发「放烟花」「噗噗」「流星雨」还能给全员或指定搭子埋跨端彩蛋！'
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
    drawerOpen: false,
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
    }
  },
  methods: {
    noop() {},
    refreshContext() {
      const { event, members, peers } = activeEventContext()
      const keepSelected = peers.some(p => p.id === this.data.selectedTargetId) ? this.data.selectedTargetId : ''
      this.setData({
        eventId: event?.id || '',
        eventTitle: event?.title || '',
        memberCount: Math.max(1, members.length),
        peers: peers.map(p => ({ id: p.id, name: p.name })),
        selectedTargetId: keepSelected
      })
    },
    openDrawer() {
      this.refreshContext()
      this.setData({ drawerOpen: true, scrollAnchor: 'ai-bottom-anchor' })
    },
    closeDrawer() {
      this.setData({ drawerOpen: false, keyboardHeight: 0 })
    },
    selectTarget(event) {
      this.setData({ selectedTargetId: event.currentTarget.dataset.id || '' })
    },
    onTextDraft(event) { this.setData({ textDraft: event.detail.value }) },
    onKeyboardChange(event) { this.setData({ keyboardHeight: event.detail.height || 0 }) },
    onInputBlur() { this.setData({ keyboardHeight: 0 }) },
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
        this.setData({ drawerOpen: false })
        this.triggerEvent('playegg', {
          ...data.easterEgg,
          isRemote: false
        })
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
