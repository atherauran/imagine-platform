import test from 'node:test'
import assert from 'node:assert/strict'
import {
  summarize,
  rank,
  fresh,
  partners,
  csv,
  weights,
  factors,
  recentScoutedMatches,
} from '../src/model.ts'
import { onRequestGet } from '../functions/api/ftc.ts'
test('Auto uses pooled attempts, TeleOp uses tips per run', () => {
  const runs = [
    { attempts: 10, success: 8, tips: 5 },
    { attempts: 2, success: 1, tips: 3 },
  ]
  assert.equal(summarize(runs, 'auto').avg, 75)
  assert.equal(summarize(runs, 'teleop').avg, 4)
  assert.equal(summarize(runs, 'teleop').sd, 1)
})
test('Ranking ignores practice and deduplicates only within one robot and match', () => {
  const row = (team, match, updated, pollen) => ({
    updated,
    data: { ...fresh('scout'), team, match, pollen },
  })
  const result = rank([
    row('a', 'Q1', '2', 2),
    row('a', 'q01', '1', 9),
    row('b', 'Q1', '1', 4),
    row('b', ' p01 ', '2', 50),
  ])
  assert.equal(result[0].team, 'b')
  assert.equal(result[1].raw.hive, 2)
  assert.deepEqual(
    result.map((r) => r.count),
    [1, 1],
  )
  assert.equal(partners(result, 'a').picks[0].team, 'b')
})
test('CSV quotes notes and escapes spreadsheet formulas', () => {
  assert.equal(csv([{ a: '"a"\nb', b: '=bad' }]), '"a","b"\r\n"""a""\nb","\'=bad"')
})
test('FTCScout proxy disallows arbitrary paths and other seasons', async () => {
  for (const path of ['events/2025/CN', 'https://example.com', 'teams/search', 'teams/1/../../foo']) {
    const r = await onRequestGet({ request: new Request('https://local/api/ftc?path=' + path) })
    assert.equal(r.status, 400)
  }
})

test('Ranking ignores historical alliance tips, including saved tips weights', () => {
  const record = (team, pollen, tips) => ({
    updated: '2026-12-20',
    data: { ...fresh('scout'), match: 'Q1', team, pollen, tips },
  })
  const rows = [record('a', 1, 100), record('b', 10, 0)]
  const result = rank(rows, { ...weights, tips: 100 })
  assert.equal(result[0].team, 'b')
  assert.equal(factors.includes('tips'), false)
  assert.equal('tips' in result[0].raw, false)
  assert.deepEqual(result, rank(rows))
})
test('The six most recently scouted distinct matches retain all their robot observations', () => {
  const row = (match, team, created, updated = created) => ({
    created,
    updated,
    data: { ...fresh('scout'), event: 'TEST', match, team },
  })
  const rows = Array.from({ length: 8 }, (_, i) => row('Q' + (i + 1), '19682', '2026-12-' + (10 + i)))
  rows.push(row('q08', '12345', '2026-12-18'), row('Q3', '12345', '2026-12-12'))
  // Editing an older observation should not displace a recently scouted match.
  rows[0].updated = '2026-12-25'
  const recent = recentScoutedMatches(rows.reverse())
  assert.deepEqual(
    recent.map((r) => r.data.match),
    ['q08', 'Q8', 'Q7', 'Q6', 'Q5', 'Q4', 'Q3', 'Q3'],
  )
  assert.equal(recent.length, 8)
  assert.equal(rows.length, 10)
})
