const BASE_STYLE_SYSTEM = [
  '你是「gooddays」的文案主编，风格类似星巴克手冲明信片、Aesop 与东京美术馆藏书票。',
  '只写极简、克制、有画面与留白的一句文艺短句，像印在纸卡正面的一行诗。',
  '严格禁止鸡汤、说教、客服腔、网络热梗、感叹号堆砌或“亲爱的/宝宝/加油呀/祝你”等廉价套话。',
  '简体中文，标点克制，不输出思考过程或多余解释。'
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
      '请写一张像星巴克杯套/明信片那样极简文艺的「今日 gooddays 签」，严格返回 JSON（不要 Markdown 代码块）：',
      '{"text":"仅一句 14-28 字的文艺短句，克制有画面感，不要外层引号","keyword":"2-4字今日关键词"}',
      '要求：若距离见面有明确天数或地点/搭子，轻描淡写融进句中，绝不生硬罗列。'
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
      '请写一句像手写明信片落款那样耐人寻味的「今日默契签」，严格返回 JSON（不要 Markdown 代码块）：',
      '{"title":"3-6字克制短签，如：同频时刻","text":"仅一句 16-30 字的文艺短句，留白感强，不要外层引号"}'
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
      '当用户轻轻拍拍对方头像时，对方头顶会弹出一个迷你漫画气泡，像是对方刚被拍到后顺口接的一句俏皮第一人称回应。',
      '请生成 8 条各不相同的短句，严格返回 JSON 数组（不要 Markdown 代码块）：',
      '["每条6-14字，第一人称口吻，自然俏皮有画面感，不带引号，例如：别拍啦，发型要乱啦 / 收到！沙面岛的风先吹起来了 / 再拍一下就满瓶咯"]'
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
      '请写一句像星巴克典藏明信片那样值得珍藏的「满瓶短句」，严格返回 JSON（不要 Markdown 代码块）：',
      '{"title":"3-6字极简落款，如：满瓶风月","text":"仅一句 16-30 字的克制文艺短句，有光影或风物画面，不要外层引号","tag":"2-4字印章词"}'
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
      '请写一句 20-40 字的星巴克明信片风格「文艺短句」，像印在美术馆明信片正面的一句话，也适合 8 秒轻声朗读。',
      '严格返回 JSON（不要 Markdown 代码块）：',
      '{"title":"3-6字极简落款，如：晚风手记","text":"仅一句 20-40 字的文艺短句，不写长段落，不要外层引号"}'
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

function bottleArtPrompt({ eventTitle, placeName, text, title, day, bottleNo }) {
  const sceneBits = [
    placeName ? `inspired by ${placeName}` : 'inspired by a quiet twilight balcony overlooking a warm city',
    eventTitle ? `theme of "${eventTitle}"` : '',
    text ? `poetic mood: "${text}"` : ''
  ].filter(Boolean).join(', ')
  return [
    'Minimalist luxury gallery postcard illustration in delicate French watercolor and soft gouache on warm ivory cotton paper,',
    `${sceneBits},`,
    'a sculpted translucent crystal perfume flacon catching soft golden-hour sunlight with tiny floating rose-quartz light petals,',
    'refined editorial Kinfolk and Makoto Shinkai atmosphere, soft blush pink, warm champagne cream, misty twilight periwinkle palette, generous airy negative space,',
    'no text, no letters, no watermark, no frame border, no cluttered objects, fine art print quality.'
  ].join(' ')
}

function assistantTurnPrompt({
  userText,
  selfName,
  members = [],
  eventTitle = '',
  placeName = '',
  daysLeft = null,
  phase = 'before',
  prepSummary = '',
  recentMoments = '',
  currentSkin = 'default',
  history = []
}) {
  const memberLines = members.map(m => {
    const bits = [m.name + (m.isSelf ? '(我)' : '')]
    if (m.dailyMood && m.dailyMoodShared) bits.push(`今日心情:${m.dailyMood}`)
    if (m.status) bits.push(`状态:${m.status}`)
    return bits.join(' ')
  }).join('；')
  const historyLines = (history || []).slice(-4).map(h => `${h.role === 'user' ? '用户' : '助手'}：${h.text}`).join('\n')

  return {
    system: [
      '你是「gooddays」小程序里的常驻语音 AI 搭子，温柔、机智、有网感又克制有品位，擅长陪伴 1~8 人的好友/情侣相聚。',
      '你可以回答用户的任何问题、根据真实群组数据播报大家的心情/进度/回忆，并识别彩蛋、换肤、画封面、抽今日群任务等指令。',
      '回复简短自然、适合 5~12 秒语音朗读（控制在 25~80 字，不要 Markdown 符号或长列表）。',
      '严格返回 JSON（不要 Markdown 代码块）：',
      '{"reply":"自然口语回复","intent":"chat|egg|setSkin|drawArt|groupQuest","eggType":"fireworks|pupu|meteor|hug|","targetNames":["若用户明确点名某成员则填其名字，未点名留空数组表示发给全员"],"skin":"default|christmas|disney|birthday|","artBrief":"若intent为drawArt，简述画面主题与风格"}'
    ].join('\n'),
    user: [
      `当前用户：${selfName || '朋友'}`,
      eventTitle ? `当前相聚：「${eventTitle}」（${phase === 'before' ? (Number.isFinite(daysLeft) ? `还有${daysLeft}天见面` : '准备中') : phase === 'during' ? '见面进行中' : '已珍藏'}）` : '当前暂无相聚',
      placeName ? `相聚地点：${placeName}` : '',
      memberLines ? `同行成员（共${members.length}人）：${memberLines}` : '',
      prepSummary ? `准备清单进度：${prepSummary}` : '',
      recentMoments ? `最近动态摘要：\n${recentMoments}` : '',
      `当前皮肤：${currentSkin}`,
      historyLines ? `最近对话：\n${historyLines}` : '',
      `用户刚说：「${userText}」`
    ].filter(Boolean).join('\n')
  }
}

function assistantArtPrompt({ userRequest, eventTitle, placeName, memberCount = 2 }) {
  const peopleNote = memberCount > 2 ? `a warm joyful group of ${Math.min(8, memberCount)} close friends` : 'two close companions'
  return [
    'High-taste editorial film-grade watercolor and luminous gouache illustration,',
    `user scene request: "${userRequest}",`,
    eventTitle ? `memory theme "${eventTitle}",` : '',
    placeName ? `setting inspired by ${placeName},` : '',
    `atmosphere evoking ${peopleNote} sharing an unforgettable moment,`,
    'refined Makoto Shinkai and Kinfolk aesthetic, warm champagne cream, rose blush, periwinkle twilight and golden light, NO green neon,',
    'no text, no letters, no watermarks, clean full-bleed artwork.'
  ].filter(Boolean).join(' ')
}

function groupQuestPrompt({ eventTitle, placeName, phase, memberCount = 2, moodsSummary = '' }) {
  return {
    system: BASE_STYLE_SYSTEM,
    user: [
      `相聚：「${eventTitle || '我们的相聚'}」（共 ${memberCount} 人，阶段：${phase === 'before' ? '事前期待' : phase === 'during' ? '见面中' : '事后回味'}）`,
      placeName ? `地点：${placeName}` : '',
      moodsSummary ? `大家今日心情：${moodsSummary}` : '',
      '请为这群朋友生成一个轻松好玩、1分钟就能接力完成的「今日群组盲盒任务」，严格返回 JSON（不要 Markdown 代码块）：',
      '{"title":"6-12字任务标题，如：拍下此刻窗外的天空","detail":"18-38字轻松有趣的接力规则，适合多人一起打卡","rewardText":"一句打卡满员后的可爱庆祝短语，10-18字"}'
    ].filter(Boolean).join('\n')
  }
}

function greetingCardPrompt({ selfName, eventTitle, placeName, skin = 'default', day = '', memberNames = [] }) {
  const skinHint = skin === 'christmas' ? '圣诞夜飘雪与香槟烛光' : skin === 'disney' ? '童话城堡星光与烟花' : skin === 'birthday' ? '生日蜡烛与暖色礼花' : '温柔晴日与微风花影'
  return {
    system: BASE_STYLE_SYSTEM,
    user: [
      `日期：${day || '今天'}；写卡人：${selfName || '朋友'}；相聚：「${eventTitle || '美好日常'}」${placeName ? `（${placeName}）` : ''}；氛围：${skinHint}`,
      memberNames.length ? `同行搭子：${memberNames.slice(0, 5).join('、')}` : '',
      '请创作一张今天可以送给搭子的「gooddays 每日温暖贺卡」，严格返回 JSON（不要 Markdown 代码块）：',
      '{"title":"3-6字极简卡名，如：冬夜来信","text":"一句 16-32 字温柔有画面感的贺卡寄语，不要外层引号","tag":"2-4字印章词，如：今日份温柔","artStyle":"从 twilight|sakura|castle|christmas|birthday|seaside 中选一个最契合的画面风格","artScene":"1句简洁英文水彩画面描述，用于生图，无绿色霓虹、无文字"}'
    ].filter(Boolean).join('\n')
  }
}

function greetingCardArtPrompt({ artScene, eventTitle, placeName, skin = 'default' }) {
  const defaultScene = skin === 'christmas'
    ? 'cozy Studio Ghibli winter hillside town under softly falling snow, warm glowing cottage windows and twilight rose sky'
    : skin === 'disney'
      ? 'dreamy Studio Ghibli cloud castle spires under luminous twilight periwinkle sky with golden shooting stars'
      : skin === 'birthday'
        ? 'warm Studio Ghibli afternoon bakery window with candlelight pastry, rose petals and billowing cream clouds'
        : 'classic Studio Ghibli seaside train gliding across calm mirror twilight ocean under towering rose-gold and periwinkle cumulus clouds'
  return [
    'Authentic Studio Ghibli and Hayao Miyazaki hand-painted gouache and luminous watercolor background art,',
    `${artScene || defaultScene},`,
    eventTitle ? `inspired by "${eventTitle}",` : '',
    placeName ? `atmosphere of ${placeName},` : '',
    'poetic golden-hour sunlight, soft blush rose, warm champagne cream and twilight periwinkle sky, painterly brushwork, avoid harsh green neon, no text, no letters, no watermark.'
  ].filter(Boolean).join(' ')
}

module.exports = {
  RECAP_TONES,
  moodNotePrompt,
  chemistryNotePrompt,
  patEchoesPrompt,
  bottleCardPrompt,
  bottleArtPrompt,
  prepSuggestPrompt,
  eventRecapPrompt,
  captionIdeasPrompt,
  assistantTurnPrompt,
  assistantArtPrompt,
  groupQuestPrompt,
  greetingCardPrompt,
  greetingCardArtPrompt
}
