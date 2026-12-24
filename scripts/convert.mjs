import { createHash } from 'node:crypto'
export const digest = (value) => createHash('sha256').update(value).digest('hex')
const tags = (values) =>
  (values || []).map(
    (s) =>
      [
        ['Robot disconnected', 'disconnected'],
        ['Mechanical failure', 'mechanical-failure'],
        ['Played defense', 'defense'],
        ['Early nectar in flower', 'early-nectar'],
        ['Held more than 4', 'over-control-limit'],
        ['Stuck on hive', 'stuck-on-hive'],
        ['其他 Other', 'other'],
      ].find(([label]) => s.endsWith(label))?.[1] || s,
  )
export function convert({ events, imports, scouts, pits }, authors = {}) {
  const aliasCodes = new Set(
    events.flatMap((e) => (e.ftcscout_code && e.ftcscout_code !== e.code ? [e.ftcscout_code] : [])),
  )
  const known = new Map(
    [...imports.filter((e) => !aliasCodes.has(e.code)), ...events].map((e) => [e.code, e]),
  )
  const photos = new Map(),
    records = [],
    skipped = new Set(),
    unknown = new Set()
  function add(kind, key, row, data) {
    const ts = new Date(+row.updated_at).toISOString()
    const author = authors[row.scouted_by] || null
    records.push({
      kind,
      source_id: 'cindy:' + digest(JSON.stringify([kind, ...key])),
      legacy_name: row.scout_name || null,
      author,
      editor: author,
      created: ts,
      updated: ts,
      data,
    })
  }
  for (const [code, e] of known) {
    if (e.season !== 2026) continue
    const target = e.ftcscout_code || code
    const cached = imports.find((i) => i.code === target)?.data
    add(
      'event',
      [code],
      { updated_at: cached?.fetchedAt || Date.parse(e.created_at) || Date.UTC(2026, 8, 1) },
      { code: target, title: e.name || cached?.name || code, start: '', end: '', city: '' },
    )
  }
  for (const [kind, rows] of [
    ['scout', scouts],
    ['pit', pits],
  ])
    for (const r of rows) {
      const e = known.get(r.event_code)
      if (!e) {
        unknown.add(r.event_code)
        continue
      }
      if (e.season !== 2026) {
        skipped.add(e.code)
        continue
      }
      const event = e.ftcscout_code || e.code,
        team = String(r.team_number).trim()
      const key = [r.event_code, team]
      if (kind === 'pit') {
        const p = r.data
        const paths = [...new Set([...(p.photoPaths || []), p.photoPath].filter(Boolean))]
        for (const path of paths) {
          if (!/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(path))
            throw Error('Unexpected legacy photo path. Check source before transferring.')
          photos.set(path, 'import/' + digest(path) + '.' + path.split('.').pop())
        }
        add(kind, key, r, {
          team,
          event,
          photos: paths.map((path) => photos.get(path)),
          drive: p.drivetrain || '',
          hive: p.hiveBalls || '',
          flower: p.flowerBalls || '',
          actions: p.autoActions || [],
          role: p.role || '',
          sort: p.colorSort == null ? '' : p.colorSort ? 'yes' : 'no',
          notes: p.notes || '',
        })
      } else {
        const a = r.auto,
          l = r.teleop,
          g = r.endgame
        if (
          !Number.isInteger(a.cellBalls) ||
          !Number.isInteger(l.cellPollen) ||
          !Number.isInteger(g.flowerNectar)
        )
          throw Error('Unrecognized BIOBUZZ data for ' + event)
        const match = r.match_id
          .trim()
          .toUpperCase()
          .replace(/^([QP])0*(\d+)$/, '$1$2')
        add(kind, [...key, r.match_id, r.observation_key], r, {
          event,
          team,
          match,
          alliance: r.alliance,
          leave: a.leave,
          autoPark: a.park,
          auto: a.cellBalls,
          pollen: l.cellPollen,
          nectar: l.cellNectar,
          flowerPollen: g.flowerPollen,
          flowerNectar: g.flowerNectar,
          ...(g.park ? { park: true } : {}),
          autoTags: tags(a.noteTags),
          teleTags: tags(l.noteTags),
          autoNotes: a.noteText || '',
          teleNotes: l.noteText || '',
          notes: r.overall_notes || '',
          ...(a.allianceTips != null || l.allianceTips != null
            ? { tips: (a.allianceTips || 0) + (l.allianceTips || 0) }
            : {}),
          legacy: { auto: a, teleop: l, endgame: g },
        })
      }
    }
  if (unknown.size)
    throw Error(
      'Missing season metadata for ' + [...unknown].join(', ') + '. Resolve in the source before importing.',
    )
  const codes = records.filter((r) => r.kind === 'event').map((r) => r.data.code)
  if (new Set(codes).size !== codes.length)
    throw Error('Duplicate event mapping. Resolve FTCScout aliases before importing.')
  if (new Set(records.map((r) => r.source_id)).size !== records.length)
    throw Error('Duplicate source identities.')
  return { records, photos, skipped }
}
