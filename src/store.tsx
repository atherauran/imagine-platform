import { cache, cached } from './cache'
import { createClient } from '@supabase/supabase-js'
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
const url = import.meta.env.VITE_SUPABASE_URL,
  key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const db = url && key ? createClient(url, key) : null
export const isDemo = !db
export const missingConfig =
  isDemo &&
  (!!url ||
    !!key ||
    (import.meta.env.PROD && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)))
export type Lang = 'en' | 'zh'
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
export function usePreferences() {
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
export function useConnection() {
  const [user, setUser] = useState<string | null | undefined>(db ? undefined : '0')
  const [members, setMembers] = useState<Member[]>(
    db ? [] : people.map((m) => ({ ...m, avatar: localStorage.getItem('avatar:' + m.id) })),
  )
  const [records, setRecords] = useState<Item[]>(() => (db ? [] : readDemo()))
  const [ready, setReady] = useState(!db)
  const [error, setError] = useState('')
  const me = members.find((m) => m.id === user)
  const snapshot = useRef<{ cursor: string; rows: Item[] } | null>(null)
  const generation = useRef(0)
  const lastSync = useRef(0)
  const cacheKey = (id: string) => url + ':' + id
  const { t } = useI()
  useEffect(() => {
    if (!db) return
    const { data } = db.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' && current.current) {
        const id = current.current
        void cache(cacheKey(id))
        for (const key of Object.keys(sessionStorage))
          if (key.startsWith('draft:' + id + ':')) sessionStorage.removeItem(key)
      }
      setUser(session?.user.id ?? null)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  const current = useRef(user)
  current.current = user
  const sync = useCallback(async () => {
    if (!db || !user) return
    const run = ++generation.current
    const valid = () => run === generation.current && current.current === user
    let fallback: Item[] | undefined
    try {
      const list = await db.from('members').select('id,name,role,status,avatar').order('name')
      if (!valid()) return
      if (list.error) throw list.error
      const mine = list.data.find((m) => m.id === user)
      if (!mine) throw Error('Missing member profile')
      if (mine.status !== 'active') {
        setMembers(list.data)
        setRecords([])
        snapshot.current = null
        void cache(cacheKey(user))
        setReady(true)
        setError('')
        return
      }
      const initial = !snapshot.current
      const prior = snapshot.current ?? (await cached(cacheKey(user))) ?? { cursor: '', rows: [] }
      if (!valid()) return
      setMembers(list.data)
      if (initial && prior.cursor) fallback = prior.rows
      const rows: Item[] = []
      for (let offset = 0; ; offset += 500) {
        let q = db
          .from('records')
          .select('id,kind,data,author,legacy_name,version,created,updated,editor,deleted,changed_at')
          .order('changed_at')
          .order('id')
          .range(offset, offset + 499)
        if (prior.cursor) q = q.gt('changed_at', prior.cursor)
        const batch = await q
        if (!valid()) return
        if (batch.error) throw batch.error
        rows.push(...(batch.data as Item[]))
        if (batch.data.length < 500) break
      }
      snapshot.current = prior
      if (rows.length) {
        const next = { cursor: rows.at(-1)!.changed_at!, rows: merge(prior.rows, rows) }
        snapshot.current = next
        void cache(cacheKey(user), next)
      }
      // Publish all pages and the cached baseline in the same render.
      const incoming = initial ? snapshot.current.rows : rows
      if (incoming.length) setRecords((old) => merge(old, incoming))
      lastSync.current = Date.now()
      setReady(true)
      setError('')
    } catch (e) {
      if (valid() && fallback) {
        const baseline = fallback
        setRecords((old) => merge(old, baseline))
        setReady(true)
      }
      if (valid()) setError(t('Could not sync. Retry', '无法同步，重试') + ' (' + (e as Error).message + ')')
    }
  }, [user, t])
  useEffect(() => {
    if (!db) {
      const refresh = () => setRecords(readDemo())
      window.addEventListener('storage', refresh)
      return () => window.removeEventListener('storage', refresh)
    }
    snapshot.current = null
    setRecords([])
    setReady(false)
    setMembers([])
  }, [user])
  useEffect(() => {
    if (!db || !user) return
    void sync()
    const onFocus = () => {
      if (!document.hidden && Date.now() - lastSync.current > 60000) void sync()
    }
    const timer = setInterval(onFocus, 300000)
    document.addEventListener('visibilitychange', onFocus)
    const channel = db
      .channel('workspace:' + user)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, () => void sync())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, (p) => {
        if (current.current === user && p.new && 'id' in p.new)
          setRecords((old) => merge(old, [p.new as Item]))
      })
      .subscribe()
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onFocus)
      void db?.removeChannel(channel)
    }
  }, [user, sync])
  async function setAvatar(avatar: string | null) {
    if (!user) return
    if (db) {
      const result = await db.from('members').update({ avatar }).eq('id', user)
      if (result.error) throw result.error
    } else if (avatar) localStorage.setItem('avatar:' + user, avatar)
    else localStorage.removeItem('avatar:' + user)
    setMembers((old) => old.map((m) => (m.id === user ? { ...m, avatar } : m)))
  }
  return { members, me, records, setRecords, user, ready, error, sync, setAvatar }
}
export type Connection = ReturnType<typeof useConnection>
export type Panel =
  | (Edit & { onSaved?: (id: string) => void })
  | { kind: 'settings' | 'members' | 'search' | 'timer' | 'inbox' | 'new' }
