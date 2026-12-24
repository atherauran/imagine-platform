import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
test('Import CLI dry run, scoped transfer, byte verification and idempotent repeat', async () => {
  const rows = [],
    photos = new Map(),
    errors = []
  const example = {
    team_id: 'team-id',
    team_number: '19682',
    event_code: 'CNTEST',
    updated_at: 1790000000000,
    scout_name: 'Sample',
  }
  const src = createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost')
    if (req.method !== 'GET') errors.push('Source write')
    const table = u.pathname.split('/').at(-1)
    if (u.pathname.includes('/storage/')) {
      res.setHeader('Content-Type', 'image/jpeg')
      return res.end('sample photo bytes')
    }
    if (table !== 'teams' && u.searchParams.get('team_id') !== 'eq.team-id')
      errors.push('Missing team filter')
    if (table === 'teams' && u.searchParams.get('team_number') !== 'eq.19682')
      errors.push('Wrong team number')
    const fixture = {
      teams: { id: 'team-id' },
      competition_events: [{ season: 2026, name: 'Example', code: 'CNTEST' }],
      event_imports: [],
      scout_entries: [
        {
          ...example,
          alliance: 'blue',
          observation_key: 'id',
          match_id: 'Q1',
          auto: { cellBalls: 2 },
          teleop: { cellPollen: 4 },
          endgame: { flowerNectar: 0 },
        },
      ],
      pit_entries: [{ ...example, data: { photoPath: 'x/pit.jpeg' } }],
    }
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(fixture[table]))
  })
  const dst = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'),
      key = url.pathname.split('/').at(-1)
    res.setHeader('Content-Type', 'application/json')
    if (req.method === 'POST') {
      const chunks = []
      for await (const b of req) chunks.push(b)
      const data = Buffer.concat(chunks)
      if (url.pathname.includes('/storage/')) {
        if (photos.has(key)) {
          res.writeHead(409)
          return res.end(JSON.stringify({ message: 'Duplicate' }))
        }
        const response = new Response(data, { headers: { 'content-type': req.headers['content-type'] } })
        const form = await response.formData()
        const blob = [...form.values()].find((x) => x instanceof Blob)
        photos.set(key, Buffer.from(await blob.arrayBuffer()))
      } else rows.push(...JSON.parse(data.toString()))
      return res.end('{}')
    }
    if (url.pathname.includes('/storage/')) {
      res.setHeader('Content-Type', 'image/jpeg')
      return res.end(photos.get(key))
    }
    res.end(JSON.stringify(rows))
  })
  try {
    for (const s of [src, dst]) {
      s.listen(0, '127.0.0.1')
      await once(s, 'listening')
    }
    const run = (...flags) =>
      promisify(execFile)(process.execPath, ['scripts/import.mjs', ...flags], {
        env: {
          PATH: process.env.PATH,
          SCOUTING_URL: 'http://127.0.0.1:' + src.address().port,
          IMAGINE_URL: 'http://127.0.0.1:' + dst.address().port,
          SCOUTING_SECRET_KEY: 'test-source',
          IMAGINE_SECRET_KEY: 'test-destination',
        },
      })
    await run()
    assert.equal(rows.length, 0)
    assert.equal(photos.size, 0)
    for (let i = 0; i < 2; i++) {
      const { stdout } = await run('--apply')
      assert.match(stdout, /Verified records and photos: 3 1/)
      assert.equal(rows.length, 3)
      assert.equal(photos.size, 1)
    }
    assert.deepEqual(errors, [])
  } finally {
    src.close()
    dst.close()
  }
})
