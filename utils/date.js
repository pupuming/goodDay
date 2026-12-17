const BUSINESS_OFFSET = 8 * 60 * 60 * 1000

function businessDay(timestamp = Date.now()) {
  const value = new Date(Number(timestamp) + BUSINESS_OFFSET)
  return Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 10) : ''
}

function localDay(timestamp = Date.now()) {
  const value = new Date(Number(timestamp))
  if (!Number.isFinite(value.getTime())) return ''
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${value.getFullYear()}-${month}-${day}`
}

function businessDateLabel(timestamp = Date.now()) {
  const value = new Date(Number(timestamp) + BUSINESS_OFFSET)
  return (value.getUTCMonth() + 1) + '月' + value.getUTCDate() + '日 · 星期' + '日一二三四五六'[value.getUTCDay()]
}

function businessDateTime(day, time) {
  return Date.parse(day + 'T' + time + '+08:00')
}

function businessTime(timestamp) {
  const value = new Date(Number(timestamp) + BUSINESS_OFFSET)
  return Number.isFinite(value.getTime()) ? value.toISOString().slice(11, 16) : ''
}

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
  const date = new Date(timestamp + BUSINESS_OFFSET)
  const month = date.getUTCMonth() + 1
  const day = date.getUTCDate()
  const hour = String(date.getUTCHours()).padStart(2, '0')
  const minute = String(date.getUTCMinutes()).padStart(2, '0')
  if (options.time) return `${month}月${day}日 ${hour}:${minute}`
  if (options.year) return `${date.getUTCFullYear()}年${month}月${day}日`
  return `${month}月${day}日`
}

function durationLabel(startAt, endAt) {
  return `${formatDate(startAt)} — ${formatDate(endAt)}`
}

module.exports = { businessDay, localDay, businessDateLabel, businessDateTime, businessTime, phaseFor, countdown, formatDate, durationLabel }
