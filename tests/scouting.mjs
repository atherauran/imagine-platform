import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { fresh } from '../src/model.ts'

// Run against a VITE_WORKSPACE=1 production preview on port 4173.
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--disable-gpu'] })
try {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 860 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const id = crypto.randomUUID(),
    code = 'TEST'
  const entry = (kind, data, created) => ({
    id: crypto.randomUUID(),
    kind,
    data: { ...fresh(kind), ...data },
    created,
    updated: created,
    version: 1,
    author: id,
    editor: id,
  })
  const records = [
    entry('event', { code, title: 'Test qualifier' }, '2026-12-01'),
    ...Array.from({ length: 8 }, (_, i) =>
      entry(
        'scout',
        { event: code, team: '19682', match: 'Q' + (i + 1), pollen: i, tips: 100 },
        '2026-12-' + (10 + i),
      ),
    ),
    entry('scout', { event: code, team: '12345', match: 'Q8', pollen: 12, tips: 0 }, '2026-12-18'),
  ]
  await page.route('**/api/workspace/**', (route) => {
    const path = new URL(route.request().url()).pathname.split('/').at(-1)
    if (path === 'session') return route.fulfill({ json: { id } })
    if (path === 'sync')
      return route.fulfill({
        json: {
          members: [{ id, name: 'Alex', status: 'active', role: 'admin' }],
          rows: records,
          cursor: '1',
          more: false,
        },
      })
    if (path === 'events') return route.fulfill({ contentType: 'text/event-stream', body: ': connected\n\n' })
    return route.fulfill({ status: 404 })
  })
  await page.route('**/api/ftc?**', (route) =>
    route.fulfill({
      json: { data: { code, name: 'Test qualifier', teams: [], matches: [] }, at: Date.now() },
    }),
  )
  await page.goto('http://127.0.0.1:4173/scouting')
  const rows = page.locator('.observations tbody tr')
  await rows.first().waitFor()
  assert.deepEqual(await rows.locator('td:first-child').allTextContents(), [
    'Q8',
    'Q8',
    'Q7',
    'Q6',
    'Q5',
    'Q4',
    'Q3',
  ])
  assert.equal(await page.locator('.observations').evaluate((el) => getComputedStyle(el).maxHeight), 'none')
  await page.getByPlaceholder('Search team or match…').fill('Q1')
  assert.deepEqual(await rows.locator('td:first-child').allTextContents(), ['Q1'])
  await page.getByPlaceholder('Search team or match…').fill('')
  assert.equal(await rows.count(), 7)
  await page.getByRole('button', { name: 'Partner selection', exact: true }).click()
  await page.getByText('Scouting rankings', { exact: true }).waitFor()
  await page.getByText('Ranking weights', { exact: true }).click()
  assert.equal(await page.getByText('Alliance tips', { exact: true }).count(), 0)
  const rankings = page.locator('table').first()
  assert.equal(await rankings.locator('thead th').count(), 10)
  await page.getByRole('button', { name: 'Compare with…', exact: true }).click()
  await page.getByRole('option', { name: '12345', exact: true }).click()
  assert.equal(await page.locator('table').last().locator('tbody tr').count(), 6)
  assert.deepEqual(errors, [])
  console.log('Recent matches, older search, rankings, weights and partner comparison passed.')
} finally {
  await browser.close()
}
