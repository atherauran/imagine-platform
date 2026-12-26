import {
  cloneElement,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type AnimationEventHandler,
  type ReactNode,
  type ReactElement,
} from 'react'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  CalendarDays,
  ChevronRight,
  Circle,
  CircleDot,
  Minus,
  Plus,
  Search,
  X,
  Ban,
} from 'lucide-react'
import { useApp, useI } from './store'
import { dateDelta, today, type Item, type Status, type Kind } from './model'
export function labels(t: (a: string, b: string) => string): Record<Kind, string> {
  return {
    task: t('Task', '任务'),
    log: t('Log entry', '工程日志'),
    note: t('Note', '备忘'),
    session: t('Practice session', '训练场次'),
    routine: t('Auto routine', '自动路线'),
    setup: t('Robot setup', '机器人配置'),
    result: t('Result', '成绩'),
    scout: t('Match observation', '比赛记录'),
    pit: t('Pit profile', 'Pit区档案'),
    event: t('Event', '赛事'),
  }
}
export function Page({
  title,
  children,
  actions,
}: {
  title: string
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <>
      <div className="heading">
        <h1>{title}</h1>
        <div className="row">{actions}</div>
      </div>
      {children}
    </>
  )
}
export function Card({
  title,
  actions,
  children,
  className = '',
}: {
  title?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={'card ' + className}>
      {(title || actions) && (
        <header>
          <h2>{title}</h2>
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}
export const PanelClosing = createContext<{
  closing: boolean
  onAnimationEnd?: AnimationEventHandler<HTMLDialogElement>
}>({ closing: false })

export function Modal({
  title,
  children,
  wide = false,
  onClose,
}: {
  title: ReactNode
  children: ReactNode
  wide?: boolean
  onClose?: () => void
}) {
  const { close } = useApp(),
    { t } = useI()
  const ref = useRef<HTMLDialogElement>(null)
  const { closing, onAnimationEnd } = useContext(PanelClosing)
  const [localClosing, setLocalClosing] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  function dismiss() {
    if (closing || localClosing) return
    if (!onClose) return close()
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return onClose()
    setLocalClosing(true)
    timer.current = setTimeout(onClose, 1000)
  }
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={[wide && 'wide', (closing || localClosing) && 'is-closing'].filter(Boolean).join(' ')}
      inert={closing || localClosing}
      onAnimationEnd={(event) => {
        if (localClosing && event.target === event.currentTarget && event.animationName === 'dialog-out') {
          clearTimeout(timer.current)
          onClose?.()
        } else onAnimationEnd?.(event)
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss()
      }}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="icon" aria-label={t('Close', '关闭')} onClick={dismiss}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  )
}
export function Field({ label, children }: { label: ReactNode; children: ReactElement<{ id?: string }> }) {
  const generatedId = useId()
  const id = children.props.id ?? generatedId
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id })}
    </div>
  )
}
function usePicker() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const dismiss = (e: PointerEvent) => {
      const target = e.target
      if (!(target instanceof Element) || ref.current?.contains(target)) return
      const label = target.closest('label')
      if (label?.control && ref.current?.contains(label.control)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss, true)
    return () => document.removeEventListener('pointerdown', dismiss, true)
  }, [open])
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Escape' || !open) return
    e.preventDefault()
    e.stopPropagation()
    setOpen(false)
    ref.current?.querySelector<HTMLButtonElement>('.picker-trigger')?.focus({ preventScroll: true })
  }
  function select(event: React.MouseEvent<HTMLButtonElement>) {
    // Keep keyboard focus on the trigger when the selected option is removed.
    event.preventDefault()
    if (event.detail === 0)
      ref.current?.querySelector<HTMLButtonElement>('.picker-trigger')?.focus({ preventScroll: true })
    setOpen(false)
  }
  return { open, setOpen, ref, onKeyDown, select }
}

