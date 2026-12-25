import { cache, cached } from './cache'
import { ApiError, request, watchSession, workspaceEnabled, workspaceUrl } from './api'
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  type ReactNode,
} from 'react'
import type { Member, Item, Kind, Models, Edit } from './model'
import { demo, people } from './demo'
export const isDemo = !workspaceEnabled
export const missingConfig =
  isDemo && import.meta.env.PROD && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
type Lang = 'en' | 'zh'
export function persistent<T>(key: string, initial: T) {
  const [v, set] = useState<T>(() => JSON.parse(localStorage.getItem(key) ?? 'null') ?? initial)
  return [
    v,
    (value: T) => {
      localStorage.setItem(key, JSON.stringify(value))
      set(value)
    },
  ] as const
}
function usePreferences() {
  const [lang, setLang] = persistent<Lang>('language', navigator.language.startsWith('zh') ? 'zh' : 'en')
  const [theme, setTheme] = persistent(
    'theme',
    matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  )
  const [accent, setAccent] = persistent('accent', 'blue')
  const t = useCallback((en: string, zh: string) => (lang === 'zh' ? zh : en), [lang])
  useLayoutEffect(() => {
    const root = document.documentElement
    root.lang = lang === 'zh' ? 'zh-CN' : 'en'
    root.dataset.theme = theme
    root.dataset.accent = accent
  }, [lang, theme, accent])
  function date(v: string, year = false) {
    return v
      ? new Date(v.length === 10 ? v + 'T12:00:00' : v).toLocaleDateString(lang, {
          month: 'short',
          day: 'numeric',
          year: year ? 'numeric' : undefined,
        })
      : ''
  }
  function time(v: string) {
    return new Date(v).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
  }
  return { t, date, time, lang, setLang, theme, setTheme, accent, setAccent }
}
const Pref = createContext<ReturnType<typeof usePreferences>>(null!)
export const Preferences = ({ children }: { children: ReactNode }) => (
  <Pref.Provider value={usePreferences()}>{children}</Pref.Provider>
)
export const useI = () => useContext(Pref)
const localKey = 'imagine-demo-v1'
const readDemo = (): Item[] => {
  if (missingConfig) return []
  if (!localStorage.getItem(localKey)) localStorage.setItem(localKey, JSON.stringify(demo()))
  return JSON.parse(localStorage.getItem(localKey)!)
}
function merge(rows: Item[], incoming: Item[]) {
  const map = new Map(rows.map((r) => [r.id, r]))
  for (const r of incoming) if ((map.get(r.id)?.version ?? 0) < r.version) map.set(r.id, r)
  return [...map.values()]
}
type WorkspacePage = { members: Member[]; cursor: string; rows: Item[]; more: boolean }

