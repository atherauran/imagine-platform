import { useEffect, useState } from 'react'
export type EventInfo = {
  code: string
  name: string
  start: string
  end: string
  city: string
  country: string
  venue?: string
}
export type TeamInfo = {
  number: number
  name: string
  city: string
  country: string
  schoolName: string
  rookieYear: number
}
type Points = {
  tips: number
  autoPoints: number
  dcPoints: number
}
export type Standing = {
  teamNumber: number
  eventCode: string
  stats?: {
    rank: number
    rp: number
    wins: number
    losses: number
    ties: number
    avg: Points
    opr: { totalPointsNp: number }
  }
}
export type Match = {
  id: number
  hasBeenPlayed: boolean
  scheduledStartTime: string
  actualStartTime?: string
  tournamentLevel: string
  series: number
  teams: { teamNumber: number; station: string; alliance: 'Red' | 'Blue' }[]
  scores?: { red: { totalPoints: number }; blue: { totalPoints: number } }
}
export type EventData = EventInfo & { matches: Match[]; teams: Standing[] }
export type TeamData = TeamInfo & { events: Standing[] }
export const ftcSeason = 2026
export const eventPath = (code: string) => (/^[A-Z0-9]{2,24}$/.test(code) ? 'event/' + code : '')

export type ScoutDestination = { event?: string; team?: string; directory?: 'events' | 'teams' }

export function scoutUrls({ event = '', team = '', directory }: ScoutDestination = {}) {
  const code = event.trim().toUpperCase()
  const path = eventPath(code)
    ? `events/${ftcSeason}/${code}`
    : /^[1-9]\d{0,5}$/.test(team)
      ? 'teams/' + team
      : (directory ?? '')
  return {
    ftcScout: 'https://ftcscout.org/' + (path === 'events' ? `events/${ftcSeason}` : path),
    controlScout: 'https://controlscout.org/' + path,
  }
}

export function matchId(m: Match) {
  const n = m.id % 1000
  switch (m.tournamentLevel) {
    case 'Quals':
      return 'Q' + n
    case 'Semis':
      return 'SF' + m.series + '-' + n
    case 'Finals':
      return 'F-' + n
    case 'DoubleElim':
      return 'M-' + m.series + (n > 1 ? '.' + n : '')
    default:
      return m.tournamentLevel + '-' + n
  }
}
type Payload<T> = { data: T; at: number }
const memory = new Map<string, Payload<unknown>>()
const jobs = new Map<string, Promise<Payload<unknown>>>()

// Keep only the last public event and team in this tab. Never store scouting data here.
function snapshotKey(k: string) {
  if (k.startsWith('path=event%2F')) return 'ftc:event'
  if (k.startsWith('path=team%2F')) return 'ftc:team'
}
function readSnapshot(k: string) {
  const slot = snapshotKey(k)
  if (!slot) return
  try {
    const saved = JSON.parse(sessionStorage.getItem(slot) || 'null')
    if (saved?.key === k && Date.now() - saved.value.at < 3600000) {
      memory.set(k, saved.value)
      return saved.value as Payload<unknown>
    }
  } catch {
    /* Storage can be disabled. */
  }
}
function load(k: string) {
  if (!jobs.has(k))
    jobs.set(
      k,
      fetch('/api/ftc?' + k, { signal: AbortSignal.timeout(5000) })
        .then(async (r) => {
          if (!r.ok) throw Error(String(r.status))
          const response = await r.json()
          memory.set(k, response)
          const slot = snapshotKey(k)
          if (slot) {
            try {
              sessionStorage.setItem(slot, JSON.stringify({ key: k, value: response }))
            } catch {
              /* Keep the in-memory response if the browser quota is full. */
            }
          }
          return response
        })
        .finally(() => jobs.delete(k)),
    )
  return jobs.get(k)!
}
export function useFtc<T>(path: string, q = '', refresh = 0) {
  const key = path ? new URLSearchParams({ path, q }).toString() : ''
  const [state, update] = useState({ key: '', error: '', loading: false })
  useEffect(() => {
    if (!key) return
    let live = true
    const run = (force = false) => {
      if (!live || document.hidden) return
      const hit = memory.get(key)
      if (!force && hit && Date.now() - hit.at < (path.startsWith('event/') ? 60000 : 300000)) {
        update({ key, error: '', loading: false })
        return
      }
      update({ key, error: '', loading: true })
      load(key)
        .then(() => {
          if (live) update({ key, error: '', loading: false })
        })
        .catch((e) => {
          if (live) update({ key, error: e.message, loading: false })
        })
    }
    run(refresh > 0)
    const resume = () => run()
    const id = setInterval(resume, path.startsWith('event/') ? 75000 : 300000)
    document.addEventListener('visibilitychange', resume)
    return () => {
      live = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [key, refresh, path])
  const value = (memory.get(key) ?? readSnapshot(key)) as Payload<T> | undefined
  return {
    pending: !!key && !value && (state.key !== key || !state.error),
    data: value?.data,
    at: value?.at,
    error: key === state.key ? state.error : '',
    loading: !!key && (state.key !== key ? !value : state.loading),
  }
}