export function Pick({
  id,
  value,
  options,
  change,
  placeholder,
  required = false,
  label,
}: {
  id?: string
  value: string
  options: (string | [string, string])[]
  change: (s: string) => void
  placeholder?: string
  required?: boolean
  label?: string
}) {
  const { open, setOpen, ref, onKeyDown, select } = usePicker()
  const entries: [string, string][] = [
    ...(placeholder ? [['', placeholder] as [string, string]] : []),
    ...options.map((o): [string, string] => (typeof o === 'string' ? [o, o] : o)),
  ]
  return (
    <div className="picker" ref={ref} onKeyDown={onKeyDown}>
      <button
        type="button"
        id={id}
        className="picker-trigger"
        aria-label={label ? label + ': ' + (entries.find(([v]) => v === value)?.[1] || value) : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <span>{entries.find(([v]) => v === value)?.[1] || placeholder || value}</span>
        <ChevronDown />
      </button>
      {required && (
        <input
          className="validation-input"
          tabIndex={-1}
          value={value}
          required
          onChange={() => {}}
          onInvalid={() => ref.current?.querySelector<HTMLButtonElement>('button')?.focus()}
          aria-hidden="true"
        />
      )}
      {open && (
        <div className="picker-menu" role="listbox" aria-label={label || placeholder}>
          {entries.map(([v, l]) => (
            <button
              type="button"
              role="option"
              aria-selected={v === value}
              key={v}
              onClick={(e) => {
                select(e)
                change(v)
              }}
            >
              {l}
              {v === value && <Check />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
export function DatePicker({
  id,
  value,
  change,
  required = false,
  min,
  label,
}: {
  id?: string
  value: string
  change: (v: string) => void
  required?: boolean
  min?: string
  label: string
}) {
  const { lang, t } = useI()
  const { open, setOpen, ref, onKeyDown, select } = usePicker()
  const calendar = useRef<HTMLDivElement>(null)
  const [month, setMonth] = useState(() => {
    const d = value ? new Date(value + 'T12:00:00') : new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()

  useLayoutEffect(() => {
    if (!open) return
    const anchor = ref.current!
    const popup = calendar.current!
    if (!popup.matches(':popover-open')) popup.showPopover()

    function position() {
      const { left, top, bottom } = anchor.getBoundingClientRect()
      const { offsetWidth: width, offsetHeight: height } = popup
      const inset = 8
      const gap = 5
      const below = window.innerHeight - bottom - gap - inset
      const above = top - gap - inset
      const y = height > below && above > below ? top - gap - height : bottom + gap
      popup.style.left = Math.max(inset, Math.min(left, window.innerWidth - width - inset)) + 'px'
      popup.style.top = Math.max(inset, Math.min(y, window.innerHeight - height - inset)) + 'px'
    }

    position()
    const observer = new ResizeObserver(position)
    observer.observe(popup)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      if (popup.matches(':popover-open')) popup.hidePopover()
      observer.disconnect()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [open, ref])

  return (
    <div className="picker date-picker" ref={ref} onKeyDown={onKeyDown}>
      <button
        type="button"
        id={id}
        className="picker-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <span>
          {value
            ? new Date(value + 'T12:00:00').toLocaleDateString(lang, {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
              })
            : t('Select date', '选择日期')}
        </span>
        <CalendarDays />
      </button>
      {required && (
        <input
          className="validation-input"
          tabIndex={-1}
          value={value}
          required
          onChange={() => {}}
          onInvalid={() => ref.current?.querySelector<HTMLButtonElement>('button')?.focus()}
          aria-hidden="true"
        />
      )}
      {open && (
        <div
          ref={calendar}
          popover="manual"
          className="picker-menu calendar"
          role="dialog"
          aria-label={label}
        >
          <div className="calendar-head">
            <button
              type="button"
              className="icon"
              aria-label={t('Previous month', '上个月')}
              onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
            >
              <ChevronLeft />
            </button>
            <strong>{month.toLocaleDateString(lang, { month: 'long', year: 'numeric' })}</strong>
            <button
              type="button"
              className="icon"
              aria-label={t('Next month', '下个月')}
              onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
            >
              <ChevronRight />
            </button>
          </div>
          <div className="calendar-grid">
            {Array.from({ length: 7 }, (_, i) => (
              <small key={i}>{new Date(2023, 0, 1 + i).toLocaleDateString(lang, { weekday: 'short' })}</small>
            ))}
            {Array.from({ length: month.getDay() }, (_, i) => (
              <span key={'blank' + i} />
            ))}
            {Array.from({ length: days }, (_, i) => {
              const v = today(new Date(month.getFullYear(), month.getMonth(), i + 1))
              return (
                <button
                  type="button"
                  key={v}
                  disabled={!!min && v < min}
                  aria-pressed={v === value}
                  onClick={(e) => {
                    select(e)
                    change(v)
                  }}
                >
                  {i + 1}
                </button>
              )
            })}
          </div>
          {!required && value && (
            <button
              type="button"
              className="calendar-clear"
              onClick={(e) => {
                select(e)
                change('')
              }}
            >
              {t('Clear date', '清除日期')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
export function Multi({
  value,
  options,
  change,
  selectAll = false,
}: {
  value: string[]
  options: [string, string][]
  change: (s: string[]) => void
  selectAll?: boolean
}) {
  const { t } = useI()
  const ids = options.map(([id]) => id)
  const everyone = ids.length > 0 && ids.every((id) => value.includes(id))
  return (
    <div className="row">
      {selectAll && ids.length > 0 && (
        <button
          type="button"
          className="chip"
          aria-pressed={everyone}
          onClick={() =>
            change(everyone ? value.filter((id) => !ids.includes(id)) : [...new Set([...value, ...ids])])
          }
        >
          {everyone && <Check />}
          {t('Everyone', '所有人')}
        </button>
      )}
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          className="chip"
          aria-pressed={value.includes(id)}
          onClick={() => change(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])}
        >
          {value.includes(id) && <Check />}
          {label}
        </button>
      ))}
    </div>
  )
}
export function useTabIndicator<T extends HTMLElement>(active: string, itemCount: number) {
  const ref = useRef<T>(null)
  const previousActive = useRef(active)
  const [indicator, setIndicator] = useState({ left: 0, width: 0, animate: false })
  useLayoutEffect(() => {
    const container = ref.current!
    const changed = previousActive.current !== active
    previousActive.current = active
    const update = (animate = false) => {
      const selected = container.querySelector<HTMLElement>('[aria-pressed="true"], [aria-current="page"]')
      if (!selected || !selected.offsetWidth) return
      const left = selected.offsetLeft,
        width = selected.offsetWidth
      setIndicator((old) =>
        old.left === left && old.width === width ? old : { left, width, animate: animate && old.width > 0 },
      )
    }
    update(changed)
    const observer = new ResizeObserver(() => update())
    observer.observe(container)
    container.querySelectorAll('button, a').forEach((item) => observer.observe(item))
    return () => observer.disconnect()
  }, [active, itemCount])
  return {
    ref,
    marker: (
      <span
        className="tab-indicator"
        data-ready={indicator.animate || undefined}
        aria-hidden="true"
        style={{ left: indicator.left, width: indicator.width }}
      />
    ),
  }
}

export function Tabs<T extends string>({
  items,
  active,
  change,
  small = false,
}: {
  items: [T, string][]
  active: string
  change: (s: T) => void
  small?: boolean
}) {
  const { ref, marker } = useTabIndicator<HTMLDivElement>(active, items.length)
  return (
    <div className={small ? 'switch' : 'tabs'} ref={ref}>
      {marker}
      {items.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={id === active} onClick={() => change(id)}>
          {label}
        </button>
      ))}
    </div>
  )
}
export function TabContent({ active, children }: { active: string; children: ReactNode }) {
  return (
    <div key={active} className="tab-content">
      {children}
    </div>
  )
}
export function Filter({
  value,
  change,
  hint,
}: {
  value: string
  change: (s: string) => void
  hint: string
}) {
  return (
    <label className="filter">
      <Search />
      <input
        type="search"
        value={value}
        placeholder={hint}
        aria-label={hint}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  )
}
export function Step({
  label,
  value,
  change,
  min = 0,
  max = 999,
}: {
  label: string
  value: number
  change: (n: number) => void
  min?: number
  max?: number
}) {
  return (
    <div className="between step">
      <span>{label}</span>
      <div className="row">
        <button
          type="button"
          aria-label={label + ' −'}
          disabled={Number.isNaN(value) || value <= min}
          onClick={() => change(value - 1)}
        >
          <Minus />
        </button>
        <input
          aria-label={label}
          type="number"
          inputMode="numeric"
          value={Number.isNaN(value) ? '' : value}
          min={min}
          max={max}
          required
          onFocus={(e) => e.target.select()}
          onChange={(e) => change(e.target.valueAsNumber)}
        />
        <button
          type="button"
          aria-label={label + ' +'}
          disabled={value >= max}
          onClick={() => change((value || 0) + 1)}
        >
          <Plus />
        </button>
      </div>
    </div>
  )
}
export function Avatar({ name, id }: { name: string; id?: string | null }) {
  const { members } = useApp()
  const member = id ? members.find((m) => m.id === id) : members.find((m) => m.name === name)
  return (
    <span title={name} className={'avatar c' + (name.charCodeAt(0) % 5)}>
      {member?.avatar ? <img src={member.avatar} alt="" /> : name.slice(0, 1).toUpperCase()}
    </span>
  )
}
export function statusLabels(t: (a: string, b: string) => string) {
  return {
    todo: t('To do', '待办'),
    doing: t('In progress', '进行中'),
    blocked: t('Blocked', '受阻'),
    done: t('Done', '已完成'),
  }
}
export function TaskLine({ row, compact = false }: { row: Item<'task'>; compact?: boolean }) {
  const { name, save, edit } = useApp(),
    { t, date } = useI(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const d = row.data,
    diff = dateDelta(d.due),
    done = d.status === 'done'
  const icons = { todo: Circle, doing: CircleDot, blocked: Ban, done: Check },
    Icon = icons[d.status]
  async function toggle() {
    setBusy(true)
    setError('')
    try {
      await save('task', { ...d, status: done ? 'todo' : 'done' }, row)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div
        className={'taskline ' + d.status + (compact ? '' : ' detailed')}
        onClick={(e) => {
          if (!(e.target as Element).closest('button')) edit(row)
        }}
      >
        <button
          className="icon"
          disabled={busy}
          aria-label={done ? t('Reopen task', '重新打开') : t('Complete task', '完成任务')}
          onClick={toggle}
        >
          <Icon />
        </button>
        <button className="plain hit" onClick={() => edit(row)}>
          {d.title}
        </button>
        <div className="task-meta">
          {!compact && <span className={'tag ' + d.status}>{statusLabels(t)[d.status as Status]}</span>}
          <span className={'due ' + (!done && diff <= 0 ? 'soon' : '')}>
            {diff === 0 ? t('Today', '今天') : diff === 1 ? t('Tomorrow', '明天') : date(d.due)}
          </span>
          {!compact && d.people.length > 0 && (
            <span className="avatars" title={d.people.map((p) => name(p)).join(', ')}>
              {d.people.slice(0, 3).map((p) => (
                <Avatar key={p} id={p} name={name(p)} />
              ))}
              {d.people.length > 3 && <span className="avatar-count">+{d.people.length - 3}</span>}
            </span>
          )}
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
export function MiniChart({
  values,
  labels: xs,
  percent = false,
}: {
  values: number[]
  labels: string[]
  percent?: boolean
}) {
  const { t } = useI()
  const [pos, setPos] = useState(-1)
  if (!values.length) return <Empty>{t('No practice results yet.', '暂无训练成绩。')}</Empty>
  const max = percent ? 100 : Math.max(4, Math.ceil(Math.max(...values) / 4) * 4)
  const points = values.map((v, i) => [
    values.length === 1 ? 50 : (i / (values.length - 1)) * 100,
    100 - (v / max) * 100,
  ])
  const path = points.map(([x, y]) => x + ',' + y).join(' ')
  const idx = Math.min(pos, values.length - 1)
  return (
    <div
      className="chart"
      onPointerLeave={() => setPos(-1)}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        setPos(Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (values.length - 1))))
      }}
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <div className="gridline" key={i} style={{ bottom: i * 25 + '%' }}>
          <span>
            {(i * max) / 4}
            {percent ? '%' : ''}
          </span>
        </div>
      ))}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <polygon points={'0,100 ' + path + ' 100,100'} fill="currentColor" opacity=".075" />
        <polyline
          points={path}
          vectorEffect="non-scaling-stroke"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
      {points.map(([x, y], i) => (
        <div key={i}>
          {(points.length <= 28 || idx === i) && <i style={{ left: x + '%', top: y + '%' }} />}
          {(i === points.length - 1 ||
            (i % Math.ceil(points.length / 5) === 0 && i < points.length - Math.ceil(points.length / 6))) && (
            <small style={{ left: x + '%' }}>{xs[i]}</small>
          )}
        </div>
      ))}
      {idx >= 0 && (
        <b style={{ left: Math.max(15, Math.min(points[idx][0], 85)) + '%', top: points[idx][1] + '%' }}>
          {xs[idx]}　{+values[idx].toFixed(1)}
          {percent ? '%' : ''}
        </b>
      )}
    </div>
  )
}
