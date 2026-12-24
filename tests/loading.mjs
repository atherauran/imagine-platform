import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--disable-gpu'] })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } })
  const requests = []
  page.on('request', (r) => {
    if (r.url().includes('/api/ftc?')) requests.push(r.url())
  })
  const base = 'http://127.0.0.1:5173'
  const go = page.goto(base + '/competitions?event=CNSHQ4&filter=19682')
  await go
  const icon = await page.evaluate(async () => {
    const img = new Image()
    img.src = document.querySelector('link[rel=icon]').href
    await img.decode()
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, 64, 64)
    return [0, 32, 63].map((x) => ctx.getImageData(x, x, 1, 1).data[3])
  })
  assert.deepEqual(icon, [0, 255, 0])
  const bar = page.locator('.top')
  assert.equal((await bar.boundingBox()).height, 54)
  await page.getByText('China Shanghai #4 Qualifier').waitFor({ timeout: 14000 })
  const matches = await page.locator('tbody tr').count()
  assert.ok(matches > 0)
  assert.equal(await page.locator('.tools select').inputValue(), '')
  assert.equal(requests.length, 1)
  await page.getByText('Rankings', { exact: true }).click()
  const teams = await page.locator('tbody tr').count()
  assert.ok(teams > 0)
  assert.equal(requests.length, 1)
  await page.getByText('Open scouting', { exact: true }).click()
  await page.locator('.coverage').first().waitFor()
  assert.equal(requests.length, 1)
  await page.reload()
  await page.locator('.coverage').first().waitFor()
  assert.equal(requests.length, 1)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal((await bar.boundingBox()).height, 54)
  const b = page.locator('button.primary').last()
  assert.equal(await b.evaluate((el) => getComputedStyle(el).transitionDuration.split(',')[0]), '0.14s')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await b.evaluate((el) => getComputedStyle(el).transitionDuration), '0s')
  console.log('Favicon alpha, header sizes, transitions, Shanghai event fallback, single shared request OK', {
    teams,
    matches,
  })
} finally {
  await browser.close()
}