export function useConnection() {
  const [user, setUser] = useState<string | null | undefined>(isDemo ? '0' : undefined)
  const [members, setMembers] = useState<Member[]>(
    isDemo ? people.map((m) => ({ ...m, avatar: localStorage.getItem('avatar:' + m.id) })) : [],
  )
  const [records, setRecords] = useState<Item[]>(() => (isDemo ? readDemo() : []))
  const [ready, setReady] = useState(isDemo)
  const [error, setError] = useState('')
  const me = members.find((m) => m.id === user)
  const snapshot = useRef<{ cursor: string; rows: Item[] } | null>(null)
  const generation = useRef(0)
  const sessionGeneration = useRef(0)
  const cacheKey = (id: string) => 'postgres:' + id
  const current = useRef(user)
  current.current = user
  const { t } = useI()
  const applySession = useCallback((id: string | null) => {
    const previous = current.current
    if (previous !== id) {
      if (previous) {
        void cache(cacheKey(previous))
        for (const key of Object.keys(sessionStorage))
          if (key.startsWith('draft:' + previous + ':')) sessionStorage.removeItem(key)
      }
      current.current = id
      generation.current++
      snapshot.current = null
      setRecords([])
      setReady(false)
      setMembers([])
      setUser(id)
    }
    setError('')
  }, [])
  const refreshSession = useCallback(async () => {
    const run = ++sessionGeneration.current
    try {
      const { id } = await request<{ id: string | null }>('/session')
      if (run === sessionGeneration.current) applySession(id)
    } catch {
      if (run === sessionGeneration.current) setError(t('Could not connect. Retry', '无法连接，重试'))
    }
  }, [t, applySession])
  useEffect(() => {
    if (isDemo) return
    void refreshSession()
    const stop = watchSession((id) => {
      if (id === undefined) void refreshSession()
      else {
        sessionGeneration.current++
        applySession(id)
      }
    })
    return () => {
      stop()
      sessionGeneration.current++
    }
  }, [refreshSession, applySession])
  const sync = useCallback(async () => {
    if (isDemo) return
    if (!user) return refreshSession()
    const run = ++generation.current
    const valid = () => run === generation.current && current.current === user
    let fallback: Item[] | undefined
    try {
      const initial = !snapshot.current
      const prior = snapshot.current ?? (await cached(cacheKey(user))) ?? { cursor: '0', rows: [] }
      if (!valid()) return
      const rows: Item[] = []
      let cursor = prior.cursor
      for (;;) {
        const page = await request<WorkspacePage>('/sync?after=' + cursor)
        if (!valid()) return
        const mine = page.members.find((m) => m.id === user)
        if (!mine) throw Error('Missing member profile')
        setMembers(page.members)
        if (mine.status !== 'active') {
          setRecords([])
          snapshot.current = null
          void cache(cacheKey(user))
          setReady(true)
          setError('')
          return
        }
        if (initial && prior.cursor !== '0') fallback = prior.rows
        rows.push(...page.rows)
        cursor = page.cursor
        if (!page.more) break
      }
      snapshot.current = { cursor, rows: rows.length ? merge(prior.rows, rows) : prior.rows }
      if (rows.length) void cache(cacheKey(user), snapshot.current)
      // Publish all pages and the cached baseline in the same render.
      const incoming = initial ? snapshot.current.rows : rows
      if (incoming.length) setRecords((old) => merge(old, incoming))
      setReady(true)
      setError('')
    } catch (e) {
      if (!valid()) return
      if (fallback) {
        const baseline = fallback
        setRecords((old) => merge(old, baseline))
        setReady(true)
      }
      setError(t('Could not sync. Retry', '无法同步，重试') + ' (' + (e as Error).message + ')')
    }
  }, [user, t, refreshSession])
  useEffect(() => {
    if (isDemo) {
      const refresh = () => setRecords(readDemo())
      window.addEventListener('storage', refresh)
      return () => window.removeEventListener('storage', refresh)
    }
  }, [])
  useEffect(() => {
    if (isDemo || !user) return
    void sync()
    let debounce: ReturnType<typeof setTimeout>
    const queue = () => {
      clearTimeout(debounce)
      debounce = setTimeout(() => void sync(), 150)
    }
    const onFocus = () => {
      if (!document.hidden) queue()
    }
    const stream = new EventSource(workspaceUrl('/events'))
    let opened = false
    stream.onopen = () => {
      if (opened) queue()
      opened = true
    }
    stream.addEventListener('change', queue)
    const timer = setInterval(() => {
      if (stream.readyState !== EventSource.OPEN) onFocus()
    }, 30000)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      clearTimeout(debounce)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onFocus)
      stream.close()
    }
  }, [user, sync])
  async function setAvatar(avatar: string | null) {
    if (!user) return
    if (!isDemo) await request('/avatar', 'PATCH', { avatar })
    else if (avatar) localStorage.setItem('avatar:' + user, avatar)
    else localStorage.removeItem('avatar:' + user)
    setMembers((old) => old.map((m) => (m.id === user ? { ...m, avatar } : m)))
  }
  return { members, me, records, setRecords, user, ready, error, sync, setAvatar }
}
export type Connection = ReturnType<typeof useConnection>
type Panel =
  | (Edit & { onSaved?: (id: string) => void })
  | { kind: 'settings' | 'members' | 'timer' | 'inbox' | 'new' | 'commands' }
