const physics = require('../../utils/string-physics')

const DEFAULT_WIDTH = 220
const HEIGHT = 96
const SEG_COUNT = 13
const TICK_MS = 32
// 严格遵循《色彩规范.md》：无绿色，仅使用品牌玫瑰粉、紫罗兰、蓝紫与暖橘
const LINE_PALETTE = ['#D83B68', '#833AB4', '#5B6CFF', '#F77737', '#E5648A', '#7A5AF8']

function pickRandomColor(exclude = '') {
  const pool = LINE_PALETTE.filter(c => c !== exclude)
  return pool[Math.floor(Math.random() * pool.length)] || LINE_PALETTE[0]
}

function renderState(world, color) {
  const { segments, bead } = physics.sampleSegments(world, SEG_COUNT)
  const bg = color || LINE_PALETTE[0]
  return {
    segments: segments.map(seg => ({
      id: seg.id,
      style: `transform:translate3d(${(seg.x - 5.5).toFixed(1)}rpx,${(seg.y - 1.75).toFixed(1)}rpx,0) rotate(${seg.angle.toFixed(1)}deg);background:${bg};`
    })),
    beadStyle: `transform:translate3d(${(bead.x - 7).toFixed(1)}rpx,${(bead.y - 7).toFixed(1)}rpx,0) scale(${bead.scale.toFixed(2)});background:${bg};`
  }
}

Component({
  data: {
    width: DEFAULT_WIDTH,
    height: HEIGHT,
    dragging: false,
    vibrating: false,
    lineColor: LINE_PALETTE[0],
    segments: [],
    beadStyle: ''
  },
  lifetimes: {
    attached() {
      const color = pickRandomColor()
      this.lineColor = color
      this.world = physics.createStringWorld({ width: DEFAULT_WIDTH, height: HEIGHT, maxPull: 40, pluckThreshold: 16 })
      this.setData({ lineColor: color, ...renderState(this.world, color) })
    },
    ready() {
      this.measureWidth()
    },
    detached() {
      this.detached = true
      this.stopLoop()
    }
  },
  methods: {
    measureWidth() {
      if (this.detached || typeof wx === 'undefined') return
      try {
        const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync?.()
        const winWidth = info?.windowWidth || 375
        wx.createSelectorQuery().in(this).select('.elastic-string-box').boundingClientRect(rect => {
          if (this.detached || !rect?.width) return
          const measuredRpx = Math.max(150, Math.min(340, Math.round(rect.width * 750 / winWidth)))
          if (Math.abs(measuredRpx - this.data.width) < 6) return
          this.world = physics.createStringWorld({ width: measuredRpx, height: HEIGHT, maxPull: 40, pluckThreshold: 16 })
          this.setData({ width: measuredRpx, ...renderState(this.world, this.lineColor) })
        }).exec()
      } catch (_) {}
    },
    shiftColor() {
      const next = pickRandomColor(this.lineColor)
      this.lineColor = next
      return next
    },
    startLoop() {
      if (this.detached || this.timer) return
      this.setData({ vibrating: true })
      this.timer = setInterval(() => {
        if (this.detached || !this.world) {
          this.stopLoop()
          return
        }
        const active = physics.stepString(this.world)
        this.setData(renderState(this.world, this.lineColor))
        if (!active) this.stopLoop()
      }, TICK_MS)
    },
    stopLoop() {
      if (this.timer) {
        clearInterval(this.timer)
        this.timer = null
      }
      if (!this.detached && this.data.vibrating) {
        this.setData({ vibrating: false })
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
      this.setData(renderState(this.world, this.lineColor))
    },
    onTouchEnd() {
      if (!this.world) return
      this.startPos = null
      const result = physics.release(this.world)
      const color = result.plucked ? this.shiftColor() : this.lineColor
      this.setData({ dragging: false, lineColor: color, ...renderState(this.world, color) })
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
      const color = this.shiftColor()
      physics.pluck(this.world, impulse)
      this.setData({ lineColor: color, ...renderState(this.world, color) })
      this.startLoop()
    }
  }
})
