import { chromium } from 'playwright'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
  args: ['--disable-gpu', '--disable-dev-shm-usage'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } })
  page.on('pageerror', console.error)
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text())
  })
  await page.goto('http://127.0.0.1:5173/')
  await page.locator('h1').waitFor()
  await page.evaluate(() => document.fonts.ready)
  const readSizes = () =>
    page.evaluate(() =>
      [
        '.team',
        '.welcome h1',
        '.quick button',
        '.eventcopy h2',
        '.countdown strong',
        '.taskline .hit',
        '.chart small',
      ].map((selector) => {
        const el = document.querySelector(selector)
        return el && getComputedStyle(el).fontSize
      }),
    )
  await page.setViewportSize({ width: 390, height: 900 })
  const phoneSizes = await readSizes()
  for (const width of [320, 363, 371, 381, 390, 768, 1019, 1020, 1080, 1200, 1201, 1361, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    if ((await page.locator('.top').boundingBox()).height !== 54)
      throw Error('Header height changed at ' + width)
    const content = await page.locator('.content').boundingBox()
    if (
      content.x !== 0 ||
      content.width !== width ||
      (await page.locator('.content').evaluate((el) => getComputedStyle(el).paddingLeft)) !== '13px'
    )
      throw Error('Page margins changed at ' + width)
    const top = page.locator('.topInner')
    const name = top.locator('.team:visible,.mobileBrand:visible')
    if ((await name.innerText()).trim() !== 'Imagine Platform') throw Error('Missing platform title')
    const sizes = await readSizes()
    if (
      sizes.some((size, i) => size !== phoneSizes[i]) ||
      (await name.evaluate((el) => getComputedStyle(el).fontSize)) !== '16px'
    )
      throw Error('Font sizes changed at ' + width + ': ' + sizes)
    const over = await top.evaluate((el) => el.scrollWidth - el.clientWidth)
    if (over > 0) throw Error('Header overflows at ' + width + ' by ' + over)
  }
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width === 390 ? 900 : 1050 })
    for (const path of ['', 'engineering', 'tasks', 'practice', 'scouting', 'competitions']) {
      await page.goto('http://127.0.0.1:5173/' + path)
      await page.locator('h1').first().waitFor({ timeout: 7000 })
      await page.evaluate(() => document.fonts.ready)
      const actual = await page.evaluate(() => document.body.scrollWidth)
      if (actual > width) throw Error(path + ' overflows at ' + width + 'px by ' + (actual - width) + 'px')
      console.log(width, path)
      if (path === '' && [390, 1440].includes(width))
        await page.screenshot({
          timeout: 5000,
          path: (process.env.TMPDIR || '/tmp') + '/imag' + path + width + '.png',
        })
    }
  }
} finally {
  await browser.close()
}
