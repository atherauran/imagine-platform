import test from 'node:test'
import assert from 'node:assert/strict'
import { summarize, rank, fresh, partners, csv } from '../src/model.ts'
import { convert } from '../scripts/convert.mjs'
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
    row('b', 'P1', '2', 50),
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
test('Migration keeps observers, author mapping, private photos and older-season boundary', () => {
  const base = {
    event_code: 'BIO',
    team_number: '19682',
    updated_at: 123,
    scout_name: 'Scout',
    scouted_by: 'old',
  }
  const scout = {
    ...base,
    match_id: 'q01',
    auto: { cellBalls: 1 },
    teleop: { cellPollen: 2, noteTags: ['机械故障 Mechanical failure'] },
    endgame: { flowerNectar: 1 },
    observation_key: 'one',
  }
  const source = {
    events: [
      { code: 'BIO', season: 2026 },
      { code: 'OLD', season: 2025 },
    ],
    imports: [],
    scouts: [scout, { ...scout, observation_key: 'two' }, { event_code: 'OLD' }],
    pits: [{ ...base, data: { photoPath: 'abc/test.jpeg', photoPaths: ['abc/test.jpeg', 'abc/test2.png'] } }],
  }
  const { records, photos } = convert(source, { old: 'new' })
  assert.equal(records.length, 4)
  assert.equal(photos.size, 2)
  assert.equal(records[1].author, 'new')
  assert.equal(records[1].data.match, 'Q1')
  assert.deepEqual(records[1].data.teleTags, ['mechanical-failure'])
  assert.notEqual(records[1].source_id, records[2].source_id)
  assert.deepEqual(convert(source, { old: 'new' }).records, records)
  assert.throws(() => convert({ ...source, events: [] }), /Missing season/)
})
test('FTCScout proxy disallows arbitrary paths and other seasons', async () => {
  for (const path of ['events/2025/CN', 'https://example.com', 'teams/search', 'teams/1/../../foo']) {
    const r = await onRequestGet({ request: new Request('https://local/api/ftc?path=' + path) })
    assert.equal(r.status, 400)
  }
})
