const physics = require('../../utils/jar-physics')

const TICK_MS = 48

function formatHearts(hearts) {
  return hearts.map(h => {
    const size = Math.round(h.r * 2.15)
    const lx = (h.x - size / 2).toFixed(1)
    const ly = (h.y - size / 2).toFixed(1)
    const deg = Math.round((h.angle * 180) / Math.PI)
    return {
      id: h.id,
      tone: h.tone,
      style: `width:${size}rpx;height:${size}rpx;transform:translate3d(${lx}rpx,${ly}rpx,0) rotate(${deg}deg);`
    }
  })
}

function makeTiltStyle(gammaDeg = 0, betaDeg = 0) {
  const ry = Math.max(-16, Math.min(16, (Number(gammaDeg) || 0) * 0.28)).toFixed(1)
  const rx = Math.max(-12, Math.min(12, -(Number(betaDeg) || 0) * 0.22)).toFixed(1)
  const rz = Math.max(-10, Math.min(10, (Number(gammaDeg) || 0) * 0.16)).toFixed(1)
  return `transform: perspective(460rpx) rotateY(${ry}deg) rotateX(${rx}deg) rotateZ(${rz}deg);`
}

Component({
  properties: {
    percent: {
      type: Number,
      value: 0,
      observer(val) {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(val) || 0)))
        const mistOpacity = (0.16 + (clamped / 100) * 0.84).toFixed(2)
        this.setData({ displayPercent: clamped, isFull: clamped >= 100, mistOpacity })
        if (this.world) {
          const justDropped = this.lastDropAt && Date.now() - this.lastDropAt < 650
          if (!justDropped) {
            physics.syncCount(this.world, clamped, this.data.colors, true)
            this.wake()
          }
        }
      }
    },
    colors: {
      type: Array,
      value: []
    },
    skin: {
      type: String,
      value: 'default'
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
    mistOpacity: '0.24',
    dropping: false,
    tiltStyle: '',
    renderedHearts: []
  },
  lifetimes: {
    ready() {
      const clamped = Math.max(0, Math.min(100, Math.round(Number(this.data.percent) || 0)))
      const mistOpacity = (0.16 + (clamped / 100) * 0.84).toFixed(2)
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
        physics.step(this.world)
        physics.step(this.world)
        physics.step(this.world)
        this.setData({ renderedHearts: formatHearts(this.world.hearts) })

        const ke = physics.kineticEnergy(this.world)
        const tilted = Math.abs(this.world.gx) > 0.04 || Math.abs(this.world.gy - 0.48) > 0.06
        if (!this.dragging && !tilted && ke < 0.06) {
          this.quietFrames += 1
          if (this.quietFrames >= 14) this.stopLoop()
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
      this.setData({ tiltStyle: makeTiltStyle(gammaDeg, betaDeg) })
      this.wake()
    },
    shake(strength = 7) {
      if (!this.world) return
      physics.shake(this.world, strength)
      this.wake()
    },
    dropHeart(color) {
      if (!this.world) return
      this.lastDropAt = Date.now()
      physics.dropHeart(this.world, color)
      clearTimeout(this.dropGlowTimer)
      this.setData({ dropping: true, renderedHearts: formatHearts(this.world.hearts) })
      this.dropGlowTimer = setTimeout(() => {
        if (!this.detached) this.setData({ dropping: false })
      }, 620)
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
      const gx = Math.max(-65, Math.min(65, dx * 0.95))
      const gy = Math.max(-45, Math.min(60, -dy * 0.75))
      physics.setGravityFromTilt(this.world, gx, gy)
      this.setData({ tiltStyle: makeTiltStyle(gx, gy) })
      this.wake()
    },
    onTouchEnd() {
      this.dragging = false
      this.dragStart = null
      if (this.world) {
        physics.setGravityFromTilt(this.world, 0, 0)
        this.setData({ tiltStyle: '' })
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
