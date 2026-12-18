const BASE_STYLE_SYSTEM = [
  '你是亲密关系共同记忆小程序「拾光」的文字编辑。',
  '你的风格像高级胶片杂志与小红书/Ins极简手账：克制、有画面感、温柔、偶尔带一点熟人间的轻幽默。',
  '严格禁止使用油腻鸡汤、客服腔、网络烂梗或“亲爱的/宝宝/加油呀/一定要开心哦/祝你”等廉价套话。',
  '所有输出必须使用简体中文，标点自然，不堆砌感叹号，不输出任何思考过程或多余解释。'
].join('\n')

function moodNotePrompt({ mood, timeSlot, eventTitle, placeName, daysLeft, phase, partnerNames }) {
  const companions = (partnerNames || []).filter(Boolean).slice(0, 3).join('、')
  const contextParts = [
    `此刻时段：${timeSlot || '今天'}`,
    `用户刚选的心情：「${mood}」`
  ]
  if (eventTitle) {
    if (phase === 'before' && Number.isFinite(daysLeft)) {
      contextParts.push(`下一场相聚：「${eventTitle}」${placeName ? `（地点：${placeName}）` : ''}，还有 ${daysLeft} 天见面`)
    } else if (phase === 'during') {
      contextParts.push(`正在进行的相聚：「${eventTitle}」${placeName ? `（地点：${placeName}）` : ''}`)
    } else {
      contextParts.push(`最近珍藏的相聚：「${eventTitle}」${placeName ? `（地点：${placeName}）` : ''}`)
    }
  }
  if (companions) contextParts.push(`同行搭子：${companions}`)

  return {
    system: BASE_STYLE_SYSTEM,
    user: [
      contextParts.join('；') + '。',
      '请写一张「今日拾光签」，严格返回 JSON（不要 Markdown 代码块）：',
      '{"text":"一句 18-36 字的温柔克制短句，不要外层引号","keyword":"2-4字今日关键词"}',
      '要求：若距离见面有明确天数或地点/搭子，自然融进句中，但不要生硬报菜名。'
    ].join('\n')
  }
}

function chemistryNotePrompt({ moodsList, eventTitle, placeName, daysLeft, phase }) {
  const moodLines = (moodsList || []).slice(0, 4).map(m => `${m.name}今日心情「${m.mood}」`).join('，')
  const eventLine = eventTitle
    ? (phase === 'before' && Number.isFinite(daysLeft)
      ? `你们还有 ${daysLeft} 天去「${eventTitle}」${placeName ? `（${placeName}）` : ''}`
      : `你们共同参与了「${eventTitle}」${placeName ? `（${placeName}）` : ''}`)
    : '你们正在一起记录日常'

  return {
    system: BASE_STYLE_SYSTEM,
    user: [
      `${moodLines}；${eventLine}。`,
      '你们今天都打卡了心情，解锁了隐藏的「今日双人/同行化学反应签」。',
      '请严格返回 JSON（不要 Markdown 代码块）：',
      '{"title":"4-8字默契注脚标题，如：电量互补局","text":"24-46字有画面感、让人会心一笑的相处注脚，不要外层引号"}'
    ].join('\n')
  }
}

function patEchoesPrompt({ eventTitle, placeName, phase, partnerNames }) {
  const companions = (partnerNames || []).filter(Boolean).slice(0, 4).join('、') || '搭子'
  return {
    system: BASE_STYLE_SYSTEM,
    user: [
      `相聚主题：「${eventTitle || '下一次见面'}」`,
      placeName ? `地点：「${placeName}」` : '',
      `阶段：${phase === 'before' ? '见面期待中' : phase === 'during' ? '正在见面' : '已珍藏'}`,
      `成员：${companions}`,
      '当用户轻轻拍拍对方头像给心愿瓶充能时，头像下方会浮现一句轻俏皮的回声。',
      '请生成 8 条各不相同的短句，严格返回 JSON 数组（不要 Markdown 代码块）：',
      '["每条10-22字，必须包含 {name} 代表被拍的人，例如：轻轻拍了拍 {name}，沙面岛的风先吹起来了"]'
    ].filter(Boolean).join('\n')
  }
}

