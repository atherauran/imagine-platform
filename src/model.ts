export type Member = {
  id: string
  name: string
  avatar?: string | null
  role: 'admin' | 'member'
  status: 'pending' | 'active' | 'disabled'
}
export type Status = 'todo' | 'doing' | 'blocked' | 'done'
export type Mode = 'auto' | 'teleop'
export type Pit = {
  event: string
  team: string
  photos: string[]
  role: string
  drive: string
  hive: string
  flower: string
  sort: string
  actions: string[]
  notes: string
}
export type Scout = {
  event: string
  match: string
  team: string
  alliance: 'red' | 'blue'
  leave: boolean
  autoPark: boolean
  park?: boolean
  auto: number
  pollen: number
  nectar: number
  flowerPollen: number
  flowerNectar: number
  autoTags: string[]
  teleTags: string[]
  autoNotes: string
  teleNotes: string
  notes: string
  tips?: number
  fouls?: string
}
export type Session = { mode: Mode; routine: string; drivers: string[]; setup: string; date: string }
export type Models = {
  task: { title: string; people: string[]; due: string; status: Status; notes: string }
  note: { title: string; notes: string; pinned: boolean }
  log: { title: string; system: string; date: string; people: string[]; notes: string; task: string }
  setup: { title: string; base: string; logs: string[] }
  routine: { title: string; goal: string }
  session: Session
  result: { session: string; tips: number; success: number; attempts: number; notes: string }
  scout: Scout
  pit: Pit
  event: { title: string; code: string; start: string; end: string; city: string }
}
export type Kind = keyof Models
export type Item<K extends Kind = Kind> = K extends Kind
  ? {
      kind: K
      id: string
      author: string | null
      version: number
      created: string
      updated: string
      editor: string | null
      deleted: boolean
      data: Models[K]
    }
  : never
export type Edit<K extends Kind = Kind> = K extends Kind
  ? { kind: K; initial?: Partial<Models[K]>; row?: Item<K> }
  : never
export const today = (date = new Date()) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
export const plusDays = (n: number) => today(new Date(Date.now() + n * 86400000))
export const dateDelta = (date: string) => Math.round((Date.parse(date) - Date.parse(today())) / 86400000)
export const sortDue = (a: Item<'task'>, b: Item<'task'>) =>
  (a.data.due || '9999').localeCompare(b.data.due || '9999')
export const systems = [
  'Drivetrain',
  'Intake',
  'Turret',
  'Shooter',
  'Electronics',
  'Programming',
  'CAD',
  'Other',
]
export function fresh<K extends Kind>(kind: K): Models[K] {
  const defaults: Models = {
    task: { title: '', people: [], due: '', status: 'todo', notes: '' },
    note: { title: '', notes: '', pinned: false },
    log: { title: '', system: '', date: today(), people: [], notes: '', task: '' },
    setup: { title: '', base: '', logs: [] },
    routine: { title: '', goal: '' },
    session: { mode: 'teleop', routine: '', drivers: [], setup: '', date: today() },
    result: { session: '', tips: 0, success: 0, attempts: 1, notes: '' },
    scout: {
      event: '',
      match: '',
      team: '',
      alliance: 'red',
      leave: false,
      autoPark: false,
      auto: 0,
      pollen: 0,
      nectar: 0,
      flowerPollen: 0,
      flowerNectar: 0,
      autoTags: [],
      teleTags: [],
      autoNotes: '',
      teleNotes: '',
      notes: '',
    },
    pit: {
      event: '',
      team: '',
      photos: [],
      role: '',
      drive: '',
      hive: '',
      flower: '',
      sort: '',
      actions: [],
      notes: '',
    },
    event: { code: '', title: '', start: '', end: '', city: '' },
  }
  return defaults[kind]
}
export const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0)
export const spread = (v: number[]) => {
  const m = mean(v)
  return Math.sqrt(mean(v.map((x) => (x - m) ** 2)))
}
export function summarize(results: Models['result'][], mode: Mode) {
  const attempts = results.reduce((n, r) => n + r.attempts, 0),
    success = results.reduce((n, r) => n + r.success, 0)
  const values = results.map((r) => (mode === 'teleop' ? r.tips : (100 * r.success) / r.attempts))
  return {
    n: mode === 'teleop' ? results.length : attempts,
    success,
    avg: mode === 'teleop' ? mean(values) : (100 * success) / (attempts || 1),
    sd: spread(values),
    values,
  }
}
export const normalize = (match: string) =>
  match
    .trim()
    .toUpperCase()
    .replace(/^0*(\d+)$/, 'Q$1')
    .replace(/^([QP])0*(\d+)$/, '$1$2')
