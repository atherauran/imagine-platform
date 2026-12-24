import { createClient } from '@supabase/supabase-js'
import { convert, digest } from './convert.mjs'
import { isDeepStrictEqual } from 'node:util'
import { readFileSync } from 'node:fs'
if (process.loadEnvFile)
  try {
    process.loadEnvFile('.env.import')
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
function client(prefix) {
  const url = process.env[prefix + '_URL'],
    key = process.env[prefix + '_SECRET_KEY']
  if (!url || !key) throw Error('Set ' + prefix + '_URL and ' + prefix + '_SECRET_KEY in .env.import')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}
function check({ error, data }) {
  if (error) throw error
  return data
}
async function all(query) {
  const rows = []
  for (let i = 0; ; i += 500) {
    const batch = check(await query().range(i, i + 499))
    rows.push(...batch)
    if (batch.length < 500) return rows
  }
}
async function run() {
  const write = process.argv.includes('--apply')
  const src = client('SCOUTING')
  const { id } = check(await src.from('teams').select('id').eq('team_number', '19682').single())
  const rows = (table, ...fields) =>
    all(() => fields.reduce((q, k) => q.order(k), src.from(table).select('*').eq('team_id', id)))
  const source = {
    events: await rows('competition_events', 'code'),
    imports: await rows('event_imports', 'season', 'code'),
    scouts: await rows('scout_entries', 'event_code', 'match_id', 'team_number', 'observation_key'),
    pits: await rows('pit_entries', 'event_code', 'team_number'),
  }
  const mapping = process.env.AUTHOR_MAP ? JSON.parse(readFileSync(process.env.AUTHOR_MAP, 'utf8')) : {}
  const { records, photos, skipped } = convert(source, mapping)
  const dst = write || process.env.IMAGINE_URL ? client('IMAGINE') : null
  if (dst && new URL(process.env.SCOUTING_URL).host === new URL(process.env.IMAGINE_URL).host)
    throw Error('Use separate projects.')
  console.log(write ? 'Applying BIOBUZZ import' : 'Dry run, no writes', {
    events: records.filter((r) => r.kind === 'event').length,
    observations: records.filter((r) => r.kind === 'scout').length,
    pits: records.filter((r) => r.kind === 'pit').length,
    unmapped: records.filter((r) => r.kind !== 'event' && !r.author).length,
    photos: photos.size,
    olderEvents: skipped.size,
  })
  const readTarget = () =>
    all(() =>
      dst.from('records').select('source_id,kind,data,author,deleted,legacy_name,updated').order('id'),
    )
  const existing = dst ? await readTarget() : []
  function compare(before, after) {
    if (
      after.deleted ||
      before.kind !== after.kind ||
      before.author !== after.author ||
      before.legacy_name !== after.legacy_name ||
      !isDeepStrictEqual(JSON.parse(JSON.stringify(before.data)), after.data) ||
      Date.parse(before.updated) !== Date.parse(after.updated)
    )
      throw Error('Imported row changed. Reconcile before continuing: ' + before.source_id)
  }
  const todo = []
  for (const r of records) {
    const found = existing.find((e) => e.source_id === r.source_id)
    if (found) {
      compare(r, found)
      continue
    }
    if (
      existing.some(
        (e) =>
          !e.deleted &&
          r.kind === e.kind &&
          ((r.kind === 'event' && r.data.code === e.data.code) ||
            (r.kind === 'pit' && r.data.event === e.data.event && r.data.team === e.data.team)),
      )
    )
      throw Error('Destination already has a matching ' + r.kind + '. Reconcile first.')
    todo.push(r)
  }
  let photoBytes = 0
  for (const [path, target] of photos) {
    const blob = check(await src.storage.from('robot-photos').download(path))
    photoBytes += blob.size
    if (write) {
      const bucket = dst.storage.from('pit-photos')
      const upload = await bucket.upload(target, blob, { contentType: blob.type, upsert: false })
      if (upload.error && !/exist|duplicate/i.test(upload.error.message)) throw upload.error
      const saved = check(await bucket.download(target))
      if (digest(Buffer.from(await blob.arrayBuffer())) !== digest(Buffer.from(await saved.arrayBuffer())))
        throw Error('Photo verification failed')
    }
  }
  console.log('Source photo total (MiB):', (photoBytes / 1048576).toFixed(2))
  if (!write) return console.log('Verified source photo access. Rows to insert:', todo.length)
  // A single PostgREST insertion is atomic. Re-runs never overwrite newer work.
  if (todo.length) check(await dst.from('records').insert(todo))
  const saved = await readTarget()
  for (const row of records) {
    const copy = saved.find((r) => r.source_id === row.source_id)
    if (!copy) throw Error('Missing imported record')
    compare(row, copy)
  }
  console.log('Verified records and photos:', records.length, photos.size)
}
run().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
