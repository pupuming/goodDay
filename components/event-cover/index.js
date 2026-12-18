Component({
  properties: {
    slides: { type: Array, value: [] },
    fallback: String,
    paused: Boolean,
    identity: { type: String, observer() { this.setData({ position: 0, touching: false }) } }
  },
  data: { visible: true, position: 0, touching: false },
  pageLifetimes: {
    hide() { this.setData({ visible: false, touching: false }) },
    show() { this.setData({ visible: true }) }
  },
  methods: {
    start() { this.setData({ touching: true }) },
    end() { this.setData({ touching: false }) },
    changed({ detail }) {
      if (detail.current >= this.data.slides.length) return
      this.setData({ position: detail.current })
      this.triggerEvent('selected', this.data.slides[detail.current]?.id)
    },
    failed(e) {
      this.setData({ position: 0 })
      this.triggerEvent('failed', { src: e.currentTarget.dataset.src })
    }
  }
})