export function recentScoutedMatches(rows: Item<'scout'>[], limit = 6) {
  const groups = new Map<string, Item<'scout'>[]>()
  for (const row of [...rows].sort(
    (a, b) => b.created.localeCompare(a.created) || b.updated.localeCompare(a.updated),
  )) {
    const key = row.data.event + ':' + normalize(row.data.match)
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return [...groups.values()].slice(0, limit).flat()
}
export const weights = {
  hive: 45,
  auto: 20,
  flowers: 15,
  movement: 10,
  consistency: 10,
  reliability: 0,
}
export type Factor = keyof typeof weights
export const factors = Object.keys(weights) as Factor[]
export function rank(entries: Item<'scout'>[], w = weights) {
  const latest = new Map<string, Item<'scout'>>()
  for (const e of entries) {
    const { event, match, team } = e.data
    const id = normalize(match)
    if (/^P\d+$/.test(id)) continue
    const key = [event, id, team].join(':')
    if ((latest.get(key)?.updated ?? '') < e.updated) latest.set(key, e)
  }
  const byTeam = Object.groupBy(
    [...latest.values()].map((e) => e.data),
    (d) => d.team,
  )
  const teams = Object.entries(byTeam).map(([team, rows]) => {
    const list = rows!,
      values = list.map((r) => r.auto + r.pollen + r.nectar + r.flowerPollen + r.flowerNectar)
    const failures = list.filter((r) =>
      [...r.autoTags, ...r.teleTags].some((t) => ['disconnected', 'mechanical-failure'].includes(t)),
    ).length
    return {
      team,
      count: list.length,
      failures,
      raw: {
        hive: mean(list.map((r) => r.pollen + r.nectar)),
        auto: mean(list.map((r) => r.auto)),
        flowers: mean(list.map((r) => r.flowerPollen + r.flowerNectar)),
        movement: mean(list.map((r) => 3 * +r.leave + 5 * +r.autoPark + 5 * Number(!!r.park))),
        consistency: -spread(values),
        reliability: 1 - failures / list.length,
      },
    }
  })
  const typical = mean(teams.filter((t) => t.count > 1).map((t) => t.raw.consistency))
  teams.forEach((t) => {
    if (t.count === 1) t.raw.consistency = typical
  })
  const ranges = factors.map((k) => {
    const v = teams.map((t) => t.raw[k]).filter(Number.isFinite)
    return [Math.min(...v), Math.max(...v)]
  })
  return teams
    .map((t) => {
      let sum = 0,
        total = 0
      const scores = { ...t.raw }
      factors.forEach((k, i) => {
        const [min, max] = ranges[i],
          x = t.raw[k]
        if (!Number.isFinite(x)) return
        scores[k] = min === max ? 50 : (100 * (x - min)) / (max - min)
        sum += w[k] * scores[k]
        total += w[k]
      })
      return { ...t, scores, score: sum / (total || 1) }
    })
    .sort((a, b) => b.score - a.score)
}
export function partners(teams: ReturnType<typeof rank>, number: string) {
  const t = teams.find((t) => t.team === number)
  if (!t) return
  const key = [...factors.slice(0, 4)].sort((a, b) => t.scores[a] - t.scores[b])[0]
  return {
    key,
    picks: teams
      .filter((o) => o.scores[key] > t.scores[key])
      .sort((a, b) => b.scores[key] - a.scores[key])
      .slice(0, 3),
  }
}
export function csv(rows: Record<string, unknown>[]) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))]
  function cell(v: unknown) {
    let s = Array.isArray(v) ? v.join(', ') : String(v ?? '')
    if (typeof v !== 'number' && /^\s*[=+@-]/.test(s)) s = "'" + s
    return '"' + s.replaceAll('"', '""') + '"'
  }
  return [keys, ...rows.map((r) => keys.map((k) => r[k]))].map((row) => row.map(cell).join(',')).join('\r\n')
}
export function download(name: string, rows: Record<string, unknown>[]) {
  const url = URL.createObjectURL(new Blob(['\ufeff', csv(rows)], { type: 'text/csv;charset=utf-8' })),
    a = document.createElement('a')
  a.href = url
  a.download = name + '-' + today() + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
