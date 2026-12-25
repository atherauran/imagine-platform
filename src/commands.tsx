import { useContext, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useMatch, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowUpRight,
  Bell,
  FileText,
  Search,
  Settings2,
  Timer,
  Trophy,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import { scoutUrls } from './ftc'
import { useActions, useDescription } from './home'
import { useScoutingEvent } from './scouting'
import { useApp, useI } from './store'
import { Empty, labels, PanelClosing } from './ui'

type Command = {
  id: string
  title: string
  icon: LucideIcon
  action: () => void
  keywords?: string
  detail?: string
}

export function CommandPalette({ pages }: { pages: { path: string; label: string; icon: LucideIcon }[] }) {
  const { t } = useI()
  const { all, admin, author, edit, open, close } = useApp()
  const { closing, onAnimationEnd } = useContext(PanelClosing)
  const navigate = useNavigate()
  const scoutingPage = useMatch('/scouting')
  const competitionsPage = useMatch('/competitions')
  const [params] = useSearchParams()
  const event = params.get('event')
  const team = params.get('team')
  const { code } = useScoutingEvent(event)
  const { ftcScout, controlScout } = scoutUrls(
    scoutingPage
      ? { event: code, directory: 'events' }
      : competitionsPage
        ? { event: event || '', team: team || '', directory: team && !event ? 'teams' : 'events' }
        : undefined,
  )
  const actions = useActions()
  const describe = useDescription()
  const kinds = labels(t)
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [query, search] = useState('')
  const [selection, select] = useState<string>()
  const [keyboardNavigation, setKeyboardNavigation] = useState(false)
  const listId = useId()
  const optionId = (id: string) => listId + '-' + encodeURIComponent(id)
  const term = query.trim().toLowerCase()
  const words = term.split(/\s+/)
  const matches = (text: string) => {
    const lower = text.toLowerCase()
    return words.every((word) => lower.includes(word))
  }

  const quickActions: Command[] = [
    ...actions.map((action) => ({ ...action, id: action.title, keywords: t('new add create', '新建 添加') })),
    {
      id: 'event',
      title: t('Add event', '添加赛事'),
      icon: Trophy,
      action: () => open({ kind: 'event' }),
      keywords: t('new competition calendar', '新建 比赛 赛历'),
    },
    {
      id: 'timer',
      title: t('TeleOp timer', 'TeleOp 计时器'),
      icon: Timer,
      action: () => open({ kind: 'timer' }),
    },
  ]
  const workspace: Command[] = [
    { id: 'inbox', title: t('Reminders', '提醒'), icon: Bell, action: () => open({ kind: 'inbox' }) },
    {
      id: 'settings',
      title: t('Settings', '设置'),
      icon: Settings2,
      action: () => open({ kind: 'settings' }),
    },
  ]
  if (admin)
    workspace.push({
      id: 'members',
      title: t('Team members', '团队成员'),
      icon: Users,
      action: () => open({ kind: 'members' }),
    })

  const records: Command[] = []
  if (term) {
    for (const row of all) {
      const title = describe(row)
      const detail = kinds[row.kind]
      const fields = Object.values(row.data).filter((value) => typeof value === 'string')
      if (!matches([title, detail, author(row), ...fields].join(' '))) continue
      records.push({
        id: row.id,
        title: title || detail,
        detail: title ? detail : undefined,
        icon: FileText,
        action: () => edit(row),
      })
      if (records.length === 30) break
    }
  }

  const groups = [
    { label: t('Actions', '操作'), entries: quickActions },
    {
      label: t('Pages', '页面'),
      entries: pages.map(({ path, label, icon }) => ({
        id: path,
        title: label,
        icon,
        keywords: t('go to open', '前往 打开'),
        action: () => navigate(path),
      })),
    },
    { label: t('Workspace', '工作区'), entries: workspace },
    {
      label: t('Scouting tools', '侦察工具'),
      entries: [
        { title: 'FTCScout', url: ftcScout, keywords: 'ftc scout' },
        { title: 'Control Scout', url: controlScout, keywords: 'controlscout predictions' },
      ].map(({ title, url, keywords }) => ({
        id: title,
        title,
        icon: ArrowUpRight,
        keywords: [keywords, url, t('open scouting', '打开 侦察')].join(' '),
        action: () => window.open(url, '_blank', 'noopener,noreferrer'),
      })),
    },
  ].map<{ label: string; entries: Command[] }>(({ label, entries }) => ({
    label,
    entries: entries.filter((entry) => matches([entry.title, entry.keywords].join(' '))),
  }))
  groups.push({ label: t('Records', '记录'), entries: records })

  const entries = groups.flatMap((group) => group.entries)
  const active =
    entries.find((entry) => entry.id === selection) ??
    entries.find((entry) => entry.title.toLowerCase() === term) ??
    entries[0]
  const activeId = active && optionId(active.id)

  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    input.current?.focus()
    return () => el.close()
  }, [])
  useLayoutEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
  }, [activeId, query])

  function dismiss() {
    if (!closing) close()
  }

  function run(command: Command) {
    if (closing) return
    dialog.current?.close()
    close(true)
    command.action()
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !active) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (!event.repeat) run(active)
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setKeyboardNavigation(true)
      const step = event.key === 'ArrowDown' ? 1 : -1
      const index = entries.indexOf(active)
      select(entries[(index + step + entries.length) % entries.length].id)
    }
  }

  const hint = t('Search commands and records…', '搜索命令和记录…')
  return (
    <dialog
      ref={dialog}
      className={closing ? 'command-palette is-closing' : 'command-palette'}
      inert={closing}
      onAnimationEnd={onAnimationEnd}
      aria-label={t('Command palette', '命令面板')}
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss()
      }}
    >
      <div className="command-input">
        <Search aria-hidden="true" />
        <input
          ref={input}
          role="combobox"
          aria-label={t('Search commands and records', '搜索命令和记录')}
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={activeId}
          autoComplete="off"
          placeholder={hint}
          value={query}
          onChange={(event) => {
            search(event.target.value)
            select(undefined)
          }}
          onKeyDown={onKeyDown}
        />
        <button className="icon" aria-label={t('Close', '关闭')} onClick={dismiss}>
          <X />
        </button>
      </div>
      <div
        id={listId}
        className="command-results"
        role="listbox"
        aria-label={t('Results', '结果')}
        data-keyboard={keyboardNavigation || undefined}
        onPointerMove={() => setKeyboardNavigation(false)}
      >
        {groups
          .filter((group) => group.entries.length)
          .map(({ label, entries }) => (
            <div role="group" aria-label={label} key={label}>
              <div className="command-group" aria-hidden="true">
                {label}
              </div>
              {entries.map((entry) => {
                const Icon = entry.icon
                return (
                  <button
                    type="button"
                    key={entry.id}
                    id={optionId(entry.id)}
                    role="option"
                    tabIndex={-1}
                    aria-selected={entry.id === active?.id}
                    className="command-option"
                    onClick={() => run(entry)}
                  >
                    <Icon aria-hidden="true" />
                    <span>{entry.title}</span>
                    {entry.detail && <small>{entry.detail}</small>}
                  </button>
                )
              })}
            </div>
          ))}
      </div>
      {!entries.length && (
        <div role="status">
          <Empty>{t('No commands or records found', '未找到命令或记录')}</Empty>
        </div>
      )}
      <div className="command-keys">
        <span>
          <kbd>↑</kbd> <kbd>↓</kbd> {t('Select', '选择')}
        </span>
        <span>
          <kbd>Enter</kbd> {t('Open', '打开')}
        </span>
        <span>
          <kbd>Esc</kbd> {t('Close', '关闭')}
        </span>
      </div>
    </dialog>
  )
}
