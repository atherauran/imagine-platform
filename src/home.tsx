import { Link } from 'react-router-dom'
import { useState } from 'react'
import {
  NotebookPen,
  ListPlus,
  Timer,
  ScanLine,
  Trophy,
  CalendarDays,
  MapPin,
  ArrowUpRight,
  ChevronRight,
  Pin,
  Plus,
  StickyNote,
  Layers,
} from 'lucide-react'
import { useApp, useI } from './store'
import { Card, TaskLine, Empty, MiniChart, TabContent, Tabs, Avatar, Modal, Filter, labels } from './ui'
import { dateDelta, sortDue, summarize, type Item, type Mode } from './model'
import { useResults } from './practice'
import { eventPath, matchId, useFtc, type EventData } from './ftc'
import { eventLink } from './competitions'
import { Flag } from './Flag'
export function useActions() {
  const { open, list } = useApp(),
    { t } = useI()
  const code =
    list('event').find((r) => dateDelta(r.data.start) <= 0 && dateDelta(r.data.end) >= 0)?.data.code ||
    list('event')[0]?.data.code
  return [
    { title: t('New log entry', '新建日志'), icon: NotebookPen, action: () => open({ kind: 'log' }) },
    { title: t('Add task', '添加任务'), icon: ListPlus, action: () => open({ kind: 'task' }) },
    { title: t('Log practice', '记录训练'), icon: Timer, action: () => open({ kind: 'session' }) },
    {
      title: t('Scout match', '比赛侦察'),
      icon: ScanLine,
      action: () => open(code ? { kind: 'scout', initial: { event: code } } : { kind: 'event' }),
    },
    { title: t('New note', '新建备忘'), icon: StickyNote, action: () => open({ kind: 'note' }) },
    { title: t('Robot setup', '机器人配置'), icon: Layers, action: () => open({ kind: 'setup' }) },
  ]
}
export function useReminders() {
  const { list, me, admin, members } = useApp()
  const tasks = list('task')
    .filter((r) => r.data.people.includes(me.id) && r.data.status !== 'done')
    .sort(sortDue)
  const notes = list('note').filter((r) => r.data.pinned)
  const requests = admin ? members.filter((m) => m.status === 'pending').length : 0
  return { tasks, notes, requests }
}
function Calendar() {
  const { list, open } = useApp(),
    { t, date, time } = useI()
  const next = list('event')
    .map((r) => r.data)
    .filter((e) => e.start && dateDelta(e.end || e.start) >= 0)
    .sort((a, b) => a.start.localeCompare(b.start))[0]
  const days = next ? dateDelta(next.start) : 0
  const path = next && days <= 0 && eventPath(next.code)
  const { data } = useFtc<EventData>(path || '')
  const match = data?.matches.find((m) => !m.hasBeenPlayed && m.teams.some((r) => r.teamNumber === 19682))
  const inner = (
    <>
      <Flag />
      <div className="eventcopy">
        <div className="row">
          <Trophy />
          {next ? t('Next competition', '下一场比赛') : t('Team calendar', '团队赛历')}
        </div>
        <h2>{next?.title || t('Add a competition', '添加比赛')}</h2>
        {next ? (
          <div className="row">
            <CalendarDays />
            {date(next.start, true)}
            {next.city && (
              <>
                <MapPin />
                {next.city}
              </>
            )}
            {match && (
              <b>
                {matchId(match)} {time(match.scheduledStartTime)}
              </b>
            )}
          </div>
        ) : (
          <div className="row">
            <Plus />
            {t('Add event', '添加赛事')}
          </div>
        )}
      </div>
      {next && (
        <div className="countdown">
          <strong>{days > 0 ? days : t('Go!', '冲！')}</strong>
          <span>
            {days > 0
              ? days === 1
                ? t('day left', '天后')
                : t('days left', '天后')
              : t('Event day', '比赛日')}
          </span>
        </div>
      )}
      <ArrowUpRight className="upright" />
    </>
  )
  return next ? (
    <Link to={eventLink(next.code, '19682')} className="hero">
      {inner}
    </Link>
  ) : (
    <button className="hero" onClick={() => open({ kind: 'event' })}>
      {inner}
    </button>
  )
}
function Snapshot() {
  const { results } = useResults(),
    { t, date } = useI()
  const [mode, set] = useState<Mode>('teleop')
  const recent = results.filter((r) => r.s.data.mode === mode).slice(-12)
  const auto = mode === 'auto',
    m = summarize(
      recent.map((r) => r.r.data),
      mode,
    )
  return (
    <Card
      title={t('Practice trends', '训练趋势')}
      actions={
        <Tabs
          small
          items={[
            ['teleop', 'TeleOp'],
            ['auto', 'Auto'],
          ]}
          active={mode}
          change={(v) => set(v as Mode)}
        />
      }
    >
      <TabContent active={mode}>
        {recent.length > 0 && (
          <Link to="/practice" className="stats">
            <strong>{auto ? +m.avg.toFixed(1) + '%' : m.avg.toFixed(1)}</strong>
            {auto ? t('success rate', '成功率') : t('avg tips per run', '平均翻转次数')}
            <span>
              {m.n} {auto ? t('attempts', '次尝试') : t('runs', '轮')}
            </span>
          </Link>
        )}
        <MiniChart values={m.values} percent={auto} labels={recent.map(({ s }) => date(s.data.date))} />
      </TabContent>
    </Card>
  )
}
export function useDescription() {
  const { list } = useApp(),
    { t } = useI()
  return (r: Item) => {
    if ('title' in r.data) return r.data.title
    if (r.kind === 'result') {
      const s = list('session').find((s) => s.id === r.data.session)
      return s?.data.mode === 'auto'
        ? 'Auto　' + r.data.success + ' / ' + r.data.attempts
        : 'TeleOp　' + r.data.tips + t(r.data.tips === 1 ? ' hive tip' : ' hive tips', ' 次翻转')
    }
    if (r.kind === 'session') return r.data.mode === 'auto' ? 'Auto' : 'TeleOp'
    if (r.kind === 'scout') return r.data.match + '　' + r.data.team
    if (r.kind === 'pit') return 'Pit　' + r.data.team
    return ''
  }
}
function ActivityList() {
  const { all, author, edit, name } = useApp(),
    { t, date } = useI(),
    describe = useDescription()
  const actions = {
    log: t('logged a change', '记录了改动'),
    task: t('updated a task', '更新了任务'),
    note: t('shared a note', '分享了备忘'),
    scout: t('scouted a match', '记录了比赛'),
    pit: t('updated a pit profile', '更新了档案'),
    result: t('logged practice', '记录了训练'),
    event: t('added an event', '添加了赛事'),
    setup: t('added a setup', '添加了配置'),
    routine: t('added a routine', '添加了路线'),
    session: '',
  }
  const rows = all.filter((r) => r.kind !== 'session').slice(0, 6)
  return (
    <Card title={t('Recent activity', '最近动态')}>
      {rows.map((r) => {
        const n = r.editor ? name(r.editor) : author(r),
          mins = Math.max(0, Math.floor((Date.now() - Date.parse(r.updated)) / 60000))
        return (
          <button key={r.id} className="plain activity" onClick={() => edit(r)}>
            <Avatar name={n} id={r.editor} />
            <span className="hit">
              <span>
                {n} <span className="muted">{actions[r.kind]}</span>
              </span>
              <small>{describe(r)}</small>
            </span>
            <small>
              {mins < 1
                ? t('now', '刚刚')
                : mins < 60
                  ? mins + t('m ago', '分钟前')
                  : mins < 1440
                    ? Math.floor(mins / 60) + t('h ago', '小时前')
                    : date(r.updated)}
            </small>
          </button>
        )
      })}
      {!rows.length && <Empty>{t('No recent activity.', '暂无动态。')}</Empty>}
    </Card>
  )
}
export function Home() {
  const { me, edit, open } = useApp(),
    { t, lang } = useI(),
    { tasks, notes } = useReminders(),
    actions = useActions()
  const weekday = new Date().toLocaleDateString(lang, { weekday: 'long', month: 'long', day: 'numeric' })
  return (
    <>
      <div className="welcome">
        <div>
          <h1>
            {'Hey, '}
            {me.name}!{' '}
            <svg width="45" height="34" viewBox="0 0 45 34" aria-hidden="true">
              <g transform="rotate(9 22 17)" fill="white" stroke="#101a31" strokeWidth="2">
                <ellipse rx="9" ry="14" cx="12" cy="18" />
                <ellipse rx="9" ry="14" cx="31" cy="16" />
                <ellipse rx="4" ry="7" cx="15" cy="20" fill="#101a31" />
                <ellipse rx="4" ry="7" cx="34" cy="18" fill="#101a31" />
              </g>
            </svg>
          </h1>
          <span className="muted">{weekday}</span>
        </div>
        <div className="quick">
          {actions.slice(0, 4).map(({ title, icon: Icon, action }) => (
            <button key={title} onClick={action}>
              <Icon />
              {title}
            </button>
          ))}
        </div>
      </div>
      <Calendar />
      <div className="dashboard">
        <div className="stack">
          <Card
            title={
              <>
                {t('My tasks', '我的任务')} <span className="count">{tasks.length}</span>
              </>
            }
            actions={
              <Link className="link" to="/tasks">
                {t('View all', '全部任务')}
                <ChevronRight />
              </Link>
            }
          >
            {tasks.slice(0, 5).map((row) => (
              <TaskLine row={row} compact key={row.id} />
            ))}
            {!tasks.length && (
              <Empty>
                <button onClick={() => open({ kind: 'task', initial: { people: [me.id] } })}>
                  <Plus />
                  {t('Add a task', '添加任务')}
                </button>
              </Empty>
            )}
          </Card>
          <Snapshot />
        </div>
        <div className="stack">
          {!!notes.length && (
            <Card
              className="pinboard"
              title={t('Announcements', '公告')}
              actions={
                <Link className="link" to="/tasks?view=notes">
                  {t('All notes', '全部备忘')}
                  <ChevronRight />
                </Link>
              }
            >
              {notes.slice(0, 2).map((r) => (
                <button className="plain announcement" key={r.id} onClick={() => edit(r)}>
                  <h3>
                    <Pin /> {r.data.title}
                  </h3>
                  <p>{r.data.notes}</p>
                </button>
              ))}
            </Card>
          )}
          <ActivityList />
        </div>
      </div>
    </>
  )
}
export function Utility({ kind }: { kind: 'new' | 'inbox' | 'search' }) {
  const { open, edit, all, close, author } = useApp(),
    { t } = useI(),
    { tasks, notes, requests } = useReminders(),
    actions = useActions(),
    describe = useDescription(),
    [q, query] = useState('')
  if (kind === 'new')
    return (
      <Modal title={t('Create', '新建')}>
        {actions.map(({ title, icon: Icon, action }) => (
          <button
            className="plain line"
            key={title}
            onClick={() => {
              close()
              action()
            }}
          >
            <Icon />
            {title}
          </button>
        ))}
      </Modal>
    )
  if (kind === 'inbox')
    return (
      <Modal title={t('Reminders', '提醒')}>
        {requests > 0 && (
          <button className="line link" onClick={() => open({ kind: 'members' })}>
            {t('Pending approvals', '待审核')} ({requests})
          </button>
        )}
        {notes.map((r) => (
          <button className="line plain" key={r.id} onClick={() => edit(r)}>
            <Pin />
            {r.data.title}
          </button>
        ))}
        {tasks.map((row) => (
          <TaskLine row={row} compact key={row.id} />
        ))}
        {!tasks.length && !notes.length && !requests && <Empty>{t('No reminders', '暂无提醒')}</Empty>}
      </Modal>
    )
  const results = all
    .filter((r) =>
      [
        describe(r),
        author(r),
        labels(t)[r.kind],
        ...Object.values(r.data).filter((v) => typeof v === 'string'),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q.toLowerCase()),
    )
    .slice(0, 30)
  return (
    <Modal title={t('Search workspace', '搜索工作区')}>
      <div className="body">
        <Filter value={q} change={query} hint={t('Search team records…', '搜索团队记录…')} />
      </div>
      {results.map((r) => (
        <button className="plain line" key={r.id} onClick={() => edit(r)}>
          <span className="tag">{labels(t)[r.kind]}</span>
          {describe(r)}
        </button>
      ))}
      {!results.length && <Empty>{t('Nothing found', '未找到结果')}</Empty>}
    </Modal>
  )
}
