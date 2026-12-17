const { destinationImage } = require('./places')

const DEFAULT_CROP = { zoom: 1, x: 50, y: 50 }
const FALLBACK_COVER = '/assets/travel/travel-hero.jpg'

function systemCover(event) {
  return event.coverImage || destinationImage(event)
}

function coverStyle(crop = DEFAULT_CROP) {
  return 'object-position:' + crop.x + '% ' + crop.y +
    '%;transform-origin:' + crop.x + '% ' + crop.y + '%;transform:scale(' + crop.zoom + ')'
}

function coverRevision(event) {
  return event.coverRevision || event.customCoverVersion || ''
}

module.exports = { DEFAULT_CROP, FALLBACK_COVER, systemCover, coverStyle, coverRevision }