function useWorkspace(c: Connection) {
  const { t } = useI(),
    me = c.me!,
    admin = me.role === 'admin'
  const [panels, setPanels] = useState<(Panel & { panelId: number; closing: boolean })[]>([])
  const panelRef = useRef(panels)
  const panelSequence = useRef(0)
  const panelTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>())
  useEffect(() => () => panelTimers.current.forEach(clearTimeout), [])
  const all = c.records
    .filter((r) => !r.deleted)
    .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))
  function list<K extends Kind>(kind: K) {
    return all.filter((r) => r.kind === kind) as Item<K>[]
  }
  const name = (id?: string | null) =>
    c.members.find((m) => m.id === id)?.name ?? t('Former member', '原成员')
  const author = (row: Item) => name(row.author)
  const canEdit = (row: Item) => admin || row.author === me.id || ['note', 'task', 'pit'].includes(row.kind)
  async function save<K extends Kind>(kind: K, data: Models[K], row?: Item<K>, deleted = false) {
    const conflict = t('This record changed. Reopen it before saving.', '记录已被修改，请重新打开后保存。')
    let item: Item
    if (!isDemo) {
      try {
        item = row
          ? await request<Item>('/records/' + row.id, 'PATCH', { data, deleted, version: row.version })
          : await request<Item>('/records', 'POST', { kind, data })
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.code === 'conflict') throw Error(conflict)
          if (error.code === '23505')
            throw Error(t('An entry already exists. Edit it instead.', '记录已存在，请编辑原记录。'))
        }
        throw error
      }
    } else {
      const rows = readDemo(),
        now = new Date().toISOString()
      if (row && rows.find((r) => r.id === row.id)?.version !== row.version) throw Error(conflict)
      if (rows.some((r) => !r.deleted && r.id !== row?.id && sameIdentity(r, kind, data, me.id)))
        throw Error(t('Already exists. Edit the existing entry.', '已有记录，请编辑原记录。'))
      item = {
        id: crypto.randomUUID(),
        created: now,
        author: me.id,
        ...row,
        kind,
        data,
        updated: now,
        deleted,
        editor: me.id,
        version: (row?.version ?? 0) + 1,
      } as Item
      localStorage.setItem(localKey, JSON.stringify(merge(rows, [item])))
    }
    c.setRecords((old) => merge(old, [item]))
    return item as Item<K>
  }
  const updatePanels = (next: typeof panels) => {
    panelRef.current = next
    setPanels(next)
  }
  const open = (panel: Panel) =>
    updatePanels([...panelRef.current, { ...panel, panelId: ++panelSequence.current, closing: false }])
  function finishClose(panelId: number) {
    clearTimeout(panelTimers.current.get(panelId))
    panelTimers.current.delete(panelId)
    updatePanels(panelRef.current.filter((p) => p.panelId !== panelId))
  }
  const close = (immediate = false) => {
    const target = panelRef.current.findLast((p) => !p.closing)
    if (!target) return
    if (immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finishClose(target.panelId)
      return
    }
    updatePanels(panelRef.current.map((p) => (p.panelId === target.panelId ? { ...p, closing: true } : p)))
    // Fallback for interrupted or disabled animations.
    panelTimers.current.set(
      target.panelId,
      setTimeout(() => finishClose(target.panelId), 1000),
    )
  }
  const edit = (row: Item) => open({ kind: row.kind, row } as Edit)
  return {
    ...c,
    me,
    admin,
    save,
    all,
    list,
    author,
    name,
    canEdit,
    panels,
    open,
    edit,
    close,
    finishClose,
  }
}
function sameIdentity(row: Item, kind: Kind, data: Models[Kind], user: string) {
  if (row.kind !== kind) return false
  if (row.kind === 'event' && 'code' in data) return row.data.code === data.code
  if (
    (row.kind === 'pit' || row.kind === 'scout') &&
    'event' in data &&
    data.event === row.data.event &&
    data.team === row.data.team
  )
    return (
      kind === 'pit' ||
      ('match' in data && 'match' in row.data && data.match === row.data.match && row.author === user)
    )
  return false
}
const Context = createContext<ReturnType<typeof useWorkspace>>(null!)
export const useApp = () => useContext(Context)
export function Workspace({ connection, children }: { connection: Connection; children: ReactNode }) {
  return <Context.Provider value={useWorkspace(connection)}>{children}</Context.Provider>
}
