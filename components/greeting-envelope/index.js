const ai = require('../../utils/ai')

Component({
  properties: {
    themeClass: { type: String, value: '' }
  },
  data: {
    visible: false,
    closing: false,
    card: null
  },
  lifetimes: {
    detached() {
      this.detached = true
      clearTimeout(this.closeTimer)
    }
  },
  methods: {
    noop() {},
    show(card) {
      if (this.detached || !card) return
      clearTimeout(this.closeTimer)
      const isFirstReceive = Boolean(card.id && !card.openedAt)
      const openedAt = card.openedAt || Date.now()
      const displayCard = { ...card, openedAt }
      this.setData({
        visible: true,
        closing: false,
        card: displayCard
      })
      if (isFirstReceive) {
        ai.openGreetingCard(card.id).catch(() => {})
        this.triggerEvent('opened', { card: displayCard })
      }
    },
    replyCard() {
      const card = this.data.card
      this.close()
      this.triggerEvent('reply', { fromUserId: card?.fromUserId || '', fromName: card?.fromName || '' })
    },
    close() {
      if (!this.data.visible || this.data.closing) return
      this.setData({ closing: true })
      this.closeTimer = setTimeout(() => {
        if (this.detached) return
        this.setData({ visible: false, closing: false, card: null })
        this.triggerEvent('close')
      }, 240)
    }
  }
})
