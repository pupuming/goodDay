const ai = require('../../utils/ai')

function ghibliAssetFor(style = '') {
  if (style === 'sakura') return '/assets/greeting-cards/ghibli-town.jpg'
  if (style === 'castle' || style === 'christmas' || style === 'birthday') return '/assets/greeting-cards/ghibli-starlight.jpg'
  return '/assets/greeting-cards/ghibli-twilight.jpg'
}

Component({
  properties: {
    themeClass: { type: String, value: '' }
  },
  data: {
    visible: false,
    stage: 'closed', // closed | opening | revealed | closing
    card: null
  },
  lifetimes: {
    detached() {
      this.detached = true
      clearTimeout(this.revealTimer)
      clearTimeout(this.closeTimer)
    }
  },
  methods: {
    noop() {},
    show(card) {
      if (this.detached || !card) return
      clearTimeout(this.revealTimer)
      clearTimeout(this.closeTimer)
      const displayImage = card.displayImage || card.imageUrl || card.imageFileID || ghibliAssetFor(card.artStyle)
      this.setData({
        visible: true,
        stage: 'closed',
        card: { ...card, displayImage }
      })
    },
    openEnvelope() {
      if (this.data.stage !== 'closed' || !this.data.card) return
      const cardId = this.data.card.id
      this.setData({ stage: 'opening' })
      if (cardId && !this.data.card.openedAt) {
        ai.openGreetingCard(cardId).catch(() => {})
      }
      this.revealTimer = setTimeout(() => {
        if (this.detached) return
        this.setData({ stage: 'revealed' })
        this.triggerEvent('opened', { card: this.data.card })
      }, 720)
    },
    onBackdropTap() {
      if (this.data.stage === 'revealed') this.close()
    },
    previewImage(event) {
      const src = event.currentTarget.dataset.src
      if (src) wx.previewImage({ current: src, urls: [src] })
    },
    replyCard() {
      const card = this.data.card
      this.close()
      this.triggerEvent('reply', { fromUserId: card?.fromUserId || '', fromName: card?.fromName || '' })
    },
    close() {
      if (!this.data.visible || this.data.stage === 'closing') return
      clearTimeout(this.revealTimer)
      this.setData({ stage: 'closing' })
      this.closeTimer = setTimeout(() => {
        if (this.detached) return
        this.setData({ visible: false, stage: 'closed', card: null })
        this.triggerEvent('close')
      }, 260)
    }
  }
})