function useWorkspace(c: Connection) {
  const { t } = useI(),
    me = c.me!,
    admin = me.role === 'admin'
  const [panels, setPanels] = useState<(Panel & { panelId: number; closing: boolean })[]>([]),
    [message, setMessage] = useState('')
  const panelRef = useRef(panels)
  const panelSequence = useRef(0)
  const panelTimers = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => () => panelTimers.current.forEach(clearTimeout), [])
  useEffect(() => {
    if (message) {
      const id = setTimeout(() => setMessage(''), 3200)
      return () => clearTimeout(id)
    }
  }, [message])
  const all = c.records
    .filter((r) => !r.deleted)
    .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))
  function list<K extends Kind>(kind: K) {
    return all.filter((r) => r.kind === kind) as Item<K>[]
  }
  const name = (id?: string | null) =>
    c.members.find((m) => m.id === id)?.name ?? t('Former member', '原成员')
  const author = (row: Item) => (row.author ? name(row.author) : row.legacy_name || t('Imported', '已导入'))
  const canEdit = (row: Item) => admin || row.author === me.id || ['note', 'task', 'pit'].includes(row.kind)
  async function save<K extends Kind>(kind: K, data: Models[K], row?: Item<K>, deleted = false) {
    const conflict = t('This record changed. Reopen it before saving.', '记录已被修改，请重新打开后保存。')
    let item: Item
    if (db) {
      const query = row
        ? db.from('records').update({ data, deleted }).eq('id', row.id).eq('version', row.version)
        : db.from('records').insert({ kind, data })
      const result = await query.select().maybeSingle()
      if (result.error)
        throw Error(
          result.error.code === '23505'
            ? t('An entry already exists. Edit it instead.', '记录已存在，请编辑原记录。')
            : result.error.message,
        )
      if (!result.data) throw Error(conflict)
      item = result.data as Item
    } else {
      const rows = readDemo(),
        now = new Date().toISOString()
      if (row && rows.find((r) => r.id === row.id)?.version !== row.version) throw Error(conflict)
      if (rows.some((r) => !r.deleted && r.id !== row?.id && sameIdentity(r, kind, data, me.id)))
        throw Error(t('Already exists. Edit the existing entry.', '已有记录，请编辑原记录。'))
      if (row?.kind === 'note') {
        const key = 'history:' + row.id
        localStorage.setItem(key, JSON.stringify([row, ...JSON.parse(localStorage.getItem(key) || '[]')]))
      }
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
  const close = () => {
    const target = panelRef.current.findLast((p) => !p.closing)
    if (!target) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      updatePanels(panelRef.current.filter((p) => p.panelId !== target.panelId))
      return
    }
    updatePanels(panelRef.current.map((p) => (p.panelId === target.panelId ? { ...p, closing: true } : p)))
    const timer = setTimeout(() => {
      updatePanels(panelRef.current.filter((p) => p.panelId !== target.panelId))
      panelTimers.current = panelTimers.current.filter((id) => id !== timer)
    }, 150)
    panelTimers.current.push(timer)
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
    message,
    notify: setMessage,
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
