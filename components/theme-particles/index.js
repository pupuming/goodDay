const engine = require('../../utils/theme-particles-physics')

const TICK_MS = 68

function serialize(items) {
  return items.map(p => ({
    id: p.id,
    kind: p.kind,
    tone: p.tone,
    depth: p.depth,
    style: `width:${p.size}rpx;height:${p.kind === 'confetti' ? Math.round(p.size * 0.56) : p.kind === 'shooting-star' ? 6 : p.kind === 'balloon' ? Math.round(p.size * 1.24) : p.size}rpx;opacity:${p.opacity};transform:translate3d(${p.x.toFixed(1)}rpx,${p.y.toFixed(1)}rpx,0) rotate(${p.rot.toFixed(1)}deg) scaleX(${p.scaleX});`
  }))
}

Component({
  properties: {
    skin: { type: String, value: 'default', observer: 'syncState' },
    paused: { type: Boolean, value: false, observer: 'syncState' },
    dark: { type: Boolean, value: false }
  },
  data: {
    active: false,
    rendered: []
  },
  lifetimes: {
    attached() {
      this.syncState()
    },
    detached() {
      this.detached = true
      this.stopLoop()
    }
  },
  methods: {
    syncState() {
      if (this.detached) return
      const skin = this.properties.skin || 'default'
      if (skin === 'default') {
        this.stopLoop()
        this.world = null
        if (this.data.active || this.data.rendered.length) {
          this.setData({ active: false, rendered: [] })
        }
        return
      }
      if (!this.world || this.world.skin !== skin) {
        this.world = engine.createParticleWorld(skin, (Date.now() % 97) + 1)
        this.setData({ active: true, rendered: serialize(this.world.items) })
      } else if (!this.data.active) {
        this.setData({ active: true })
      }
      if (this.properties.paused) {
        this.stopLoop()
      } else {
        this.startLoop()
      }
    },
    startLoop() {
      if (this.detached || this.timer || !this.world || this.properties.paused) return
      this.timer = setInterval(() => {
        if (this.detached || !this.world || this.properties.paused) {
          this.stopLoop()
          return
        }
        engine.stepParticles(this.world)
        this.setData({ rendered: serialize(this.world.items) })
      }, TICK_MS)
    },
    stopLoop() {
      if (this.timer) {
        clearInterval(this.timer)
        this.timer = null
      }
    },
    setTilt(gammaDeg = 0) {
      if (this.world) engine.setWind(this.world, gammaDeg)
    }
  }
})