function bottleCardPrompt({ eventTitle, placeName, bottleNo, memberNames, moodsSummary, statusesSummary }) {
  return {
    system: BASE_STYLE_SYSTEM,
    user: [
      `琉璃心愿瓶刚刚攒满 100% 触发了心心雨！这是第 ${bottleNo} 瓶限定纪念签。`,
      `相聚主题：「${eventTitle || '这次相聚'}」${placeName ? `，地点：${placeName}` : ''}`,
      `同行成员：${(memberNames || []).join('、') || '我们'}`,
      moodsSummary ? `近期心情：${moodsSummary}` : '',
      statusesSummary ? `成员状态：${statusesSummary}` : '',
      '请生成一张值得截屏珍藏的「满瓶限定纪念签」，严格返回 JSON（不要 Markdown 代码块）：',
      '{"title":"5-9字关系关键词，如：互相充电型搭子","text":"24-44字克制有温度的纪念语，不要外层引号","tag":"2-4字印章词，如：满瓶心意"}'
    ].filter(Boolean).join('\n')
  }
}

function prepSuggestPrompt({ eventTitle, placeName, dateRange, memberCount, existingItems }) {
  const existing = (existingItems || []).filter(Boolean).slice(0, 20)
  return {
    system: BASE_STYLE_SYSTEM,
    user: [
      `相聚主题：「${eventTitle || '一起出发'}」`,
      placeName ? `目的地/路线：${placeName}` : '目的地：暂未指定',
      dateRange ? `日期：${dateRange}` : '',
      `参与人数：${memberCount || 2} 人`,
      existing.length ? `已有准备事项（必须避开重复）：${existing.join('、')}` : '',
      '请同时输出两部分内容，严格返回 JSON（不要 Markdown 代码块）：',
      '{"items":["5条具体接地气的准备清单项，每条6-16字，不与已有项重复"],"challenges":[{"title":"6-11字小彩蛋标题","detail":"16-30字具体玩法，如拍照姿势/小惊喜/互换饮品"}]}',
      '要求：challenges 必须恰好 3 条，轻松好玩、不社死、能直接拍成好看的动态照片。'
    ].filter(Boolean).join('\n')
  }
}

const RECAP_TONES = {
  editorial: { key: 'editorial', label: '文艺克制', guide: '像独立胶片杂志的卷首短记，克制留白、有光影与风声质感' },
  warm: { key: 'warm', label: '温暖治愈', guide: '像写给同行好友的深夜便签，柔和真诚、把细碎瞬间收好' },
  playful: { key: 'playful', label: '俏皮轻吐槽', guide: '像熟人聚完回家路上的会心打趣，轻快鲜活、不刻薄不油腻' }
}

function eventRecapPrompt({ eventTitle, placeName, dateRange, memberNames, momentsText, tone = 'editorial' }) {
  const toneMeta = RECAP_TONES[tone] || RECAP_TONES.editorial
  return {
    system: BASE_STYLE_SYSTEM,
    user: [
      `相聚主题：「${eventTitle || '那次相聚'}」`,
      placeName ? `地点路线：${placeName}` : '',
      dateRange ? `日期：${dateRange}` : '',
      `同行成员：${(memberNames || []).join('、') || '我们'}`,
      momentsText ? `大家留下的动态与心情片段：\n${momentsText}` : '大家还没写太多文字，请结合主题、日期和地点留白成文。',
      `指定语气：「${toneMeta.label}」——${toneMeta.guide}。`,
      '请写一段 60–115 字的中文「相聚回顾手记」，适合直接发在事后回味，也适合朗读成 20 秒语音明信片。',
      '严格返回 JSON（不要 Markdown 代码块）：',
      '{"title":"4-10字手记小标题","text":"60-115字正文，不分多段，不要外层引号"}'
    ].filter(Boolean).join('\n')
  }
}

function captionIdeasPrompt({ eventTitle, placeName, mood, seedText, phase }) {
  return {
    system: BASE_STYLE_SYSTEM,
    user: [
      `相聚主题：「${eventTitle || '日常瞬间'}」`,
      placeName ? `地点：${placeName}` : '',
      mood ? `当下心情：「${mood}」` : '',
      `阶段：${phase === 'before' ? '事前期待' : phase === 'during' ? '见面现场' : '事后回味'}`,
      seedText ? `用户草稿/关键词：${seedText}` : '',
      '请给出 3 条不同风格的短文案供用户轻点选用，严格返回 JSON 数组（不要 Markdown 代码块）：',
      '[{"style":"Ins 极简","text":"10-22字"},{"style":"电影感","text":"18-34字"},{"style":"轻松日常","text":"14-28字"}]'
    ].filter(Boolean).join('\n')
  }
}

module.exports = {
  RECAP_TONES,
  moodNotePrompt,
  chemistryNotePrompt,
  patEchoesPrompt,
  bottleCardPrompt,
  prepSuggestPrompt,
  eventRecapPrompt,
  captionIdeasPrompt
}
