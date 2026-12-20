const themeManager = require('../../utils/theme-manager')
const { createActionBag, pickCelebrateVariant, INTERACTION_REACTIONS } = require('../../utils/puppy-actions')

const PUPPY_SRC_MAP = {
  default: '/assets/companion/puppy-default.png',
  christmas: '/assets/companion/puppy-christmas.png',
  disney: '/assets/companion/puppy-disney.png',
  birthday: '/assets/companion/puppy-birthday.png'
}

function resolveSkinId(skin) {
  return PUPPY_SRC_MAP[skin] ? skin : 'default'
}

function resolvePuppySrc(skin) {
  return PUPPY_SRC_MAP[resolveSkinId(skin)]
}

Component({
  properties: {
    compact: { type: Boolean, value: false },
    dark: { type: Boolean, value: false },
    skin: {
      type: String,
      value: '',
      observer(next) {
        if (next) {
          const skinId = resolveSkinId(next)
          this.setData({ activeSkin: skinId, puppySrc: resolvePuppySrc(skinId) })
        }
      }
    },
    paused: {
      type: Boolean,
      value: false,
      observer(next) {
        if (next) this.stopCycle(true)
        else {
          this.scheduleNextAction(2400)
          this.scheduleNextBlink(1600)
        }
      }
    }
  },
  data: {
    mood: 'resting', // resting | acting | happy | celebrate
    activeSkin: 'default',
    currentAction: '',
    actionProp: '',
    actionPropTone: 'brand',
    showBlush: false,
    eyeState: 'open', // open | blink | wink-left | wink-right | closed | happy-squint
    celebrateVariant: '',
    celebrateText: '',
    celebrateColor: '',
    puppySrc: PUPPY_SRC_MAP.default
  },
  lifetimes: {
    attached() {
      this.actionBag = createActionBag()
      this.syncSkin()
      if (!this.data.paused) {
        this.scheduleNextAction(2200)
        this.scheduleNextBlink(1400)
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
        this.scheduleNextAction(2000)
        this.scheduleNextBlink(1500)
      }
    },
    hide() {
      this.stopCycle(true)
    }
  },
  methods: {
    syncSkin() {
      const skinId = resolveSkinId(this.data.skin || themeManager.getSkin?.() || 'default')
      const nextSrc = resolvePuppySrc(skinId)
      if (nextSrc !== this.data.puppySrc || skinId !== this.data.activeSkin) {
        this.setData({ activeSkin: skinId, puppySrc: nextSrc })
      }
    },
    stopCycle(resetVisual = false) {
      clearTimeout(this.actionTimer)
      clearTimeout(this.resetTimer)
      clearTimeout(this.happyTimer)
      clearTimeout(this.blinkTimer)
      clearTimeout(this.blinkEndTimer)
      this.actionTimer = null
      this.resetTimer = null
      this.happyTimer = null
      this.blinkTimer = null
      this.blinkEndTimer = null
      if (resetVisual && !this.detached && (this.data.mood !== 'resting' || this.data.eyeState !== 'open')) {
        this.setData({
          mood: 'resting',
          currentAction: '',
          actionProp: '',
          showBlush: false,
          eyeState: 'open',
          celebrateVariant: '',
          celebrateText: '',
          celebrateColor: ''
        })
      }
    },
    // Natural organic blinking loop (with occasional cute double-blink)
    scheduleNextBlink(customDelay) {
      if (this.detached || this.data.paused) return
      clearTimeout(this.blinkTimer)
      const delay = typeof customDelay === 'number'
        ? customDelay
        : (2600 + Math.floor(Math.random() * 3000))
      this.blinkTimer = setTimeout(() => {
        if (this.detached || this.data.paused) return
        this.blinkOnce()
      }, delay)
    },
    blinkOnce(allowDouble = true) {
      if (this.detached || this.data.paused) return
      // Don't override active wink, happy-squint, or sleepy closed eyes
      if (this.data.eyeState !== 'open') {
        this.scheduleNextBlink(1800)
        return
      }
      clearTimeout(this.blinkEndTimer)
      this.setData({ eyeState: 'blink' })
      this.blinkEndTimer = setTimeout(() => {
        if (this.detached) return
        if (this.data.eyeState === 'blink') {
          this.setData({ eyeState: 'open' })
        }
        if (allowDouble && Math.random() < 0.24 && !this.data.paused) {
          this.blinkTimer = setTimeout(() => this.blinkOnce(false), 180)
        } else {
          this.scheduleNextBlink()
        }
      }, 155)
    },
    scheduleNextAction(customDelay) {
      if (this.detached || this.data.paused) return
      clearTimeout(this.actionTimer)
      const delay = typeof customDelay === 'number'
        ? customDelay
        : (4200 + Math.floor(Math.random() * 3400))
      this.actionTimer = setTimeout(() => {
        if (this.detached || this.data.paused) return
        this.playRandomAction()
      }, delay)
    },
    playRandomAction() {
      if (this.detached || this.data.paused) return
      if (this.data.mood === 'happy' || this.data.mood === 'celebrate') return
      if (!this.actionBag) this.actionBag = createActionBag()
      const action = this.actionBag.next()
      clearTimeout(this.resetTimer)
      const nextEye = action.eyeMode || 'open'
      this.setData({
        mood: 'acting',
        currentAction: action.id,
        actionProp: action.prop || '',
        actionPropTone: action.propTone || 'brand',
        showBlush: Boolean(action.blush),
        eyeState: nextEye
      })
      this.resetTimer = setTimeout(() => {
        if (this.detached) return
        if (this.data.mood === 'happy' || this.data.mood === 'celebrate') return
        this.setData({
          mood: 'resting',
          currentAction: '',
          actionProp: '',
          showBlush: false,
          eyeState: 'open'
        })
        if (!this.data.paused) {
          this.scheduleNextAction()
          this.scheduleNextBlink(1600)
        }
      }, action.duration || 2200)
    },
    // Heart earned -> adorable WINK + joyful hop + floating heart burst!
    celebrate(options = {}) {
      if (this.detached) return
      this.stopCycle()
      const hearts = Math.max(1, Number(options.hearts) || 1)
      const text = options.text || `+${hearts} ♡`
      const color = options.color || ''
      const variant = pickCelebrateVariant()
      const winkEye = options.eyeMode || variant.eyeMode || 'wink-right'
      this.setData({
        mood: 'celebrate',
        currentAction: '',
        actionProp: '',
        showBlush: true,
        eyeState: winkEye,
        celebrateVariant: variant.id,
        celebrateText: text,
        celebrateColor: color
      })
      this.happyTimer = setTimeout(() => {
        if (this.detached) return
        this.setData({
          mood: 'resting',
          showBlush: false,
          eyeState: 'open',
          celebrateVariant: '',
          celebrateText: '',
          celebrateColor: ''
        })
        if (!this.data.paused) {
          this.scheduleNextAction(3800)
          this.scheduleNextBlink(1800)
        }
      }, variant.duration || 1950)
    },
    // Reactive choreography when user pats, plucks string, sends postcard, updates mood/status, switches cards, or triggers rain
    react(type, options = {}) {
      if (this.detached || this.data.mood === 'celebrate') return
      const preset = INTERACTION_REACTIONS[type]
      if (!preset) return
      clearTimeout(this.actionTimer)
      clearTimeout(this.resetTimer)
      clearTimeout(this.blinkTimer)
      clearTimeout(this.blinkEndTimer)
      const duration = options.duration || preset.duration || 1600
      this.setData({
        mood: 'acting',
        currentAction: preset.actionId,
        actionProp: options.prop !== undefined ? options.prop : preset.prop,
        actionPropTone: preset.propTone || 'brand',
        showBlush: Boolean(preset.blush),
        eyeState: preset.eyeMode === 'blink' ? 'blink' : (preset.eyeMode || 'open')
      })
      if (preset.eyeMode === 'blink') {
        this.blinkEndTimer = setTimeout(() => {
          if (!this.detached && this.data.eyeState === 'blink') {
            this.setData({ eyeState: 'open' })
          }
        }, 170)
      }
      this.resetTimer = setTimeout(() => {
        if (this.detached || this.data.mood === 'celebrate' || this.data.mood === 'happy') return
        this.setData({
          mood: 'resting',
          currentAction: '',
          actionProp: '',
          showBlush: false,
          eyeState: 'open'
        })
        if (!this.data.paused) {
          this.scheduleNextAction(3600)
          this.scheduleNextBlink(1800)
        }
      }, duration)
    },
    onTapCompanion() {
      if (this.detached) return
      this.stopCycle()
      this.setData({
        mood: 'happy',
        currentAction: '',
        actionProp: '',
        showBlush: true,
        eyeState: 'wink-right',
        celebrateVariant: '',
        celebrateText: ''
      })
      this.triggerEvent('tapcompanion')
      this.happyTimer = setTimeout(() => {
        if (this.detached) return
        this.setData({ mood: 'resting', showBlush: false, eyeState: 'open' })
        if (!this.data.paused) {
          this.scheduleNextAction(4600)
          this.scheduleNextBlink(1800)
        }
      }, 1250)
    }
  }
})
