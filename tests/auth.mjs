import { chromium } from 'playwright'
import assert from 'node:assert/strict'

// Run against a VITE_WORKSPACE=1 production preview on port 4173.
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--disable-gpu'] })
try {
  const page = await browser.newPage({ locale: 'en-US' })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const id = crypto.randomUUID()
  let status = 'pending',
    name = '',
    authenticated = false
  const initialSession = Promise.withResolvers()
  let workspaceCheck
  const cursors = []
  const changed = '2026-12-01T10:00:00.000Z'
  await page.route('**/api/workspace/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const send = (json) => route.fulfill({ json })
    const path = url.pathname.split('/').at(-1)
    if (path === 'session') {
      await initialSession.promise
      return send({ id: authenticated ? id : null })
    }
    if (path === 'signup') {
      const body = req.postDataJSON()
      assert.equal(body.name, 'Alex')
      assert.equal(req.headers()['x-imagine-request'], '1')
      name = body.name
      authenticated = true
      return send({ id })
    }
    if (path === 'logout') {
      authenticated = false
      return route.fulfill({ status: 204 })
    }
    if (path === 'events') return route.fulfill({ contentType: 'text/event-stream', body: ': connected\n\n' })
    if (path === 'sync') {
      const after = url.searchParams.get('after')
      cursors.push(after)
      await workspaceCheck?.promise
      return send({
        members: [{ id, name, status, role: 'admin' }],
        cursor: status === 'pending' ? '0' : '1',
        more: false,
        rows:
          status === 'active' && after === '0'
            ? [
                {
                  id: crypto.randomUUID(),
                  kind: 'task',
                  version: 1,
                  author: id,
                  editor: id,
                  created: changed,
                  updated: changed,
                  data: { title: 'Cached task', status: 'todo', due: '', people: [id] },
                },
              ]
            : [],
      })
    }
    return route.fulfill({ status: 404 })
  })
  await Promise.all([page.waitForRequest('**/api/workspace/session'), page.goto('http://127.0.0.1:4173')])
  assert.equal(await page.locator('#root').innerText(), '')
  initialSession.resolve()
  const button = (name) => page.getByRole('button', { name, exact: true }).first().click()
  await button('Create account')
  await page.getByLabel('Name').fill('Alex')
  await page.getByLabel('Password').fill('sample-passphrase')
  workspaceCheck = Promise.withResolvers()
  await Promise.all([page.waitForRequest('**/api/workspace/sync?**'), button('Request access')])
  await page.getByRole('heading', { name: 'Join the team' }).waitFor()
  workspaceCheck.resolve()
  await page.getByText('Awaiting approval').waitFor()
  assert.deepEqual(cursors, ['0'])
  status = 'active'
  await button('Check status')
  await page.getByText('Cached task').first().waitFor()
  workspaceCheck = Promise.withResolvers()
  await Promise.all([page.waitForRequest('**/api/workspace/sync?**'), page.reload()])
  assert.equal(await page.locator('#root').innerText(), '')
  workspaceCheck.resolve()
  await page.getByText('Cached task').first().waitFor()
  assert.deepEqual(cursors, ['0', '0', '1'])
  await page.getByTitle('Settings').click()
  await button('Sign out')
  await page.getByText('Create account').waitFor()
  assert.deepEqual(errors, [])
  console.log('Browser startup, signup, approval, cached incremental reads and sign-out passed.')
} finally {
  await browser.close()
}
