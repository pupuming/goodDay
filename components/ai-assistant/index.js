const ai = require('../../utils/ai')
const store = require('../../utils/store')
const themeManager = require('../../utils/theme-manager')
const privacy = require('../../utils/privacy')

const WELCOME_MSG = {
  id: 'msg-welcome',
  role: 'ai',
  text: '你好呀，我是 gooddays AI 搭子 ✦ 按住就能语音聊相聚进度、换圣诞/迪士尼/生日皮肤、画群像封面，说「放烟花」「噗噗」「流星雨」还能给全员或指定搭子埋跨端彩蛋！'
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
    inputMode: 'voice',
    textDraft: '',
    keyboardHeight: 0,
    recording: false,
    cancelPending: false,
    quickVoiceHud: false,
    thinking: false,
    thinkingLabel: '正在思考中…',
    playingMsgId: '',
    scrollAnchor: '',
    eventId: '',
    eventTitle: '',
    memberCount: 1,
    peers: [],
    selectedTargetId: '',
    messages: [WELCOME_MSG]
  },
  lifetimes: {
    attached() {
      this.initRecorder()
    },
    detached() {
      this.detached = true
      this.stopAudio()
      this.cancelVoice()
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
      if (this.longPressUsed) {
        this.longPressUsed = false
        return
      }
      this.refreshContext()
      this.setData({ drawerOpen: true, scrollAnchor: 'ai-bottom-anchor' })
    },
    closeDrawer() {
      this.stopAudio()
      this.setData({ drawerOpen: false, keyboardHeight: 0 })
    },
    selectTarget(event) {
      const id = event.currentTarget.dataset.id || ''
      this.setData({ selectedTargetId: id })
    },
    toggleInputMode() {
      this.setData({
        inputMode: this.data.inputMode === 'voice' ? 'text' : 'voice',
        keyboardHeight: 0
      })
    },
    onTextDraft(event) { this.setData({ textDraft: event.detail.value }) },
    onKeyboardChange(event) { this.setData({ keyboardHeight: event.detail.height || 0 }) },
    onInputBlur() { this.setData({ keyboardHeight: 0 }) },
    initRecorder() {
      if (typeof wx === 'undefined' || typeof wx.getRecorderManager !== 'function') return
      const rec = wx.getRecorderManager()
      rec.onStart(() => {
        this.recordStartedAt = Date.now()
        this.setData({ recording: true })
      })
      rec.onStop(res => {
        const canceled = this.discardRecording
        this.discardRecording = false
        const duration = res?.duration || (Date.now() - (this.recordStartedAt || Date.now()))
        this.setData({ recording: false, cancelPending: false })
        if (canceled || this.detached) {
          this.setData({ quickVoiceHud: false })
          return
        }
        if (!res?.tempFilePath || duration < 400) {
          this.setData({ quickVoiceHud: false })
          wx.showToast({ title: '说话时间太短啦，按住多说一句吧', icon: 'none' })
          return
        }
        this.sendAudioFile(res.tempFilePath)
      })
      rec.onError(err => {
        this.setData({ recording: false, cancelPending: false, quickVoiceHud: false })
        if (/auth|deny|permission/i.test(err?.errMsg || '')) {
          wx.showToast({ title: '请开启麦克风权限，或点左下角切文字输入', icon: 'none' })
        } else {
          wx.showToast({ title: '录音未启动，可切换文字输入', icon: 'none' })
        }
      })
      this.recorder = rec
    },
    async beginRecord(isQuickHud = false) {
      if (this.data.thinking || this.data.recording) return
      this.stopAudio()
      this.refreshContext()
      if (!this.recorder) {
        this.setData({ inputMode: 'text', drawerOpen: true })
        wx.showToast({ title: '当前环境不支持录音，已切换文字输入', icon: 'none' })
        return
      }
      const allowed = await privacy.requirePrivacyAuthorization().catch(() => true)
      if (!allowed) {
        wx.showToast({ title: '同意隐私保护指引后才能语音交流', icon: 'none' })
        return
      }
      this.discardRecording = false
      if (isQuickHud) this.setData({ quickVoiceHud: true })
      try {
        this.recorder.start({
          duration: 30000,
          sampleRate: 16000,
          numberOfChannels: 1,
          encodeBitRate: 32000,
          format: 'mp3'
        })
      } catch (_) {
        this.setData({ recording: false, quickVoiceHud: false })
      }
    },
    startQuickVoice() {
      this.longPressUsed = true
      this.beginRecord(true)
    },
    onOrbTouchEnd() {
      if (this.data.recording && this.data.quickVoiceHud) {
        try { this.recorder?.stop() } catch (_) {}
      }
    },
    onHoldStart(event) {
      this.holdStartY = event.touches?.[0]?.pageY || 0
      this.beginRecord(false)
    },
    onHoldMove(event) {
      if (!this.data.recording) return
      const y = event.touches?.[0]?.pageY || 0
      const shouldCancel = this.holdStartY - y > 68
      if (shouldCancel !== this.data.cancelPending) {
        this.setData({ cancelPending: shouldCancel })
      }
    },
    onHoldEnd() {
      if (!this.data.recording) return
      if (this.data.cancelPending) {
        this.cancelVoice()
        return
      }
      try { this.recorder?.stop() } catch (_) {}
    },
    cancelVoice() {
      this.discardRecording = true
      if (this.data.recording) {
        try { this.recorder?.stop() } catch (_) {}
      }
      this.setData({ recording: false, cancelPending: false, quickVoiceHud: false })
    },
    sendAudioFile(tempFilePath) {
      try {
        const fs = wx.getFileSystemManager()
        const audioBase64 = fs.readFileSync(tempFilePath, 'base64')
        this.dispatchTurn({ audioBase64, text: '' })
      } catch (_) {
        this.setData({ quickVoiceHud: false })
        wx.showToast({ title: '读取录音失败，请重试', icon: 'none' })
      }
    },
    tapQuickChip(event) {
      const text = event.currentTarget.dataset.text || ''
      if (!text || this.data.thinking) return
      this.dispatchTurn({ text })
    },
    sendTextMessage() {
      const text = (this.data.textDraft || '').trim()
      if (!text || this.data.thinking) return
      this.setData({ textDraft: '', keyboardHeight: 0 })
      this.dispatchTurn({ text })
    },
    async dispatchTurn({ text = '', audioBase64 = '' }) {
      if (this.data.thinking) return
      this.refreshContext()
      const isDrawing = /画一张|画个|画幅|帮我画|封面|插画/.test(text)
      const userMsgId = `u-${Date.now()}`
      const nextMsgs = text
        ? [...this.data.messages.slice(-16), { id: userMsgId, role: 'user', text }]
        : this.data.messages.slice(-16)
      this.setData({
        messages: nextMsgs,
        thinking: true,
        thinkingLabel: isDrawing ? '正在落笔绘制专属插画…' : audioBase64 ? '正在识别语音并思考…' : '正在思考中…',
        scrollAnchor: 'ai-thinking-anchor'
      })

      const history = nextMsgs
        .filter(m => m.id !== 'msg-welcome' && m.text)
        .slice(-4)
        .map(m => ({ role: m.role, text: m.text }))

      const res = await ai.assistantTurn({
        audioBase64,
        text,
        eventId: this.data.eventId,
        targetUserIds: this.data.selectedTargetId ? [this.data.selectedTargetId] : [],
        history,
        skin: themeManager.getSkin(),
        enableVoice: true
      })

      if (this.detached) return
      this.setData({ thinking: false, quickVoiceHud: false })

      if (!res.ok || !res.data) {
        const errMsg = res.error || '暂时连接不上 AI 助手，请稍后再试'
        const updated = [...this.data.messages, { id: `e-${Date.now()}`, role: 'ai', text: errMsg }]
        this.setData({ messages: updated, scrollAnchor: 'ai-bottom-anchor' })
        if (!this.data.drawerOpen) wx.showToast({ title: errMsg, icon: 'none' })
        return
      }

      const data = res.data
      const voiceSrc = data.voice ? await ai.resolvePlayableAudioSrc(data.voice) : ''
      const msgs = [...this.data.messages]
      if (!text && data.transcript) {
        msgs.push({ id: userMsgId, role: 'user', text: data.transcript })
      }
      const aiMsgId = `a-${Date.now()}`
      msgs.push({
        id: aiMsgId,
        role: 'ai',
        text: data.reply || '收到啦 ✦',
        voiceSrc,
        artwork: data.artwork || null,
        quest: data.quest || null
      })
      this.setData({ messages: msgs.slice(-24), scrollAnchor: 'ai-bottom-anchor' })

      if (voiceSrc) this.playVoiceSrc(aiMsgId, voiceSrc)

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
    replayVoice(event) {
      const id = event.currentTarget.dataset.id
      const msg = this.data.messages.find(m => m.id === id)
      if (!msg?.voiceSrc) return
      if (this.data.playingMsgId === id) {
        this.stopAudio()
        return
      }
      this.playVoiceSrc(id, msg.voiceSrc)
    },
    playVoiceSrc(msgId, src) {
      if (!src || typeof wx.createInnerAudioContext !== 'function') return
      this.stopAudio()
      const audio = wx.createInnerAudioContext()
      audio.src = src
      audio.onPlay(() => this.setData({ playingMsgId: msgId }))
      audio.onEnded(() => this.setData({ playingMsgId: '' }))
      audio.onStop(() => this.setData({ playingMsgId: '' }))
      audio.onError(() => this.setData({ playingMsgId: '' }))
      this.audio = audio
      audio.play()
    },
    stopAudio() {
      try { this.audio?.stop(); this.audio?.destroy() } catch (_) {}
      this.audio = null
      if (this.data.playingMsgId) this.setData({ playingMsgId: '' })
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
