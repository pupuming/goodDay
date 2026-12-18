const physics = require('../../utils/jar-physics')

// Body chamber in WXML sits at left = (160 - 120) / 2 = 20rpx, top = 56rpx
const BODY_LEFT = 20
const BODY_TOP = 56
const TICK_MS = 32

function formatHearts(hearts) {
  return hearts.map(h => {
    const size = Math.round(h.r * 2.15)
    const lx = (h.x - BODY_LEFT - size / 2).toFixed(1)
    const ly = (h.y - BODY_TOP - size / 2).toFixed(1)
    const deg = Math.round((h.angle * 180) / Math.PI)
    return {
      id: h.id,
      tone: h.tone,
      style: `width:${size}rpx;height:${size}rpx;transform:translate3d(${lx}rpx,${ly}rpx,0) rotate(${deg}deg);`
    }
  })
}

Component({
  properties: {
    percent: {
      type: Number,
      value: 0,
      observer(val) {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(val) || 0)))
        const mistOpacity = (0.18 + (clamped / 100) * 0.82).toFixed(2)
        this.setData({ displayPercent: clamped, isFull: clamped >= 100, mistOpacity })
        if (this.world) {
          physics.syncCount(this.world, clamped, this.data.colors, true)
          this.wake()
        }
      }
    },
    colors: {
      type: Array,
      value: []
    },
    dark: {
      type: Boolean,
      value: false
    },
    paused: {
      type: Boolean,
      value: false,
      observer(paused) {
        if (paused) this.stopLoop()
        else this.wake()
      }
    }
  },
  data: {
    displayPercent: 0,
    isFull: false,
    mistOpacity: '0.28',
    dropping: false,
    renderedHearts: []
  },
  lifetimes: {
    ready() {
      const clamped = Math.max(0, Math.min(100, Math.round(Number(this.data.percent) || 0)))
      const mistOpacity = (0.18 + (clamped / 100) * 0.82).toFixed(2)
      this.world = physics.createWorld(clamped, this.data.colors)
      this.quietFrames = 0
      this.setData({
        displayPercent: clamped,
        isFull: clamped >= 100,
        mistOpacity,
        renderedHearts: formatHearts(this.world.hearts)
      })
      if (!this.data.paused) this.wake()
    },
    detached() {
      this.detached = true
      clearTimeout(this.dropGlowTimer)
      this.stopLoop()
    }
  },
  methods: {
    wake() {
      if (this.detached || this.data.paused || !this.world) return
      this.quietFrames = 0
      if (this.tickTimer) return
      this.tickTimer = setInterval(() => {
        if (this.detached || this.data.paused || !this.world) {
          this.stopLoop()
          return
        }
        // Run 2 substeps per 32ms tick for crisp 60Hz-equivalent physics
        physics.step(this.world)
        physics.step(this.world)
        this.setData({ renderedHearts: formatHearts(this.world.hearts) })

        const ke = physics.kineticEnergy(this.world)
        const tilted = Math.abs(this.world.gx) > 0.04 || Math.abs(this.world.gy - 0.48) > 0.06
        if (!this.dragging && !tilted && ke < 0.08) {
          this.quietFrames += 1
          if (this.quietFrames >= 18) this.stopLoop()
        } else {
          this.quietFrames = 0
        }
      }, TICK_MS)
    },
    stopLoop() {
      if (this.tickTimer) {
        clearInterval(this.tickTimer)
        this.tickTimer = null
      }
    },
    setTilt(gammaDeg, betaDeg) {
      if (!this.world || this.dragging) return
      physics.setGravityFromTilt(this.world, gammaDeg, betaDeg)
      this.wake()
    },
    shake(strength = 8) {
      if (!this.world) return
      physics.shake(this.world, strength)
      this.wake()
    },
    dropHeart(color) {
      if (!this.world) return
      physics.dropHeart(this.world, color)
      physics.shake(this.world, 2.2)
      clearTimeout(this.dropGlowTimer)
      this.setData({ dropping: true })
      this.dropGlowTimer = setTimeout(() => {
        if (!this.detached) this.setData({ dropping: false })
      }, 480)
      this.wake()
    },
    onTouchStart(event) {
      const touch = event.touches?.[0]
      if (!touch) return
      this.dragging = true
      this.dragMoved = false
      this.dragStart = { x: touch.pageX, y: touch.pageY }
      this.triggerEvent('jarinteract')
      this.wake()
    },
    onTouchMove(event) {
      const touch = event.touches?.[0]
      if (!touch || !this.dragStart || !this.world) return
      const dx = touch.pageX - this.dragStart.x
      const dy = touch.pageY - this.dragStart.y
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) this.dragMoved = true
      physics.setGravityFromTilt(this.world, Math.max(-65, Math.min(65, dx * 0.95)), Math.max(-45, Math.min(60, -dy * 0.75)))
      this.wake()
    },
    onTouchEnd() {
      this.dragging = false
      this.dragStart = null
      if (this.world) {
        physics.setGravityFromTilt(this.world, 0, 0)
        this.wake()
      }
    },
    onTapJar() {
      if (this.dragMoved) {
        this.dragMoved = false
        return
      }
      this.triggerEvent('jartap')
    }
  }
})
