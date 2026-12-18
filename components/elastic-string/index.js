const physics = require('../../utils/string-physics')

const WIDTH = 200
const HEIGHT = 96
const SEG_COUNT = 11
const TICK_MS = 32

function renderState(world) {
  const { segments, bead } = physics.sampleSegments(world, SEG_COUNT)
  return {
    segments: segments.map(seg => ({
      id: seg.id,
      style: `transform:translate3d(${(seg.x - 5).toFixed(1)}rpx,${(seg.y - 1.5).toFixed(1)}rpx,0) rotate(${seg.angle.toFixed(1)}deg);`
    })),
    beadStyle: `transform:translate3d(${(bead.x - 7).toFixed(1)}rpx,${(bead.y - 7).toFixed(1)}rpx,0) scale(${bead.scale.toFixed(2)});`
  }
}

Component({
  data: {
    width: WIDTH,
    height: HEIGHT,
    dragging: false,
    segments: [],
    beadStyle: ''
  },
  lifetimes: {
    attached() {
      this.world = physics.createStringWorld({ width: WIDTH, height: HEIGHT, maxPull: 42, pluckThreshold: 16 })
      this.setData(renderState(this.world))
    },
    detached() {
      this.detached = true
      this.stopLoop()
    }
  },
  methods: {
    startLoop() {
      if (this.detached || this.timer) return
      this.timer = setInterval(() => {
        if (this.detached || !this.world) {
          this.stopLoop()
          return
        }
        const active = physics.stepString(this.world)
        this.setData(renderState(this.world))
        if (!active) this.stopLoop()
      }, TICK_MS)
    },
    stopLoop() {
      if (this.timer) {
        clearInterval(this.timer)
        this.timer = null
      }
    },
    onTouchStart(event) {
      const touch = event.touches?.[0]
      if (!touch || !this.world) return
      this.stopLoop()
      this.moved = false
      this.startPos = { x: touch.pageX, y: touch.pageY }
      this.setData({ dragging: true })
    },
    onTouchMove(event) {
      const touch = event.touches?.[0]
      if (!touch || !this.startPos || !this.world) return
      const dx = (touch.pageX - this.startPos.x) * 1.9
      const dy = (touch.pageY - this.startPos.y) * 2.1
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) this.moved = true
      physics.pullTo(this.world, dx, dy)
      this.setData(renderState(this.world))
    },
    onTouchEnd() {
      if (!this.world) return
      this.startPos = null
      const result = physics.release(this.world)
      this.setData({ dragging: false })
      this.startLoop()
      if (result.plucked) {
        this.triggerEvent('pluck', { energy: Math.round(result.energy) })
      }
    },
    onTapString() {
      if (this.moved) {
        this.moved = false
        return
      }
      this.pluckOnce(-13)
    },
    pluckOnce(impulse = -15) {
      if (!this.world) return
      physics.pluck(this.world, impulse)
      this.setData(renderState(this.world))
      this.startLoop()
    }
  }
})
