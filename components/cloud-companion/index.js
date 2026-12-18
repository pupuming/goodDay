Component({
  properties: {
    compact: { type: Boolean, value: false },
    dark: { type: Boolean, value: false },
    paused: {
      type: Boolean,
      value: false,
      observer(next) {
        if (next) this.stopCycle()
        else this.scheduleNextPeek(2600)
      }
    }
  },
  data: {
    mood: 'resting', // resting | peeking | happy
    blinking: false,
    showWhisper: false
  },
  lifetimes: {
    attached() {
      if (!this.data.paused) {
        this.scheduleNextPeek(2400)
      }
    },
    detached() {
      this.detached = true
      this.stopCycle()
    }
  },
  pageLifetimes: {
    show() {
      if (!this.detached && !this.data.paused) {
        this.scheduleNextPeek(2200)
      }
    },
    hide() {
      this.stopCycle()
    }
  },
  methods: {
    stopCycle() {
      clearTimeout(this.peekTimer)
      clearTimeout(this.hideTimer)
      clearTimeout(this.blinkTimer)
      clearTimeout(this.blinkEndTimer)
      clearTimeout(this.happyTimer)
      this.peekTimer = null
      this.hideTimer = null
      this.blinkTimer = null
      this.blinkEndTimer = null
      this.happyTimer = null
    },
    scheduleNextPeek(customDelay) {
      if (this.detached || this.data.paused) return
      clearTimeout(this.peekTimer)
      const delay = typeof customDelay === 'number'
        ? customDelay
        : (6800 + Math.floor(Math.random() * 4400))
      this.peekTimer = setTimeout(() => {
        if (this.detached || this.data.paused) return
        this.peekOnce()
      }, delay)
    },
    peekOnce(duration = 3200) {
      if (this.detached || this.data.paused || this.data.mood === 'happy') return
      clearTimeout(this.hideTimer)
      clearTimeout(this.blinkTimer)
      clearTimeout(this.blinkEndTimer)
      const showWhisper = Math.random() > 0.35
      this.setData({ mood: 'peeking', blinking: false, showWhisper })
      this.blinkTimer = setTimeout(() => {
        if (this.detached || this.data.mood !== 'peeking') return
        this.setData({ blinking: true })
        this.blinkEndTimer = setTimeout(() => {
          if (this.detached) return
          this.setData({ blinking: false })
        }, 180)
      }, 1150)
      this.hideTimer = setTimeout(() => {
        if (this.detached || this.data.mood === 'happy') return
        this.setData({ mood: 'resting', blinking: false, showWhisper: false })
        this.scheduleNextPeek()
      }, duration)
    },
    onTapCompanion() {
      if (this.detached) return
      this.stopCycle()
      this.setData({ mood: 'happy', blinking: false, showWhisper: false })
      this.triggerEvent('tapcompanion')
      this.happyTimer = setTimeout(() => {
        if (this.detached) return
        this.setData({ mood: 'resting', blinking: false, showWhisper: false })
        if (!this.data.paused) this.scheduleNextPeek(5200)
      }, 1250)
    }
  }
})
