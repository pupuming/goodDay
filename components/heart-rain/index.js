const rain = require('../../utils/rain-physics')

const TICK_MS = 52

function serializeParticles(particles) {
  return particles.map(p => {
    const x = (p.x - p.size / 2).toFixed(1)
    const y = (p.y - p.size / 2).toFixed(1)
    const deg = p.angle.toFixed(1)
    const sx = p.scaleX.toFixed(2)
    return {
      id: p.id,
      kind: p.kind,
      depth: p.depth,
      tone: p.tone,
      style: `width:${p.size}rpx;height:${p.size}rpx;opacity:${p.opacity};transform:translate3d(${x}rpx,${y}rpx,0) rotate(${deg}deg) scaleX(${sx});`
    }
  })
}

Component({
  data: {
    visible: false,
    fading: false,
    rendered: []
  },
  lifetimes: {
    detached() {
      this.detached = true
      this.stop()
    }
  },
  methods: {
    start(options = {}) {
      if (this.detached || this.timer) return
      const durationMs = Math.max(3000, Number(options.durationMs) || 10000)
      const totalSubsteps = Math.round((durationMs / TICK_MS) * 2)
      const seed = (Date.now() % 997) + 1
      this.world = rain.createRainWorld({
        originX: options.originX || 565,
        originY: options.originY || 250,
        burstCount: 16,
        petalCount: 44,
        moteCount: 20,
        durationTicks: totalSubsteps,
        seed
      })
      rain.stepRain(this.world)
      this.setData({
        visible: true,
        fading: false,
        rendered: serializeParticles(this.world.particles)
      })
      this.timer = setInterval(() => {
        if (this.detached || !this.world) {
          this.stop()
          return
        }
        // 2 substeps per 52ms tick (~10s full-screen continuous heart rain)
        rain.stepRain(this.world)
        const hasMore = rain.stepRain(this.world)
        this.setData({ rendered: serializeParticles(this.world.particles) })
        if (!hasMore || this.world.tick >= totalSubsteps) {
          this.finish()
        }
      }, TICK_MS)
    },
    setTilt(gammaDeg = 0) {
      if (this.world) rain.setWind(this.world, gammaDeg)
    },
    finish() {
      if (this.timer) {
        clearInterval(this.timer)
        this.timer = null
      }
      if (this.detached) return
      this.setData({ fading: true })
      this.fadeTimer = setTimeout(() => {
        if (this.detached) return
        this.world = null
        this.setData({ visible: false, fading: false, rendered: [] })
        this.triggerEvent('done')
      }, 450)
    },
    stop() {
      if (this.timer) {
        clearInterval(this.timer)
        this.timer = null
      }
      clearTimeout(this.fadeTimer)
      this.fadeTimer = null
      this.world = null
    }
  }
})
