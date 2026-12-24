import { chromium } from 'playwright'
import assert from 'node:assert/strict'
// Run against a production preview compiled with https://mock.supabase.co.
// All auth and database requests are fulfilled in this isolated browser context.
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--disable-gpu'] })
try {
  const page = await browser.newPage({ locale: 'en-US' })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const id = crypto.randomUUID()
  let status = 'pending',
    name = '',
    requestCount = 0
  const queries = []
  const changed = '2026-12-01T10:00:00.000Z'
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': '*',
  }
  await page.routeWebSocket('wss://mock.supabase.co/**', () => {})
  await page.route('https://mock.supabase.co/**', async (route) => {
    const req = route.request(),
      url = new URL(req.url())
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
    const data = (val) => route.fulfill({ json: val, headers })
    if (url.pathname === '/auth/v1/signup') {
      const body = req.postDataJSON()
      name = body.data.name
      requestCount++
      assert.equal(name, 'Alex')
      assert.match(body.email, /^[a-f0-9]{48}@members.imagine.invalid$/)
      return data({
        access_token: 'mock_token',
        refresh_token: 'mock_refresh',
        expires_in: 3600,
        token_type: 'bearer',
        user: { id, user_metadata: { name } },
      })
    }
    if (url.pathname.endsWith('/members')) return data([{ id, name, status, role: 'admin' }])
    if (url.pathname.endsWith('/records')) {
      queries.push(url.searchParams.get('changed_at'))
      return data(
        queries.length > 1
          ? []
          : [
              {
                id: crypto.randomUUID(),
                kind: 'task',
                version: 1,
                author: id,
                editor: id,
                created: changed,
                updated: changed,
                changed_at: changed,
                data: { title: 'Cached task', status: 'todo', due: '', people: [id] },
              },
            ],
      )
    }
    return data({})
  })
  await page.goto('http://127.0.0.1:4173')
  const button = (name) => page.getByRole('button', { name, exact: true }).first().click()
  await button('Create account')
  await page.getByLabel('Name').fill('Alex')
  await page.getByLabel('Password').fill('sample-passphrase')
  await button('Request access')
  await page.getByText('Awaiting approval').waitFor()
  assert.equal(requestCount, 1)
  assert.equal(queries.length, 0)
  status = 'active'
  await button('Check status')
  await page.getByText('Cached task').first().waitFor()
  await page.reload()
  await page.getByText('Cached task').first().waitFor()
  await page.waitForResponse((r) => r.url().includes('/records?'), { timeout: 1000 }).catch(() => {})
  assert.deepEqual(queries, [null, 'gt.' + changed])
  await page.getByTitle('Settings').click()
  await button('Sign out')
  await page.getByText('Create account').waitFor()
  assert.deepEqual(errors, [])
  console.log('Mock production signup, pending isolation, approval, incremental reads, sign-out OK')
} finally {
  await browser.close()
}
