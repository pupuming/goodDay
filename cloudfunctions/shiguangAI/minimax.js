const https = require('https')

const keepAliveAgent = new https.Agent({ keepAlive: true, keepAliveMsecs: 30000, maxSockets: 8 })

const DEFAULT_BASE_URL = 'https://api.minimax.cn'
const DEFAULT_TEXT_MODEL = 'MiniMax-M3'
const DEFAULT_TTS_MODEL = 'speech-2.8-hd'
const DEFAULT_IMAGE_MODEL = 'image-01'
const DEFAULT_ASR_MODEL = 'asr-1.0'
const DEFAULT_TIMEOUT_MS = 20000

const VOICE_PRESETS = {
  warm_female: { key: 'warm_female', label: '温柔女声', voiceId: 'female-yujie', speed: 0.96 },
  calm_male: { key: 'calm_male', label: '清朗男声', voiceId: 'male-qn-qingse', speed: 0.95 },
  radio_soft: { key: 'radio_soft', label: '深夜电台', voiceId: 'presenter_female', speed: 0.92 }
}

const FORCED_THINKING_RE = /MiniMax-(M3\.1|M4)/i

function stripThinking(text) {
  if (typeof text !== 'string') return ''
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^\s*```(?:json|text|markdown)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim()
}

function extractJson(text) {
  const cleaned = stripThinking(text)
  if (!cleaned) return null
  try {
    return JSON.parse(cleaned)
  } catch (_) {}
  const firstObj = cleaned.indexOf('{')
  const lastObj = cleaned.lastIndexOf('}')
  if (firstObj !== -1 && lastObj > firstObj) {
    try {
      return JSON.parse(cleaned.slice(firstObj, lastObj + 1))
    } catch (_) {}
  }
  const firstArr = cleaned.indexOf('[')
  const lastArr = cleaned.lastIndexOf(']')
  if (firstArr !== -1 && lastArr > firstArr) {
    try {
      return JSON.parse(cleaned.slice(firstArr, lastArr + 1))
    } catch (_) {}
  }
  return null
}

function defaultTransport(urlStr, headers, bodyObj, timeoutMs) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(urlStr)
    const isRawBuffer = Buffer.isBuffer(bodyObj)
    const payload = isRawBuffer ? bodyObj : Buffer.from(JSON.stringify(bodyObj), 'utf8')
    const baseHeaders = isRawBuffer ? {} : { 'Content-Type': 'application/json' }
    const req = https.request({
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || 443,
      path: parsedUrl.pathname + parsedUrl.search,
      method: 'POST',
      agent: keepAliveAgent,
      headers: {
        ...baseHeaders,
        'Content-Length': payload.length,
        ...headers
      },
      timeout: timeoutMs
    }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8')
        let data = null
        try { data = JSON.parse(raw) } catch (_) {}
        resolve({ statusCode: res.statusCode, data, raw })
      })
    })
    req.on('timeout', () => {
      req.destroy()
      reject(Object.assign(new Error('AI 响应超时，请稍后再试'), { code: 'AI_TIMEOUT', publicMessage: 'AI 响应有点慢，稍后再试一次吧' }))
    })
    req.on('error', err => {
      reject(Object.assign(new Error(err.message || '网络请求失败'), { code: 'AI_NETWORK', publicMessage: 'AI 服务暂时不可用，请稍后重试' }))
    })
    req.write(payload)
    req.end()
  })
}

function resolveApiKey(overrideKey) {
  const key = (overrideKey || process.env.MINIMAX_API_KEY || '').trim()
  if (!key) {
    throw Object.assign(new Error('MINIMAX_API_KEY is not configured'), {
      code: 'AI_UNCONFIGURED',
      publicMessage: 'AI 能力暂未配置完成'
    })
  }
  return key
}

function resolveBaseUrl(overrideUrl) {
  return (overrideUrl || process.env.MINIMAX_BASE_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, '')
}

async function callText({
  system = '',
  user = '',
  model,
  maxTokens = 320,
  temperature = 0.8,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  apiKey,
  baseUrl,
  transport = defaultTransport
}) {
  const key = resolveApiKey(apiKey)
  const root = resolveBaseUrl(baseUrl)
  const targetModel = (model || process.env.MINIMAX_MODEL || DEFAULT_TEXT_MODEL).trim()
  const forcedThinking = FORCED_THINKING_RE.test(targetModel)
  const safeMaxTokens = forcedThinking ? Math.max(1024, maxTokens) : Math.max(64, maxTokens)

  const body = {
    model: targetModel,
    max_tokens: safeMaxTokens,
    temperature,
    messages: [{ role: 'user', content: user }]
  }
  if (system) body.system = system
  if (!forcedThinking) {
    body.thinking = { type: 'disabled' }
  }

  const endpoint = `${root}/anthropic/v1/messages`
  const res = await transport(endpoint, {
    'x-api-key': key,
    'anthropic-version': '2023-06-01',
    Authorization: `Bearer ${key}`
  }, body, timeoutMs)

  if (res.statusCode < 200 || res.statusCode >= 300 || !res.data) {
    const errMsg = res.data?.error?.message || res.raw?.slice(0, 200) || `HTTP ${res.statusCode}`
    throw Object.assign(new Error(`MiniMax text error (${res.statusCode}): ${errMsg}`), {
      code: 'AI_UPSTREAM',
      statusCode: res.statusCode,
      publicMessage: 'AI 灵感暂时开小差了，稍后再试'
    })
  }

  const blocks = Array.isArray(res.data.content) ? res.data.content : []
  const textParts = blocks.filter(b => b && b.type === 'text' && typeof b.text === 'string').map(b => b.text)
  const text = stripThinking(textParts.join('\n'))
  if (!text) {
    throw Object.assign(new Error('MiniMax returned empty text'), {
      code: 'AI_EMPTY',
      publicMessage: 'AI 这次没组织好词，再点一次试试'
    })
  }

  return {
    text,
    model: res.data.model || targetModel,
    usage: res.data.usage || null
  }
}

async function callSpeech({
  text,
  voiceKey = 'warm_female',
  speed,
  model,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  apiKey,
  baseUrl,
  transport = defaultTransport
}) {
  const key = resolveApiKey(apiKey)
  const root = resolveBaseUrl(baseUrl)
  const targetModel = (model || process.env.MINIMAX_TTS_MODEL || DEFAULT_TTS_MODEL).trim()
  const preset = VOICE_PRESETS[voiceKey] || VOICE_PRESETS.warm_female
  const cleanText = String(text || '').trim().slice(0, 300)
  if (!cleanText) {
    throw Object.assign(new Error('TTS text is empty'), {
      code: 'INVALID_INPUT',
      publicMessage: '先写一段回忆文字，再合成语音明信片吧'
    })
  }

  const endpoint = `${root}/v1/t2a_v2`
  const body = {
    model: targetModel,
    text: cleanText,
    stream: false,
    voice_setting: {
      voice_id: preset.voiceId,
      speed: Number.isFinite(speed) ? speed : preset.speed,
      vol: 1,
      pitch: 0
    },
    audio_setting: {
      sample_rate: 32000,
      bitrate: 128000,
      format: 'mp3',
      channel: 1
    }
  }

  const res = await transport(endpoint, {
    Authorization: `Bearer ${key}`
  }, body, timeoutMs)

  const statusCode = res.data?.base_resp?.status_code
  const audioHex = res.data?.data?.audio
  if (res.statusCode < 200 || res.statusCode >= 300 || statusCode !== 0 || !audioHex) {
    const errMsg = res.data?.base_resp?.status_msg || res.raw?.slice(0, 200) || `HTTP ${res.statusCode}`
    throw Object.assign(new Error(`MiniMax TTS error (${res.statusCode}/${statusCode}): ${errMsg}`), {
      code: 'AI_TTS_UPSTREAM',
      publicMessage: '有声明信片合成失败，请稍后重试'
    })
  }

  const buffer = Buffer.from(audioHex, 'hex')
  return {
    buffer,
    voiceKey: preset.key,
    voiceLabel: preset.label,
    model: targetModel,
    audioLengthMs: Number(res.data?.extra_info?.audio_length) || 0,
    audioSize: buffer.length
  }
}

function downloadUrlBuffer(urlStr, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const req = https.get(urlStr, { timeout: timeoutMs }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return downloadUrlBuffer(res.headers.location, timeoutMs).then(resolve, reject)
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        return reject(new Error(`Image download HTTP ${res.statusCode}`))
      }
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve(Buffer.concat(chunks)))
    })
    req.on('timeout', () => {
      req.destroy()
      reject(new Error('Image download timeout'))
    })
    req.on('error', reject)
  })
}

async function callImage({
  prompt,
  aspectRatio = '4:3',
  model,
  timeoutMs = 20000,
  apiKey,
  baseUrl,
  transport = defaultTransport,
  downloader = downloadUrlBuffer
}) {
  const key = resolveApiKey(apiKey)
  const root = resolveBaseUrl(baseUrl)
  const targetModel = (model || process.env.MINIMAX_IMAGE_MODEL || DEFAULT_IMAGE_MODEL).trim()
  const cleanPrompt = String(prompt || '').trim().slice(0, 900)
  if (!cleanPrompt) {
    throw Object.assign(new Error('Image prompt is empty'), {
      code: 'INVALID_INPUT',
      publicMessage: '画作提示词为空，请稍后重试'
    })
  }

  const attempts = [
    { root, format: 'base64' },
    { root, format: 'url' }
  ]
  if (root === DEFAULT_BASE_URL && transport === defaultTransport) {
    attempts.push({ root: 'https://api.minimaxi.com', format: 'url' })
  }

  let lastErr = null
  for (const attempt of attempts) {
    const endpoint = `${attempt.root}/v1/image_generation`
    const body = {
      model: targetModel,
      prompt: cleanPrompt,
      aspect_ratio: aspectRatio,
      response_format: attempt.format,
      n: 1,
      prompt_optimizer: false
    }
    try {
      const res = await transport(endpoint, {
        Authorization: `Bearer ${key}`
      }, body, timeoutMs)

      const statusCode = res.data?.base_resp?.status_code
      const base64List = res.data?.data?.image_base64
      const urlList = res.data?.data?.image_urls
      const firstBase64 = Array.isArray(base64List) ? base64List[0] : ''
      const firstUrl = Array.isArray(urlList) ? urlList[0] : ''

      if (res.statusCode >= 200 && res.statusCode < 300 && (statusCode === 0 || statusCode === undefined)) {
        if (firstBase64) {
          const buffer = Buffer.from(firstBase64, 'base64')
          return { buffer, model: targetModel, mimeType: 'image/jpeg', imageSize: buffer.length }
        }
        if (firstUrl) {
          const buffer = await downloader(firstUrl, 12000)
          if (buffer && buffer.length > 100) {
            return { buffer, model: targetModel, mimeType: 'image/jpeg', imageSize: buffer.length }
          }
        }
      }

      const errMsg = res.data?.base_resp?.status_msg || res.data?.error?.message || res.raw?.slice(0, 200) || `HTTP ${res.statusCode}`
      lastErr = Object.assign(new Error(`MiniMax image error (${res.statusCode}/${statusCode}): ${errMsg}`), {
        code: 'AI_IMAGE_UPSTREAM',
        upstreamCode: statusCode,
        upstreamMessage: errMsg,
        publicMessage: '插画绘制暂时不可用'
      })
      // If auth/balance/plan explicitly rejected, no need to retry alternate formats
      if (statusCode === 1004 || statusCode === 1008 || statusCode === 2049) break
      if (transport !== defaultTransport) break
    } catch (err) {
      lastErr = err
      if (transport !== defaultTransport) break
    }
  }
  throw lastErr || Object.assign(new Error('MiniMax image generation failed'), {
    code: 'AI_IMAGE_UPSTREAM',
    publicMessage: '插画绘制暂时不可用'
  })
}

function buildMultipartForm(fields, file) {
  const boundary = '----GooddaysBoundary' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
  const chunks = []
  for (const [name, value] of Object.entries(fields || {})) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`, 'utf8'))
  }
  if (file?.buffer) {
    const safeName = String(file.filename || 'voice.mp3').replace(/[^a-zA-Z0-9._-]/g, '_')
    const mime = file.contentType || 'audio/mpeg'
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\nContent-Type: ${mime}\r\n\r\n`, 'utf8'))
    chunks.push(file.buffer)
    chunks.push(Buffer.from('\r\n', 'utf8'))
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'))
  return { boundary, buffer: Buffer.concat(chunks) }
}

async function callAsr({
  audioBuffer,
  filename = 'voice.mp3',
  contentType = 'audio/mpeg',
  language = 'zh',
  model,
  timeoutMs = 18000,
  apiKey,
  baseUrl,
  transport = defaultTransport
}) {
  const key = resolveApiKey(apiKey)
  const root = resolveBaseUrl(baseUrl)
  const targetModel = (model || process.env.MINIMAX_ASR_MODEL || DEFAULT_ASR_MODEL).trim()
  if (!Buffer.isBuffer(audioBuffer) || audioBuffer.length < 16) {
    throw Object.assign(new Error('ASR audio buffer is empty'), {
      code: 'INVALID_INPUT',
      publicMessage: '没有听到声音，按住说话再试一次吧'
    })
  }

  const { boundary, buffer } = buildMultipartForm(
    { model: targetModel, response_format: 'json' },
    { filename, contentType, buffer: audioBuffer }
  )
  const endpoint = `${root}/v1/speech_to_text`
  const res = await transport(endpoint, {
    Authorization: `Bearer ${key}`,
    'Content-Type': `multipart/form-data; boundary=${boundary}`,
    language
  }, buffer, timeoutMs)

  const text = String(res.data?.text || res.data?.data?.text || '').trim()
  if (res.statusCode < 200 || res.statusCode >= 300 || !text) {
    const errMsg = res.data?.base_resp?.status_msg || res.data?.error?.message || res.raw?.slice(0, 200) || `HTTP ${res.statusCode}`
    throw Object.assign(new Error(`MiniMax ASR error (${res.statusCode}): ${errMsg}`), {
      code: 'AI_ASR_UPSTREAM',
      statusCode: res.statusCode,
      publicMessage: '没太听清刚才那句，可以再说一遍或切文字发给我'
    })
  }
  return {
    text,
    model: targetModel,
    durationSec: Number(res.data?.duration) || 0
  }
}

function preconnect(timeoutMs = 2500, overrideUrl) {
  return new Promise(resolve => {
    try {
      const root = resolveBaseUrl(overrideUrl)
      const parsed = new URL(root)
      const req = https.request({
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: '/',
        method: 'HEAD',
        agent: keepAliveAgent,
        timeout: timeoutMs
      }, res => {
        res.resume()
        resolve(true)
      })
      req.on('timeout', () => { req.destroy(); resolve(false) })
      req.on('error', () => resolve(false))
      req.end()
    } catch (_) {
      resolve(false)
    }
  })
}

module.exports = {
  DEFAULT_BASE_URL,
  DEFAULT_TEXT_MODEL,
  DEFAULT_TTS_MODEL,
  DEFAULT_IMAGE_MODEL,
  DEFAULT_ASR_MODEL,
  VOICE_PRESETS,
  stripThinking,
  extractJson,
  buildMultipartForm,
  preconnect,
  callText,
  callSpeech,
  callImage,
  callAsr
}
