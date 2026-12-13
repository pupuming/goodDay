function phaseFor(event, now = Date.now()) {
  if (now < event.startAt) return 'before'
  if (now < event.endAt) return 'during'
  return 'after'
}

function countdown(timestamp, now = Date.now()) {
  const remaining = Math.max(0, timestamp - now)
  const totalSeconds = Math.floor(remaining / 1000)
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    reached: remaining === 0
  }
}

function formatDate(timestamp, options = {}) {
  const date = new Date(timestamp)
  const month = date.getMonth() + 1
  const day = date.getDate()
  const hour = String(date.getHours()).padStart(2, '0')
  const minute = String(date.getMinutes()).padStart(2, '0')
  if (options.time) return `${month}月${day}日 ${hour}:${minute}`
  if (options.year) return `${date.getFullYear()}年${month}月${day}日`
  return `${month}月${day}日`
}

function durationLabel(startAt, endAt) {
  return `${formatDate(startAt)} — ${formatDate(endAt)}`
}

module.exports = { phaseFor, countdown, formatDate, durationLabel }
