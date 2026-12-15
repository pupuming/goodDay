const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { chromium } = require('playwright-core')

const url = pathToFileURL(path.resolve(__dirname, '../../anticipation-jar-3d.html')).href
const out = process.env.JAR_QA_OUTPUT
const executablePath = process.env.JAR_QA_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
let browser
let failed = 0
let passed = 0

async function run(id, description, fn) {
  try { await fn(); passed++; console.log('PASS', id, description) }
  catch (error) { failed++; console.log('FAIL', id, description, '\n ', error.message) }
}

async function setup({mode = 'normal', context = {}, progress = 100} = {}, fn) {
  const ctx = await browser.newContext({viewport: {width: 1280, height: 900}, ...context})
  try {
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(mode => {
      const nativeAdd = window.addEventListener.bind(window)
      window.qa = {requests: 0, listeners: 0, angle: 0}
      Object.defineProperty(screen.orientation, 'angle', {get: () => qa.angle})
      window.addEventListener = (name, ...args) => {
        if (name === 'deviceorientation') qa.listeners++
        return nativeAdd(name, ...args)
      }
      if (mode === 'insecure') Object.defineProperty(window, 'isSecureContext', {value: false})
      if (mode === 'unsupported') window.DeviceOrientationEvent = undefined
      else {
        window.DeviceOrientationEvent = class extends Event {}
        if (mode !== 'normal') window.DeviceOrientationEvent.requestPermission = async () => {
          qa.requests++
          if ((mode === 'denied' || mode === 'throws') && qa.requests === 1) {
            if (mode === 'throws') throw new Error('test permission rejection')
            return 'denied'
          }
          return 'granted'
        }
      }
    }, mode)
    await page.goto(url)
    await page.locator('[data-p="' + progress + '"]').click()
    await fn(page)
    assert.deepEqual(errors, [])
  } finally { await ctx.close() }
}

const sensor = page => page.locator('#sensor').click()
const setAngle = (page, beta, gamma, angle = 0) => page.evaluate(([beta, gamma, angle]) => {
  qa.angle = angle
  const event = new Event('deviceorientation')
  Object.assign(event, {beta, gamma})
  dispatchEvent(event)
}, [beta, gamma, angle])

const caption = page => page.locator('#label').innerText()
const count = page => page.locator('.heart-piece').count()
const center = page => page.locator('.heart-piece').nth(7).evaluate(el => el.transform.baseVal.getItem(0).matrix.e)
const fixed = page => page.locator('.jar-art, #label').evaluateAll(els => els.map(el => {
  const {x, y, width, height} = el.getBoundingClientRect()
  return {x,y,width,height}
}))
const locate = async (page, test) => {
  const stop = Date.now() + 900
  for (;;) {
    const value = await center(page)
    if (test(value)) return
    if (Date.now() > stop) throw new Error('Unexpected heart position: ' + value)
    await page.waitForTimeout(32)
  }
}
async function startDrag(page) {
  const {x,y,width,height} = await page.locator('#jar').boundingBox()
  await page.mouse.move(x + width / 2, y + height * .6)
  await page.mouse.down()
  return [x + width / 2, y + height * .6]
}

