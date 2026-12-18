const themeManager = require('../../utils/theme-manager')

const PUPPY_SRC_MAP = {
  default: '/assets/companion/puppy-default.png',
  christmas: '/assets/companion/puppy-christmas.png',
  disney: '/assets/companion/puppy-disney.png',
  birthday: '/assets/companion/puppy-birthday.png'
}

function resolvePuppySrc(skin) {
  return PUPPY_SRC_MAP[skin] || PUPPY_SRC_MAP.default
}

Component({
  properties: {
    compact: { type: Boolean, value: false },
    dark: { type: Boolean, value: false },
    skin: {
      type: String,
      value: '',
      observer(next) {
        if (next) this.setData({ puppySrc: resolvePuppySrc(next) })
      }
    },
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
    showWhisper: false,
    puppySrc: PUPPY_SRC_MAP.default
  },
  lifetimes: {
    attached() {
      this.syncSkin()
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
      this.syncSkin()
      if (!this.detached && !this.data.paused) {
        this.scheduleNextPeek(2200)
      }
    },
    hide() {
      this.stopCycle()
    }
  },
  methods: {
    syncSkin() {
      const currentSkin = this.data.skin || themeManager.getSkin?.() || 'default'
      const nextSrc = resolvePuppySrc(currentSkin)
      if (nextSrc !== this.data.puppySrc) {
        this.setData({ puppySrc: nextSrc })
      }
    },
    stopCycle() {
      clearTimeout(this.peekTimer)
      clearTimeout(this.hideTimer)
      clearTimeout(this.happyTimer)
      this.peekTimer = null
      this.hideTimer = null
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
      const showWhisper = Math.random() > 0.35
      this.setData({ mood: 'peeking', showWhisper })
      this.hideTimer = setTimeout(() => {
        if (this.detached || this.data.mood === 'happy') return
        this.setData({ mood: 'resting', showWhisper: false })
        this.scheduleNextPeek()
      }, duration)
    },
    onTapCompanion() {
      if (this.detached) return
      this.stopCycle()
      this.setData({ mood: 'happy', showWhisper: false })
      this.triggerEvent('tapcompanion')
      this.happyTimer = setTimeout(() => {
        if (this.detached) return
        this.setData({ mood: 'resting', showWhisper: false })
        if (!this.data.paused) this.scheduleNextPeek(5200)
      }, 1250)
    }
  }
})
