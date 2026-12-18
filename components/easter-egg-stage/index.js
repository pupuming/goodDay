const physics = require('../../utils/egg-physics')
const ai = require('../../utils/ai')

const TICK_MS = 52

function serialize(particles) {
  return particles.map(p => {
    const x = (p.x - p.size / 2).toFixed(1)
    const y = (p.y - p.size / 2).toFixed(1)
    const height = p.kind === 'meteor' ? 8 : p.kind === 'cloud' ? Math.round(p.size * 0.78) : p.size
    return {
      id: p.id,
      kind: p.kind,
      tone: p.tone,
      label: p.label || '',
      name: p.name || '',
      initial: p.initial || '',
      avatarUrl: p.avatarUrl || '',
      style: `width:${p.size}rpx;height:${height}rpx;opacity:${p.opacity};transform:translate3d(${x}rpx,${y}rpx,0) rotate(${p.rot.toFixed(1)}deg) scale(${p.scale});`
    }
  })
}

Component({
  data: {
    visible: false,
    fading: false,
    eggType: 'fireworks',
    caption: '',
    fromUserId: '',
    fromName: '',
    eventId: '',
    canCounter: false,
    rendered: [],
    wishDraft: '',
    wishSending: false,
    wishes: []
  },
  lifetimes: {
    detached() {
      this.detached = true
      this.stop()
    }
  },
  methods: {
    noop() {},
    play(egg = {}) {
      if (this.detached) return
      this.stop()
      const eggType = egg.eggType || egg.type || 'fireworks'
      const seed = (Date.now() % 991) + 1
      this.world = physics.createEggWorld(eggType, {
        members: egg.members || [],
        seed
      })
      physics.stepEggWorld(this.world)
      const isRemote = Boolean(egg.isRemote && egg.fromUserId)
      this.setData({
        visible: true,
        fading: false,
        eggType,
        caption: egg.caption || (eggType === 'pupu' ? '💨 满屏噗噗来袭！' : eggType === 'meteor' ? '🌠 流星雨划过，快许个愿吧' : eggType === 'hug' ? '🫂 全员暖暖贴贴抱抱 ✦' : '🎆 为你点亮一场浪漫烟花 ✦'),
        fromUserId: egg.fromUserId || '',
        fromName: egg.fromName || '',
        eventId: egg.eventId || '',
        canCounter: isRemote,
        rendered: serialize(this.world.particles),
        wishDraft: '',
        wishes: []
      })

      if (eggType === 'meteor' && egg.eventId) {
        ai.getMeteorWishes(egg.eventId).then(res => {
          if (!this.detached && res.ok && Array.isArray(res.data?.wishes)) {
            this.setData({ wishes: res.data.wishes.slice(0, 4) })
          }
        })
      }

      this.timer = setInterval(() => {
        if (this.detached || !this.world) {
          this.stop()
          return
        }
        const active = physics.stepEggWorld(this.world)
        this.setData({ rendered: serialize(this.world.particles) })
        if (!active) {
          clearInterval(this.timer)
          this.timer = null
          // Keep meteor open briefly if user is typing a wish, otherwise gently dismiss
          if (this.data.eggType !== 'meteor' || !this.data.wishDraft) {
            this.autoCloseTimer = setTimeout(() => this.dismiss(), this.data.eggType === 'meteor' ? 2400 : 700)
          }
        }
      }, TICK_MS)
    },
    onWishInput(event) {
      clearTimeout(this.autoCloseTimer)
      this.setData({ wishDraft: event.detail.value })
    },
    async submitWish() {
      const text = (this.data.wishDraft || '').trim()
      const eventId = this.data.eventId
      if (!text || !eventId || this.data.wishSending) return
      this.setData({ wishSending: true })
      const res = await ai.submitMeteorWish({ eventId, text })
      if (this.detached) return
      if (!res.ok) {
        this.setData({ wishSending: false })
        wx.showToast({ title: res.error || '心愿送出失败', icon: 'none' })
        return
      }
      this.setData({
        wishSending: false,
        wishDraft: '',
        wishes: Array.isArray(res.data?.wishes) ? res.data.wishes.slice(0, 4) : this.data.wishes
      })
      wx.showToast({ title: '流星心愿已收进相聚 ✦', icon: 'none' })
    },
    async counterEgg() {
      if (this.countering) return
      this.countering = true
      try {
        const res = await ai.sendEasterEgg({
          eventId: this.data.eventId,
          eggType: this.data.eggType,
          targetUserIds: this.data.fromUserId ? [this.data.fromUserId] : []
        })
        if (res.ok) {
          const verb = this.data.eggType === 'pupu' ? '反击了一个满屏噗噗' : this.data.eggType === 'hug' ? '回抱了 TA' : '回送了一场烟花'
          wx.showToast({ title: `已向 ${this.data.fromName || 'TA'} ${verb}！`, icon: 'none' })
          this.dismiss()
        } else {
          wx.showToast({ title: res.error || '回送失败，稍后再试', icon: 'none' })
        }
      } finally {
        this.countering = false
      }
    },
    dismiss() {
      if (!this.data.visible || this.data.fading) return
      this.stopTimersOnly()
      this.setData({ fading: true })
      this.fadeTimer = setTimeout(() => {
        if (this.detached) return
        this.world = null
        this.setData({ visible: false, fading: false, rendered: [] })
        this.triggerEvent('done')
      }, 360)
    },
    stopTimersOnly() {
      if (this.timer) {
        clearInterval(this.timer)
        this.timer = null
      }
      clearTimeout(this.autoCloseTimer)
      clearTimeout(this.fadeTimer)
      this.autoCloseTimer = null
      this.fadeTimer = null
    },
    stop() {
      this.stopTimersOnly()
      this.world = null
    }
  }
})
