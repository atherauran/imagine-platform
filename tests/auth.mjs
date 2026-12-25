import { chromium } from 'playwright'
import assert from 'node:assert/strict'

// Run against a VITE_WORKSPACE=1 production preview on port 4173.
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--disable-gpu'] })
try {
  const page = await browser.newPage({ locale: 'en-US', hasTouch: true })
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
  let sessionRequests = 0
  let rejectLogin = true
  const reveals = []
  await page.exposeFunction('recordReveal', () => reveals.push(true))
  await page.addInitScript(() =>
    document.addEventListener('animationstart', (event) => {
      if (event.animationName === 'workspace-reveal') void window.recordReveal()
    }),
  )
  const changed = '2026-12-01T10:00:00.000Z'
  const teammates = ['Mia', 'Eric', 'Leo', 'Cindy'].map((name) => ({
    id: crypto.randomUUID(),
    name,
    status: 'active',
    role: 'member',
  }))
  const pendingMember = { id: crypto.randomUUID(), name: 'Pending member', status: 'pending', role: 'member' }
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const due = tomorrow.toLocaleDateString('en-CA')
  const createdTasks = []
  await page.route('**/api/workspace/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const send = (json) => route.fulfill({ json })
    const path = url.pathname.split('/').at(-1)
    if (path === 'session') {
      sessionRequests++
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
    if (path === 'login') {
      if (rejectLogin) return route.fulfill({ status: 401, json: { message: 'Invalid password' } })
      authenticated = true
      return send({ id })
    }
    if (path === 'logout') {
      authenticated = false
      return route.fulfill({ status: 204 })
    }
    if (path === 'events') return route.fulfill({ contentType: 'text/event-stream', body: ': connected\n\n' })
    if (path === 'records' && req.method() === 'POST') {
      const { kind, data } = req.postDataJSON()
      assert.equal(kind, 'task')
      const item = {
        id: crypto.randomUUID(),
        kind,
        data,
        version: 1,
        author: id,
        editor: id,
        created: changed,
        updated: changed,
      }
      createdTasks.push(item)
      return send(item)
    }
    if (path === 'sync') {
      const after = url.searchParams.get('after')
      cursors.push(after)
      await workspaceCheck?.promise
      return send({
        members: [{ id, name, status, role: 'admin' }, ...teammates, pendingMember],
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
                {
                  id: crypto.randomUUID(),
                  kind: 'task',
                  version: 1,
                  author: id,
                  editor: id,
                  created: changed,
                  updated: changed,
                  data: { title: 'Unassigned task', status: 'todo', due, people: [] },
                },
              ]
            : [],
      })
    }
    return route.fulfill({ status: 404 })
  })
  const loadJS = Promise.withResolvers()
  await page.route('**/assets/*.js', async (route) => {
    await loadJS.promise
    await route.continue()
  })
  const firstVisit = page.goto('http://127.0.0.1:4173')
  await page.waitForRequest('**/api/workspace/session')
  loadJS.resolve()
  await firstVisit
  assert.equal(await page.locator('#root').innerText(), '')
  initialSession.resolve()
  const button = (name) => page.getByRole('button', { name, exact: true }).first().click()
  await button('Create account')
  await page.getByLabel('Name').fill('Alex')
  await page.getByLabel('Password').fill('sample-passphrase')
  workspaceCheck = Promise.withResolvers()
  await Promise.all([page.waitForRequest('**/api/workspace/sync?**'), button('Request access')])
  await page.getByRole('heading', { name: 'Join the team' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Request access' }).isDisabled(), true)
  assert.equal(sessionRequests, 1)
  workspaceCheck.resolve()
  await page.getByText('Awaiting approval').waitFor()
  assert.deepEqual(cursors, ['0'])
  status = 'active'
  await button('Check status')
  await page.getByText('Cached task').first().waitFor()
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('.workspace-reveal')).clipPath === 'none',
  )
  assert.equal(reveals.length, 1)
  workspaceCheck = Promise.withResolvers()
  await Promise.all([page.waitForRequest('**/api/workspace/sync?**'), page.reload()])
  assert.equal(await page.locator('#root').innerText(), '')
  workspaceCheck.resolve()
  await page.getByText('Cached task').first().waitFor()
  assert.deepEqual(cursors, ['0', '0', '1'])
  assert.equal(reveals.length, 1)
  await page.getByTitle('Settings').click()
  await button('Sign out')
  await page.getByText('Create account').waitFor()
  await page.getByLabel('Name').fill('Alex')
  await page.getByLabel('Password').fill('sample-passphrase')
  await button('Sign in')
  await page.getByText('Invalid password').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Sign in' }).isEnabled(), true)
  rejectLogin = false
  await page.setViewportSize({ width: 390, height: 844 })
  workspaceCheck = Promise.withResolvers()
  await Promise.all([page.waitForRequest('**/api/workspace/sync?**'), button('Sign in')])
  assert.equal(await page.getByRole('button', { name: 'Sign in' }).isDisabled(), true)
  assert.equal(sessionRequests, 2)
  workspaceCheck.resolve()
  await page.locator('.top').waitFor()
  assert.equal(
    await page.locator('.workspace-reveal').evaluate((el) => getComputedStyle(el).animationDuration),
    '0.52s',
  )
  assert.equal(
    await page.locator('.workspace-reveal').evaluate((el) => getComputedStyle(el).animationTimingFunction),
    'cubic-bezier(0.55, 0, 0.45, 1)',
  )
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('.workspace-reveal')).clipPath === 'none',
  )
  assert.equal(reveals.length, 2)
  for (const width of [
    1440, 1361, 1360, 1201, 1200, 1120, 1050, 960, 900, 880, 871, 870, 860, 859, 620, 390, 320,
  ]) {
    await page.setViewportSize({ width, height: 844 })
    assert.equal(await page.locator('.top .palette-trigger').isVisible(), true, 'Palette button at ' + width)
    assert.equal(
      await page.locator('.top .palette-trigger kbd').isVisible(),
      width > 870,
      'Shortcut at ' + width,
    )
    assert.equal(
      await page.locator('.topInner').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      true,
      'Header at ' + width,
    )
    const nav = page.locator('.top nav')
    assert.equal(await nav.isVisible(), width > 870, 'Navigation mode at ' + width)
    if (await nav.isVisible()) {
      const right = (await nav.boundingBox()).x + (await nav.boundingBox()).width
      const palette = (await page.locator('.top .palette-trigger').boundingBox()).x
      assert.ok(right <= palette, 'Navigation overlaps actions at ' + width)
    }
  }
  await page.getByRole('button', { name: 'Command palette', exact: true }).click()
  await page.locator('dialog.command-palette[open]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog.command-palette[open]').waitFor({ state: 'detached' })
  // Mobile touch input: reminders stay solid and tapping does not show a focus ring.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark'
  })
  await page.getByRole('button', { name: 'Reminders', exact: true }).tap()
  const reminders = page.locator('dialog[open]')
  await reminders.getByRole('heading', { name: 'Reminders' }).waitFor()
  await page.waitForFunction(() => {
    const el = document.querySelector('dialog[open]')
    return el && getComputedStyle(el).opacity === '1' && getComputedStyle(el).transform === 'none'
  })
  assert.equal(await reminders.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(25, 31, 42)')
  assert.equal(
    await reminders.evaluate((el) => getComputedStyle(el, '::backdrop').backgroundColor),
    'rgba(10, 20, 37, 0.72)',
  )
  const closeReminder = reminders.getByRole('button', { name: 'Close', exact: true })
  assert.equal(await closeReminder.evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(() => document.documentElement.dataset.inputMode), 'keyboard')
  assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'solid')
  await closeReminder.tap()
  await reminders.waitFor({ state: 'detached' })

  // Tapping options within a field must update the value without reopening its list.
  await page.getByRole('button', { name: 'New log entry', exact: true }).tap()
  const mobileLog = page.locator('dialog[open]')
  const subsystem = mobileLog.locator('.field').filter({ hasText: 'Subsystem' })
  const trigger = subsystem.locator('.picker-trigger')
  const fieldLabel = subsystem.locator('label')
  await trigger.tap()
  await subsystem.getByRole('option', { name: 'Turret', exact: true }).tap()
  await page.waitForTimeout(180)
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(await trigger.innerText(), 'Turret')
  assert.equal(await subsystem.locator('.picker-menu').count(), 0)
  await fieldLabel.tap()
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
  await fieldLabel.tap()
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  const date = mobileLog.locator('.date-picker .picker-trigger')
  await date.tap()
  await mobileLog.locator('.calendar-grid button').filter({ hasText: /^15$/ }).tap()
  assert.equal(await date.getAttribute('aria-expanded'), 'false')
  assert.equal(await mobileLog.locator('.calendar').count(), 0)
  await trigger.tap()
  await mobileLog.getByRole('heading', { name: 'Log entry', exact: true }).tap()
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  await mobileLog.getByRole('button', { name: 'Close', exact: true }).tap()
  await mobileLog.waitFor({ state: 'detached' })
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.locator('.top nav').getByRole('link', { name: 'Tasks & Notes' }).click()
  const unassigned = page.locator('.taskline.detailed').filter({ hasText: 'Unassigned task' })
  await unassigned.waitFor()
  for (const width of [390, 320, 760]) {
    await page.setViewportSize({ width, height: 844 })
    assert.equal(await unassigned.locator('.avatars').count(), 0)
    const title = await unassigned.locator('.hit').boundingBox()
    const badge = await unassigned.locator('.tag').boundingBox()
    const deadline = await unassigned.locator('.due').boundingBox()
    assert.ok(Math.abs(title.x - badge.x) < 2, 'Metadata aligns under title at ' + width)
    assert.ok(badge.y >= title.y + title.height - 2, 'Metadata is below title')
    assert.ok(Math.abs(badge.y + badge.height / 2 - deadline.y - deadline.height / 2) < 2)
    assert.ok(deadline.x - badge.x - badge.width < 12, 'Due date sits next to status')
  }
  await page.setViewportSize({ width: 390, height: 844 })
  if (process.env.TASK_SCREENSHOT)
    await page.screenshot({ path: process.env.TASK_SCREENSHOT + '-before.png' })
  await page.getByRole('button', { name: 'New task', exact: true }).tap()
  const taskForm = page.locator('dialog[open]')
  const everyone = taskForm.getByRole('button', { name: 'Everyone', exact: true })
  await everyone.tap()
  assert.equal(await everyone.getAttribute('aria-pressed'), 'true')
  for (const person of ['Alex', ...teammates.map((m) => m.name)])
    assert.equal(
      await taskForm.getByRole('button', { name: person, exact: true }).getAttribute('aria-pressed'),
      'true',
    )
  assert.equal(await taskForm.getByRole('button', { name: 'Pending member', exact: true }).count(), 0)
  await taskForm.getByRole('button', { name: 'Mia', exact: true }).tap()
  assert.equal(await everyone.getAttribute('aria-pressed'), 'false')
  await everyone.tap()
  await everyone.tap()
  assert.equal(await everyone.getAttribute('aria-pressed'), 'false')
  assert.equal(await taskForm.locator('.chip[aria-pressed="true"]').count(), 0)
  await everyone.tap()
  await taskForm.getByLabel('Title').fill('Team review')
  if (process.env.TASK_SCREENSHOT) await page.screenshot({ path: process.env.TASK_SCREENSHOT + '-form.png' })
  await taskForm.getByRole('button', { name: 'Save', exact: true }).tap()
  await taskForm.waitFor({ state: 'detached' })
  assert.deepEqual(new Set(createdTasks[0].data.people), new Set([id, ...teammates.map((m) => m.id)]))
  const assigned = page.locator('.taskline.detailed').filter({ hasText: 'Team review' })
  await assigned.waitFor()
  assert.equal(await assigned.locator('.avatars .avatar').count(), 3)
  assert.equal(await assigned.locator('.avatar-count').innerText(), '+2')
  assert.ok(await assigned.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  if (process.env.TASK_SCREENSHOT) await page.screenshot({ path: process.env.TASK_SCREENSHOT + '-after.png' })
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.locator('.top nav').getByRole('link', { name: 'Engineering' }).click()
  await button('New entry')
  const dialog = page.locator('dialog[open]')
  await dialog.locator('.field').filter({ hasText: 'Subsystem' }).locator('.picker-trigger').click()
  await dialog.getByRole('option', { name: 'Intake', exact: true }).waitFor()
  for (const name of ['Turret', 'Shooter']) {
    assert.equal(await dialog.getByRole('option', { name, exact: true }).count(), 1)
  }
  assert.equal(await dialog.getByRole('option', { name: 'Outtake', exact: true }).count(), 0)
  assert.deepEqual(errors, [])
  console.log('Auth, approval, caching, login reveal, responsive header and subsystem options passed.')
} finally {
  await browser.close()
}