;(async () => {
  browser = await chromium.launch({executablePath, headless: true})
  try {
    for (const [i, n] of [2,3].entries()) for (const [j,p] of [0,50,100].entries()) {
      await run('UI-0' + (i * 3 + j + 1), n + ' members / ' + p + '%', () => setup({progress:p}, async page => {
        await page.locator('[data-n="' + n + '"]').click()
        assert.equal(await count(page), [0,9,17][j])
        assert.equal(await caption(page), '期待值 ' + p + '%')
        assert.equal(await page.locator('.person').count(), n)
        assert.equal(await page.locator('.legend-item').count(), n)
        assert.equal(await page.locator('[data-n="' + n + '"]').getAttribute('aria-pressed'), 'true')
        assert.equal(await page.locator('[data-p="' + p + '"]').getAttribute('aria-pressed'), 'true')
        const colors = await page.locator('.legend .dot').evaluateAll(els => els.map(el => el.style.backgroundColor))
        assert.equal(new Set(colors).size,n)
        if (p) {
          const hearts = await page.locator('.heart-piece use:nth-child(2)').evaluateAll(els => els.map(el => getComputedStyle(el).fill))
          assert.deepEqual(new Set(hearts), new Set(colors))
        }
      }))
    }
    await run('UI-07','keyboard selection', () => setup({}, async page => {
      await page.locator('[data-n="2"]').focus()
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      assert.equal(await page.locator('.person').count(),3)
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      assert.equal(await caption(page),'期待值 50%')
    }))
    await run('UI-08','responsive bottle and caption', () => setup({}, async page => {
      for (const [width,height] of [[1280,900],[320,640],[390,844],[844,390]]) {
        await page.setViewportSize({width,height})
        const geom = await page.evaluate(() => {
          const r = s => document.querySelector(s).getBoundingClientRect().toJSON()
          return {art:r('.jar-art'), label:r('#label'), count:r('.count'), page:document.documentElement.scrollWidth, viewport:innerWidth}
        })
        assert.ok(geom.page <= geom.viewport, 'overflow at ' + width)
        assert.ok(geom.art.height > geom.art.width)
        assert.ok(geom.label.top >= geom.art.bottom)
        assert.ok(Math.abs(geom.label.x + geom.label.width / 2 - geom.art.x - geom.art.width / 2) < 1)
        assert.ok(geom.count.right <= geom.art.left)
      }
    }))
    await run('UI-09','neutral body and reference silhouette', () => setup({progress:50}, async page => {
      const wall = page.locator('#jarWall')
      assert.equal(await wall.getAttribute('stroke'), '#a0a0a0')
      assert.equal(await page.locator('#jarLip').count(), 1)
      assert.ok((await wall.boundingBox()).height > (await wall.boundingBox()).width)
      assert.deepEqual(await page.locator('#glass stop').evaluateAll(els => els.map(el => el.getAttribute('stop-color'))), ['#f5f5f5','#fff','#e8e8e8'])
      if (out) await page.locator('.jar-figure').screenshot({path:path.join(out,'50-percent.png'), scale:'css'})
    }))
    await run('UI-10','progress bar reflects 0, 50 and 100', () => setup({}, async page => {
      for (const p of [0,50,100]) {
        await page.locator('[data-p="' + p + '"]').click()
        assert.equal(await page.locator('#sensorBar').evaluate(el=>el.style.width),p + '%')
      }
    }))
    await run('MOT-01','mouse drag, stable frame, release', () => setup({}, async page => {
      const origin = await center(page), scene = await fixed(page)
      const [x,y] = await startDrag(page)
      await page.mouse.move(x-52,y)
      await locate(page,v=>v<origin-12)
      await page.mouse.move(x+52,y)
      await locate(page,v=>v>origin+12)
      await page.mouse.up()
      await locate(page,v=>Math.abs(v-origin)<.3)
      assert.deepEqual(await fixed(page),scene)
    }))
    await run('MOT-02','portrait sensor both ways then level', () => setup({mode:'grant'}, async page => {
      const origin = await center(page)
      const scene = await fixed(page)
      await sensor(page)
      await setAngle(page,45,30); await locate(page,v=>v>origin+12)
      await setAngle(page,45,-30); await locate(page,v=>v<origin-12)
      await setAngle(page,45,0); await locate(page,v=>Math.abs(v-origin)<.3)
      assert.deepEqual(await fixed(page),scene)
    }))
    await run('MOT-03','90°, 270°, and 180° sensor mapping', () => setup({}, async page => {
      const origin = await center(page)
      await sensor(page)
      await setAngle(page,35,0,90); await locate(page,v=>v>origin+12)
      await setAngle(page,35,0,270); await locate(page,v=>v<origin-12)
      await setAngle(page,35,-35,180); await locate(page,v=>v>origin+12)
    }))
    await run('MOT-04','rapid reversal renders no colored pixels outside the clip', () => setup({context:{reducedMotion:'reduce'}}, async page => {
      const origin = await center(page)
      await sensor(page)
      for (const gamma of [-60,60,-60,60]) {
        await setAngle(page,45,gamma)
        assert.ok((await center(page) - origin) * Math.sign(gamma) > 12)
        const actual = await page.evaluate(async () => {
          const svg = document.querySelector('.jar-art').cloneNode(true)
          const clip = new Path2D(svg.querySelector('#jarInterior path').getAttribute('d'))
          const image = new Image()
          image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg))
          await image.decode()
          const canvas = Object.assign(document.createElement('canvas'),{width:288,height:368})
          const ctx = canvas.getContext('2d')
          ctx.drawImage(image,0,0,288,368)
          const {data} = ctx.getImageData(0,0,288,296)
          let inside = 0, outside = 0
          for (let i=0;i<data.length;i+=4) {
            const [r,g,b] = data.slice(i,i+3)
            if (data[i+3]<200 || Math.max(r,g,b)-Math.min(r,g,b)<55) continue
            const px = (i/4%288+.5)/2, py = (Math.floor(i/4/288)+.5)/2
            if (ctx.isPointInPath(clip,px,py)) inside++
            else if (![-1,1].some(dx=>[-1,1].some(dy=>ctx.isPointInPath(clip,px+dx,py+dy)))) outside++
          }
          return {inside,outside}
        })
        assert.ok(actual.inside>100, 'no visible colored pixels')
        assert.equal(actual.outside,0)
      }
      if (out) await page.locator('.jar-figure').screenshot({path:path.join(out,'100-percent-tilted.png')})
    }))
    await run('MOT-05','touch cancel and second gesture', () => setup({context:{hasTouch:true,viewport:{width:390,height:844}}}, async page => {
      const origin = await center(page), cdp = await page.context().newCDPSession(page)
      const {x,y,width} = await page.locator('#jar').boundingBox()
      const touch = (type, shift) => cdp.send('Input.dispatchTouchEvent', {
        type, touchPoints: shift === null ? [] : [{x:x+width/2+shift,y:y+35,id:1}]
      })
      await touch('touchStart',0); await touch('touchMove',42); await locate(page,v=>v>origin+10)
      await touch('touchCancel',null); await locate(page,v=>Math.abs(v-origin)<.3)
      await touch('touchStart',0); await touch('touchMove',-42); await locate(page,v=>v<origin-10)
      await touch('touchEnd',null)
    }))
    await run('MOT-06','sensor resumes latest target after drag', () => setup({}, async page => {
      const origin = await center(page)
      await sensor(page)
      const [x,y] = await startDrag(page)
      await page.mouse.move(x+55,y)
      await locate(page,v=>v>origin+12)
      await setAngle(page,36,-38)
      assert.ok(await center(page)>origin+12)
      await page.mouse.up()
      await locate(page,v=>v<origin-12)
    }))
    await run('MOT-07','state switches under active tilt', () => setup({}, async page => {
      const origin = await center(page)
      await sensor(page); await setAngle(page,45,40)
      await page.locator('[data-p="0"]').click()
      assert.equal(await count(page),0)
      await page.locator('[data-n="3"]').click()
      await page.locator('[data-p="50"]').click()
      await locate(page,v=>v>origin+12)
      assert.equal(await count(page),9)
      await page.locator('[data-p="100"]').click()
      assert.equal(await count(page),17)
    }))
    await run('MOT-08','reduced motion updates directly', () => setup({context:{reducedMotion:'reduce'}}, async page => {
      const origin = await center(page), scene = await fixed(page)
      await sensor(page); await setAngle(page,40,36)
      assert.ok(await center(page)>origin+12)
      assert.deepEqual(await fixed(page),scene)
    }))
    await run('MOT-09','empty readings and almost upright grip', () => setup({}, async page => {
      const origin = await center(page)
      await sensor(page)
      await setAngle(page,null,null)
      assert.match(await page.locator('#status').innerText(),/等待/)
      await setAngle(page,89,0)
      assert.match(await page.locator('#status').innerText(),/已接收/)
      await setAngle(page,89,32)
      await locate(page,v=>v>origin+12)
    }))
    await run('PER-01','browser without permission prompt', () => setup({}, async page => {
      await sensor(page); await setAngle(page,30,20)
      assert.match(await page.locator('#status').innerText(),/已接收/)
    }))
    await run('PER-02','permission refused or throws, then retry', async () => {
      for (const mode of ['denied','throws']) await setup({mode}, async page => {
        const origin = await center(page)
        await sensor(page)
        assert.match(await page.locator('#status').innerText(), mode==='denied'?/未获得/:/无法/)
        const [x,y] = await startDrag(page)
        await page.mouse.move(x+52,y)
        await locate(page,v=>v>origin+12); await page.mouse.up()
        await sensor(page); await setAngle(page,45,30)
        assert.match(await page.locator('#status').innerText(),/已接收/)
      })
    })
    await run('PER-03','no API or nonsecure context still allows drag', async () => {
      for (const mode of ['unsupported','insecure']) await setup({mode}, async page => {
        const origin = await center(page)
        await sensor(page)
        assert.match(await page.locator('#status').innerText(),/无法读取/)
        const [x,y] = await startDrag(page)
        await page.mouse.move(x+52,y)
        await locate(page,v=>v>origin+12); await page.mouse.up()
      })
    })
    await run('PER-04','fast reentry does not register twice', () => setup({mode:'grant'}, async page => {
      await page.locator('#sensor').evaluate(button=>{button.click(); button.click()})
      assert.deepEqual(await page.evaluate(()=>[qa.requests,qa.listeners]),[1,1])
    }))
    await run('PER-05','no-data timeout and late recovery', () => setup({}, async page => {
      await sensor(page)
      await page.waitForFunction(() => /尚未收到/.test(document.querySelector('#status').textContent),null,{timeout:3700})
      await setAngle(page,35,20)
      assert.match(await page.locator('#status').innerText(),/已接收/)
    }))
    await run('RUN-01','local HTML opens with all external web requests blocked', () => setup({}, async page => {
      let external = 0
      await page.route(/^https?:/, route=>{external++; return route.abort()})
      await page.reload()
      assert.equal(await caption(page),'期待值 0%')
      assert.equal(external,0)
      assert.equal(await page.evaluate(async () => {
        const image = new Image()
        image.src = new URL('../assets/destinations/disney-castle.jpg', location.href)
        await image.decode()
        return image.naturalWidth>0
      }),true)
    }))
  } finally { await browser.close() }
  console.log('RESULT', passed, 'passed;', failed, 'failed')
  process.exitCode = failed ? 1 : 0
})().catch(error => {console.error(error);process.exitCode=1})
