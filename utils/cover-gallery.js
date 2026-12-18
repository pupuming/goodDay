const store = require('./store')
const { DEFAULT_CROP, systemCover, coverStyle, FALLBACK_COVER } = require('./event-cover')

function entries(event) {
  if (event.customCovers?.length) return event.customCovers
  return event.customCoverVersion ? [{ id: 'legacy', crop: event.customCoverCrop || DEFAULT_CROP }] : []
}

function loadGallery(page, event) {
  const actor = store.getState()?.user?.id
  const identity = [actor, event.id, event.customCoverVersion, systemCover(event)].join(':')
  if (page.gallery?.identity === identity && !page.gallery.retry) return
  const gallery = { identity, slides: [], retry: false }
  page.gallery = gallery
  page.selectedCover = ''
  page.setData({ coverKey: identity, coverSlides: [], heroImage: systemCover(event) })
  const items = entries(event)
  if (!items.length) return
  const current = () => page.gallery === gallery && page.data.event?.id === event.id &&
    store.getState()?.user?.id === actor
  // Fetch pairs in order so a late response cannot reorder photos being viewed.
  async function readPair(start) {
    if (!current() || start >= items.length) return
    const pair = []
    await Promise.all(items.slice(start, start + 2).map((item, i) => {
      const receive = image => {
        if (image.src) pair[i] = { id: item.id, src: image.src, style: coverStyle(item.crop) }
      }
      return item.id === 'legacy' ? store.showEventCover?.(page, event, receive)
        : store.showEventCover?.(page, event, '', receive, item.id)
    }))
    if (!current()) return
    const loaded = pair.filter(Boolean)
    if (loaded.length < Math.min(2, items.length - start)) gallery.retry = true
    gallery.slides.push(...loaded)
    page.setData({ coverSlides: gallery.slides.slice() })
    if (loaded.length) page.updateCoverSources?.()
    if (page.coverHidden) { gallery.retry = true; return }
    await readPair(start + 2)
  }
  return readPair(0)
}

function galleryError(e) {
  const src = e.detail?.src || e.currentTarget?.dataset.src
  if (!src || !this.gallery) return
  this.gallery.retry = true
  if (src === this.data.heroImage) {
    if (src !== FALLBACK_COVER) this.setData({ heroImage: FALLBACK_COVER })
    return
  }
  this.gallery.slides = this.gallery.slides.filter(item => item.src !== src)
  this.setData({ coverSlides: this.gallery.slides })
}

module.exports = { loadGallery, galleryError, entries }
