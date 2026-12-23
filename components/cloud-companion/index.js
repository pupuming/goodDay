const themeManager = require('../../utils/theme-manager')
const { createActionBag, pickCelebrateVariant, INTERACTION_REACTIONS } = require('../../utils/puppy-actions')

// Top-left corners of the 40 × 48 eye crops in each 240 × 240 portrait.
const EYE_POSITIONS = {
  default: [[66, 60], [134, 60]],
  christmas: [[66, 60], [134, 60]],
  disney: [[70, 101], [129, 102]],
  birthday: [[67, 77], [132, 77]]
}
const BLINK_DURATION = 225
const WINK_DURATION = 285

function resolveSkinId(skin) {
  return Object.prototype.hasOwnProperty.call(EYE_POSITIONS, skin) ? skin : 'default'
}

function getPortrait(skin) {
  const stem = `/assets/companion/puppy-${skin}`
  return {
    activeSkin: skin,
    puppySrc: `${stem}.png`,
    eyeSpriteSrc: `${stem}-eyes.png`,
    eyePatches: EYE_POSITIONS[skin].map(([x, y], index) => ({
      side: index === 0 ? 'left' : 'right',
      style: `left:${x / 2.4}%;top:${y / 2.4}%`
    }))
  }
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
          if (skinId !== this.data.activeSkin) this.setData(getPortrait(skinId))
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
    ...getPortrait('default'),
    currentAction: '',
    actionProp: '',
    actionPropTone: 'brand',
    showBlush: false,
    eyeState: 'open', // open | blink | wink-left | wink-right | closed | happy-squint
    celebrateVariant: '',
    celebrateText: '',
    celebrateColor: ''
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
      if (skinId !== this.data.activeSkin) this.setData(getPortrait(skinId))
    },
    scheduleEyeReset(eyeState, done) {
      clearTimeout(this.blinkEndTimer)
      this.blinkEndTimer = null
      const duration = eyeState === 'blink' ? BLINK_DURATION
        : eyeState === 'wink-left' || eyeState === 'wink-right' ? WINK_DURATION : 0
      if (!duration) return
      this.blinkEndTimer = setTimeout(() => {
        this.blinkEndTimer = null
        if (this.detached) return
        if (this.data.eyeState === eyeState) this.setData({ eyeState: 'open' })
        if (done) done()
      }, duration)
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
      this.setData({ eyeState: 'blink' })
      this.scheduleEyeReset('blink', () => {
        if (allowDouble && Math.random() < 0.24 && !this.data.paused) {
          this.blinkTimer = setTimeout(() => this.blinkOnce(false), 180)
        } else {
          this.scheduleNextBlink()
        }
      })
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
      this.scheduleEyeReset(nextEye)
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
      this.scheduleEyeReset(winkEye)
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
      const duration = options.duration || preset.duration || 1600
      const eyeState = preset.eyeMode || 'open'
      this.setData({
        mood: 'acting',
        currentAction: preset.actionId,
        actionProp: options.prop !== undefined ? options.prop : preset.prop,
        actionPropTone: preset.propTone || 'brand',
        showBlush: Boolean(preset.blush),
        eyeState
      })
      this.scheduleEyeReset(eyeState)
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
      this.scheduleEyeReset('wink-right')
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
