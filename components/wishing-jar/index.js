const physics = require('../../utils/jar-physics')

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function vialPath(ctx) {
  const cx = physics.CX
  ctx.beginPath()
  ctx.moveTo(cx - 28, 46)
  ctx.lineTo(cx - 28, 68)
  ctx.bezierCurveTo(cx - 28, 84, cx - 68, 86, cx - 68, 114)
  ctx.lineTo(cx - 68, 192)
  ctx.bezierCurveTo(cx - 68, 224, cx - 42, 232, cx, 232)
  ctx.bezierCurveTo(cx + 42, 232, cx + 68, 224, cx + 68, 192)
  ctx.lineTo(cx + 68, 114)
  ctx.bezierCurveTo(cx + 68, 86, cx + 28, 84, cx + 28, 68)
  ctx.lineTo(cx + 28, 46)
  ctx.closePath()
}

function drawHeart(ctx, x, y, r, angle, color) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  const s = r * 0.85
  ctx.beginPath()
  ctx.moveTo(0, s * 0.82)
  ctx.bezierCurveTo(-s * 1.35, s * 0.08, -s * 1.05, -s * 1.05, 0, -s * 0.32)
  ctx.bezierCurveTo(s * 1.05, -s * 1.05, s * 1.35, s * 0.08, 0, s * 0.82)
  ctx.closePath()
  ctx.fillStyle = color
  ctx.shadowColor = 'rgba(23,23,23,0.14)'
  ctx.shadowBlur = 4
  ctx.shadowOffsetY = 2
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.fillStyle = 'rgba(255,255,255,0.48)'
  ctx.beginPath()
  ctx.ellipse(-s * 0.38, -s * 0.25, s * 0.24, s * 0.14, -0.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

Component({
  properties: {
    percent: {
      type: Number,
      value: 0,
      observer(val) {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(val) || 0)))
        this.setData({ displayPercent: clamped, isFull: clamped >= 100 })
        if (this.world) physics.syncCount(this.world, clamped, this.data.colors, true)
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
        else this.startLoop()
      }
    }
  },
  data: {
    displayPercent: 0,
    isFull: false
  },
  lifetimes: {
    ready() {
      const clamped = Math.max(0, Math.min(100, Math.round(Number(this.data.percent) || 0)))
      this.setData({ displayPercent: clamped, isFull: clamped >= 100 })
      this.world = physics.createWorld(clamped, this.data.colors)
      this.initCanvas()
    },
    detached() {
      this.detached = true
      this.stopLoop()
    }
  },
  methods: {
    initCanvas() {
      const query = this.createSelectorQuery()
      query.select('#wishing-jar-canvas').fields({ node: true, size: true }).exec(res => {
        if (this.detached) return
        const node = res?.[0]?.node
        if (!node) return
        let dpr = 2
        try {
          const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync()
          if (info?.pixelRatio > 0) dpr = Math.min(3, info.pixelRatio)
        } catch (_) {}
        node.width = physics.W * dpr
        node.height = physics.H * dpr
        const ctx = node.getContext('2d')
        ctx.scale(dpr, dpr)
        this.canvas = node
        this.ctx = ctx
        this.drawFrame()
        if (!this.data.paused) this.startLoop()
      })
    },
    startLoop() {
      if (this.detached || !this.canvas || this.rafId) return
      const loop = () => {
        if (this.detached || this.data.paused) {
          this.rafId = null
          return
        }
        physics.step(this.world)
        this.drawFrame()
        this.rafId = this.canvas.requestAnimationFrame(loop)
      }
      this.rafId = this.canvas.requestAnimationFrame(loop)
    },
    stopLoop() {
      if (this.rafId && this.canvas?.cancelAnimationFrame) {
        this.canvas.cancelAnimationFrame(this.rafId)
      }
      this.rafId = null
    },
    setTilt(gammaDeg, betaDeg) {
      if (!this.world || this.dragging) return
      physics.setGravityFromTilt(this.world, gammaDeg, betaDeg)
    },
    shake(strength = 9) {
      if (!this.world) return
      physics.shake(this.world, strength)
    },
    dropHeart(color) {
      if (!this.world) return
      physics.dropHeart(this.world, color)
      physics.shake(this.world, 3.2)
    },
    onTouchStart(event) {
      const touch = event.touches?.[0]
      if (!touch) return
      this.dragging = true
      this.dragMoved = false
      this.dragStart = { x: touch.pageX, y: touch.pageY }
      this.triggerEvent('jarinteract')
    },
    onTouchMove(event) {
      const touch = event.touches?.[0]
      if (!touch || !this.dragStart || !this.world) return
      const dx = touch.pageX - this.dragStart.x
      const dy = touch.pageY - this.dragStart.y
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) this.dragMoved = true
      physics.setGravityFromTilt(this.world, Math.max(-65, Math.min(65, dx * 0.95)), Math.max(-45, Math.min(60, -dy * 0.75)))
    },
    onTouchEnd() {
      this.dragging = false
      this.dragStart = null
      if (this.world) physics.setGravityFromTilt(this.world, 0, 0)
    },
    onTapJar() {
      if (this.dragMoved) {
        this.dragMoved = false
        return
      }
      this.triggerEvent('jartap')
    },
    drawFrame() {
      const ctx = this.ctx
      const world = this.world
      if (!ctx || !world) return
      const cx = physics.CX
      const isFull = this.data.isFull
      const dark = this.data.dark
      ctx.clearRect(0, 0, physics.W, physics.H)

      // Ambient shadow
      const sh = ctx.createRadialGradient(cx, 238, 6, cx, 238, 56)
      sh.addColorStop(0, dark ? 'rgba(0,0,0,0.45)' : (isFull ? 'rgba(216,59,104,0.20)' : 'rgba(23,23,23,0.11)'))
      sh.addColorStop(1, 'rgba(23,23,23,0)')
      ctx.fillStyle = sh
      ctx.beginPath()
      ctx.ellipse(cx, 238, 56, 8, 0, 0, Math.PI * 2)
      ctx.fill()

      // Frosted stopper cork (lifts slightly when 100%)
      const corkLift = isFull ? -6 : 0
      const corkGrad = ctx.createLinearGradient(cx - 24, 20 + corkLift, cx + 24, 48 + corkLift)
      if (dark) {
        corkGrad.addColorStop(0, '#3C3C3C')
        corkGrad.addColorStop(1, '#262626')
      } else {
        corkGrad.addColorStop(0, '#FFFFFF')
        corkGrad.addColorStop(0.55, '#F5F5F5')
        corkGrad.addColorStop(1, '#E8E8E8')
      }
      ctx.fillStyle = corkGrad
      ctx.strokeStyle = dark ? 'rgba(168,168,168,0.42)' : 'rgba(160,160,160,0.45)'
      ctx.lineWidth = 2
      roundRectPath(ctx, cx - 24, 22 + corkLift, 48, 26, 10)
      ctx.fill()
      ctx.stroke()

      // Sculpted glass body
      vialPath(ctx)
      const glassGrad = ctx.createLinearGradient(cx - 68, 60, cx + 68, 230)
      if (dark) {
        glassGrad.addColorStop(0, 'rgba(66,66,66,0.78)')
        glassGrad.addColorStop(0.5, isFull ? 'rgba(227,74,117,0.22)' : 'rgba(42,42,42,0.68)')
        glassGrad.addColorStop(1, 'rgba(26,26,26,0.88)')
      } else {
        glassGrad.addColorStop(0, 'rgba(255,255,255,0.92)')
        glassGrad.addColorStop(0.5, isFull ? 'rgba(249,230,236,0.58)' : 'rgba(255,246,249,0.42)')
        glassGrad.addColorStop(1, 'rgba(232,232,232,0.55)')
      }
      ctx.fillStyle = glassGrad
      ctx.fill()

      // Clipped interior + physical hearts
      ctx.save()
      vialPath(ctx)
      ctx.clip()
      const aura = ctx.createRadialGradient(cx, 196, 8, cx, 190, 74)
      aura.addColorStop(0, isFull ? 'rgba(216,59,104,0.22)' : 'rgba(216,59,104,0.10)')
      aura.addColorStop(1, 'rgba(216,59,104,0)')
      ctx.fillStyle = aura
      ctx.fillRect(0, 0, physics.W, physics.H)

      for (let i = 0; i < world.hearts.length; i += 1) {
        const h = world.hearts[i]
        drawHeart(ctx, h.x, h.y, h.r, h.angle, h.color)
      }
      ctx.restore()

      // Outer glass stroke
      vialPath(ctx)
      ctx.strokeStyle = isFull
        ? (dark ? 'rgba(227,74,117,0.68)' : 'rgba(216,59,104,0.52)')
        : (dark ? 'rgba(168,168,168,0.38)' : 'rgba(180,180,180,0.52)')
      ctx.lineWidth = 2.4
      ctx.stroke()

      // Curved specular highlights
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.92)'
      ctx.lineWidth = 5
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(cx - 54, 118)
      ctx.quadraticCurveTo(cx - 56, 165, cx - 48, 202)
      ctx.stroke()

      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.55)'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.moveTo(cx + 54, 128)
      ctx.lineTo(cx + 52, 184)
      ctx.stroke()

      // Neck collar ring
      roundRectPath(ctx, cx - 32, 44, 64, 8, 4)
      ctx.fillStyle = dark ? '#333333' : '#FFFFFF'
      ctx.fill()
      ctx.strokeStyle = dark ? 'rgba(168,168,168,0.38)' : 'rgba(180,180,180,0.45)'
      ctx.lineWidth = 1.6
      ctx.stroke()
    }
  }
})
