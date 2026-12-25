import { useState } from 'react'
import { Plus, Download, Pin, Copy, ChevronRight } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { useApp, useI } from './store'
import { Card, Page, Empty, TaskLine, Filter, Pick, Tabs, TabContent, statusLabels } from './ui'
import { download, sortDue } from './model'
export function Engineering() {
  const { list, open, edit, author, name, members } = useApp(),
    { t, date } = useI()
  const [q, query] = useState(''),
    [system, filter] = useState(''),
    [person, select] = useState(''),
    [tab, setTab] = useState('logs')
  const logs = list('log')
  const filtered = logs
    .filter(
      ({ data: d, author }) =>
        (!system || d.system === system) &&
        (!person || person === author || d.people.includes(person)) &&
        [d.title, d.notes, d.date, d.system, name(author), ...d.people.map(name)]
          .join(' ')
          .toLowerCase()
          .includes(q.trim().toLowerCase()),
    )
    .sort((a, b) => b.data.date.localeCompare(a.data.date))
  const setups = list('setup')
  return (
    <Page
      title={t('Engineering', '工程日志')}
      actions={
        <>
          {tab === 'logs' && (
            <button
              disabled={!filtered.length}
              onClick={() =>
                download(
                  'engineering',
                  filtered.map((r) => ({
                    ...r.data,
                    author: author(r),
                    people: r.data.people.map(name),
                    task: list('task').find((v) => v.id === r.data.task)?.data.title,
                    setups: setups.filter((s) => s.data.logs.includes(r.id)).map((s) => s.data.title),
                  })),
                )
              }
            >
              <Download />
              CSV
            </button>
          )}
          <button
            className="primary"
            onClick={() => open(tab === 'logs' ? { kind: 'log' } : { kind: 'setup' })}
          >
            <Plus />
            {tab === 'logs' ? t('New entry', '新建日志') : t('New setup', '新建配置')}
          </button>
        </>
      }
    >
      <Tabs
        active={tab}
        change={setTab}
        items={[
          ['logs', t('Logbook', '日志')],
          ['setups', t('Robot setups', '机器人配置')],
        ]}
      />
      <TabContent active={tab}>
        {tab === 'logs' ? (
          <>
            <div className="tools">
              <Filter value={q} change={query} hint={t('Search entries…', '搜索日志…')} />
              <Pick
                value={system}
                change={filter}
                options={[...new Set(logs.map((r) => r.data.system))]}
                placeholder={t('All subsystems', '所有子系统')}
              />
              <Pick
                value={person}
                change={select}
                options={members.filter((m) => m.status === 'active').map((m) => [m.id, m.name])}
                placeholder={t('All contributors', '所有成员')}
              />
            </div>
            <Card>
              <div className="scroll">
                <table className="logs">
                  <thead>
                    <tr>
                      <th>{t('Date', '日期')}</th>
                      <th>{t('Entry', '内容')}</th>
                      <th>{t('Subsystem', '子系统')}</th>
                      <th>{t('Contributors', '参与者')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((r) => (
                      <tr key={r.id} onClick={() => edit(r)}>
                        <td>{date(r.data.date, true)}</td>
                        <td>
                          <button className="plain">{r.data.title}</button>
                          <small>{r.data.notes}</small>
                        </td>
                        <td>
                          <span className="tag">{r.data.system}</span>
                        </td>
                        <td>{[author(r), ...r.data.people.map(name)].join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!filtered.length && <Empty>{t('No entries found.', '暂无日志。')}</Empty>}
            </Card>
          </>
        ) : (
          <Card>
            {setups.map((s) => (
              <div className="line between" key={s.id}>
                <button className="plain hit" onClick={() => edit(s)}>
                  {s.data.title}
                  <small className="setup-meta">
                    <span>
                      {s.data.logs.length} {t(s.data.logs.length === 1 ? 'change' : 'changes', '项改动')}
                    </span>
                    <span>{date(s.created)}</span>
                  </small>
                </button>
                <button onClick={() => open({ kind: 'setup', initial: { base: s.id } })}>
                  <Copy />
                  {t('New version', '新版本')}
                </button>
              </div>
            ))}
            {!setups.length && <Empty>{t('No setups yet.', '暂无配置。')}</Empty>}
          </Card>
        )}
      </TabContent>
    </Page>
  )
}
export function Tasks() {
  const { list, me, open, edit, author, members } = useApp(),
    { t, date } = useI()
  const [params, setParams] = useSearchParams(),
    tab = params.get('view') === 'notes' ? 'notes' : 'tasks'
  const [q, query] = useState(''),
    [status, filter] = useState('open'),
    [person, select] = useState('')
  const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase())
  const tasks = list('task')
    .filter(
      ({ data: d }) =>
        match(d.title + ' ' + d.notes) &&
        (!person || d.people.includes(person)) &&
        (!status || (status === 'open' ? d.status !== 'done' : d.status === status)),
    )
    .sort(sortDue)
  const notes = list('note')
    .filter(({ data: d }) => match(d.title + ' ' + d.notes))
    .sort((a, b) => +b.data.pinned - +a.data.pinned)
  return (
    <Page
      title={t('Tasks & Notes', '任务与备忘')}
      actions={
        <button
          className="primary"
          onClick={() => open(tab === 'tasks' ? { kind: 'task' } : { kind: 'note' })}
        >
          <Plus />
          {tab === 'tasks' ? t('New task', '新建任务') : t('New note', '新建备忘')}
        </button>
      }
    >
      <Tabs
        active={tab}
        change={(view) => {
          query('')
          setParams({ view })
        }}
        items={[
          ['tasks', t('Tasks', '任务')],
          ['notes', t('Notes & announcements', '备忘与公告')],
        ]}
      />
      <TabContent active={tab}>
        <div className="tools">
          <Filter value={q} change={query} hint={t('Search…', '搜索…')} />
          {tab === 'tasks' && (
            <>
              <Pick
                placeholder={t('All statuses', '全部状态')}
                options={[
                  ['open', t('Open tasks', '未完成')],
                  ...(Object.entries(statusLabels(t)) as [string, string][]),
                ]}
                value={status}
                change={filter}
              />
              <Pick
                value={person}
                change={select}
                placeholder={t('All assignees', '所有负责人')}
                options={members
                  .filter((m) => m.status === 'active')
                  .map((m) => [m.id, m.id === me.id ? t('Assigned to me', '分配给我') : m.name])}
              />
            </>
          )}
        </div>
        {tab === 'tasks' ? (
          <Card>
            {tasks.map((row) => (
              <TaskLine key={row.id} row={row} />
            ))}
            {!tasks.length && <Empty>{t('No matching tasks.', '暂无匹配的任务。')}</Empty>}
          </Card>
        ) : (
          <Card>
            {notes.map((r) => (
              <button key={r.id} className="line plain between" onClick={() => edit(r)}>
                <div className="hit">
                  <h3>
                    {r.data.pinned && <Pin />} {r.data.title}
                  </h3>
                  <p>{r.data.notes}</p>
                  <small>
                    {author(r)}　{date(r.updated)}
                  </small>
                </div>
                <ChevronRight />
              </button>
            ))}
            {!notes.length && <Empty>{t('No notes yet.', '暂无备忘。')}</Empty>}
          </Card>
        )}
      </TabContent>
    </Page>
  )
}
