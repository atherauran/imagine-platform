import { useEffect, useState, type FormEvent } from 'react'
import { request } from './api'
import { History, Trash2, Plus } from 'lucide-react'
import { useApp, useI, isDemo } from './store'
import { Field, Modal, Multi, Pick, DatePicker, Step, Tabs, labels, statusLabels } from './ui'
import { fresh, normalize, systems, type Edit, type Item, type Models, type Kind } from './model'
import { PitFields, ScoutFields } from './observations'
export type Setter<K extends Kind> = (part: Partial<Models[K]>) => void
function HistoryList({ row }: { row: Item<'note'> }) {
  const [rows, set] = useState<Item<'note'>[]>([]),
    { name } = useApp(),
    { t, date, time } = useI()
  useEffect(() => {
    let live = true
    if (isDemo) set(JSON.parse(localStorage.getItem('history:' + row.id) || '[]'))
    else
      void request<Item<'note'>[]>('/history/' + row.id)
        .then((history) => {
          if (live) set(history)
        })
        .catch(() => {
          if (live) set([])
        })
    return () => {
      live = false
    }
  }, [row.id])
  return (
    <details>
      <summary>
        <History /> {t('Revision history', '历史版本')}
      </summary>
      {rows.map((r) => (
        <article key={r.version}>
          <small>
            {date(r.updated)} {time(r.updated)}　{name(r.editor)}
          </small>
          <h3>{r.data.title}</h3>
          <p>{r.data.notes}</p>
        </article>
      ))}
    </details>
  )
}
export function Editor({ spec }: { spec: Edit & { onSaved?: (id: string) => void } }) {
  const { t, date } = useI(),
    { list, edit, me, members, save, close, open, author, canEdit, admin, notify } = useApp()
  const { row, kind } = spec
  const draft =
    'draft:' +
    me.id +
    ':' +
    kind +
    ':' +
    (row ? row.id + '-' + row.version : JSON.stringify(spec.initial ?? {}))
  const [data, set] = useState(
    () =>
      JSON.parse(sessionStorage.getItem(draft) || 'null') ?? row?.data ?? { ...fresh(kind), ...spec.initial },
  )
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const readonly = !!row && !canEdit(row)
  function update(part: object) {
    const next = { ...data, ...part }
    set(next)
    sessionStorage.setItem(draft, JSON.stringify(next))
  }
  function discard() {
    sessionStorage.removeItem(draft)
    close()
  }
  async function submit(e: FormEvent, again = false, deleted = false) {
    e.preventDefault()
    if (readonly || busy) return
    setBusy(true)
    setError('')
    try {
      const d = { ...(deleted && row ? row.data : data) }
      for (const k of ['title', 'goal', 'team', 'code', 'match'])
        if (k in d) {
          d[k] = d[k].trim()
          if (!d[k]) throw Error(t('Fill in required fields.', '请填写必填项。'))
        }
      if (kind === 'scout') d.match = normalize(d.match)
      if (kind === 'event') {
        d.code = d.code.toUpperCase()
        if (!d.end) d.end = d.start
        if (d.end < d.start) throw Error(t('Check event dates.', '请检查赛事日期。'))
      }
      if (kind === 'session' && d.mode === 'teleop') d.routine = ''
      if (
        kind === 'result' &&
        (!Number.isInteger(d.attempts) ||
          !Number.isInteger(d.success) ||
          !Number.isInteger(d.tips) ||
          d.success > d.attempts)
      )
        throw Error(t('Check your counts.', '请检查次数。'))
      const result = await save(kind, d, row, deleted)
      sessionStorage.removeItem(draft)
      spec.onSaved?.(result.id)
      if (again) set({ ...fresh('result'), session: d.session })
      else {
        close()
        if (kind === 'session' && !row) open({ kind: 'result', initial: { session: result.id } })
      }
      notify(deleted ? t('Archived', '已归档') : t('Saved', '已保存'))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const text = (k: string, l: string, req = false, type = 'text', extra = {}) => (
    <Field label={l}>
      {type === 'date' ? (
        <DatePicker
          label={l}
          value={data[k]}
          change={(v) => update({ [k]: v })}
          required={req}
          min={(extra as { min?: string }).min}
        />
      ) : (
        <input
          type={type}
          required={req}
          value={data[k]}
          onChange={(e) => update({ [k]: e.target.value })}
          {...extra}
        />
      )}
    </Field>
  )
  const notes = (label = t('Notes', '备注'), req = false) => (
    <Field label={label}>
      <textarea
        rows={kind === 'note' ? 7 : 3}
        required={req}
        value={data.notes}
        onChange={(e) => update({ notes: e.target.value })}
      />
    </Field>
  )
  const title = text('title', t('Title', '标题'), true)
  const day = text('date', t('Date', '日期'), true, 'date')
  const people = (k: string, l: string) => (
    <div className="field">
      {l}
      <Multi
        value={data[k]}
        options={members
          .filter((m) => m.status === 'active' && !(kind === 'log' && m.id === (row?.author ?? me.id)))
          .map((m) => [m.id, m.name])}
        change={(v) => update({ [k]: v })}
      />
    </div>
  )
  const choices = (k: 'task' | 'setup' | 'routine' | 'log') =>
    list(k).map((r) => [r.id, r.data.title] as [string, string])
  const session = list('session').find((r) => r.id === data.session)
  const setup = list('setup').find((r) => r.id === data.base)
  const routine = list('routine').find((r) => r.id === (session?.data.routine || data.routine))
  const tele = session?.data.mode === 'teleop'
  const [custom, customize] = useState(kind === 'log' && !!data.system && !systems.includes(data.system))
  const linked =
    row && kind === 'event'
      ? [...list('scout'), ...list('pit')].some((e) => e.data.event === row.data.code)
      : row && kind === 'task'
        ? list('log').some((l) => l.data.task === row.id)
        : row && kind === 'setup'
          ? list('session').some((s) => s.data.setup === row.id) ||
            list('setup').some((s) => s.data.base === row.id)
          : row && kind === 'routine'
            ? list('session').some((s) => s.data.routine === row.id)
            : row && kind === 'session'
              ? list('result').some((r) => r.data.session === row.id)
              : row && kind === 'log'
                ? list('setup').some((s) => s.data.logs.includes(row.id))
                : false
  const locked = readonly || (!!linked && ['setup', 'routine', 'session'].includes(kind))
  return (
    <Modal title={labels(t)[kind]} wide={kind === 'scout' || kind === 'pit'}>
      <form onSubmit={(e) => submit(e)}>
        <div className="body stack">
          {row && (
            <small>
              {author(row)}　{date(row.created, true)}
            </small>
          )}
          {linked && locked && (
            <small>
              {t(
                'Used by saved records. Create a new version to make changes.',
                '已有关联记录，如需修改请创建新版本。',
              )}
            </small>
          )}
          <fieldset className="stack" disabled={locked || busy}>
            {kind === 'task' && (
              <>
                {title}
                <div className="cols">
                  <Field label={t('Status', '状态')}>
                    <Pick
                      value={data.status}
                      options={Object.entries(statusLabels(t))}
                      change={(status) => update({ status })}
                    />
                  </Field>
                  {text('due', t('Due date', '截止日期'), false, 'date')}
                </div>
                {people('people', t('Assignees', '负责人'))}
                {notes()}
              </>
            )}
            {kind === 'note' && (
              <>
                {title}
                {notes(t('Content', '内容'), true)}
                {admin && (
                  <label>
                    <input
                      type="checkbox"
                      checked={data.pinned}
                      onChange={(e) => update({ pinned: e.target.checked })}
                    />
                    {t('Pin to Home', '置顶到首页')}
                  </label>
                )}
                {spec.row?.kind === 'note' && <HistoryList row={spec.row} />}
              </>
            )}
            {kind === 'log' && (
              <>
                {text('title', t('What changed?', '改动摘要'), true)}
                <div className="cols">
                  {day}
                  <Field label={t('Subsystem', '子系统')}>
                    <Pick
                      required
                      placeholder={t('Select…', '请选择')}
                      options={[
                        ...systems.slice(0, -1),
                        ...new Set(
                          list('log')
                            .map((r) => r.data.system)
                            .filter((s) => !systems.includes(s)),
                        ),
                        ['Other', t('Custom…', '自定义')],
                      ]}
                      value={custom ? 'Other' : data.system}
                      change={(s) => {
                        customize(s === 'Other')
                        update({ system: s === 'Other' ? '' : s })
                      }}
                    />
                  </Field>
                </div>
                {custom && text('system', t('Subsystem name', '子系统名称'), true)}
                {notes(t('Details', '详情'))}
                {people('people', t('Other contributors', '其他参与者'))}
                <Field label={t('Related task', '关联任务')}>
                  <Pick
                    placeholder={t('None', '无')}
                    options={choices('task')}
                    value={data.task}
                    change={(task) => update({ task })}
                  />
                </Field>
              </>
            )}
            {kind === 'routine' && (
              <>
                {text('title', t('Routine name', '路线名称'), true)}
                {text('goal', t('What counts as a success?', '成功标准'), true)}
              </>
            )}
            {kind === 'setup' && (
              <>
                {text('title', t('Setup name', '配置名称'), true)}
                <Field label={t('Based on', '基于配置')}>
                  <Pick
                    value={data.base}
                    placeholder={t('New build', '全新配置')}
                    options={choices('setup').filter(([id]) => id !== row?.id)}
                    change={(base) => update({ base })}
                  />
                </Field>
                {setup && (
                  <small>
                    {t('Inherits changes from', '继承自')} {setup.data.title}
                  </small>
                )}
                <div className="field">
                  {t('Changes in this version', '本版本改动')}
                  <div className="choices">
                    <Multi value={data.logs} options={choices('log')} change={(logs) => update({ logs })} />
                  </div>
                </div>
              </>
            )}
            {kind === 'session' && (
              <>
                <Tabs
                  small
                  items={[
                    ['teleop', 'TeleOp'],
                    ['auto', 'Auto'],
                  ]}
                  active={data.mode}
                  change={(mode) => update({ mode })}
                />
                {day}
                {data.mode === 'auto' && (
                  <>
                    <div className="row">
                      <Field label={t('Auto routine', '自动路线')}>
                        <Pick
                          required
                          placeholder={t('Select…', '请选择')}
                          options={choices('routine')}
                          value={data.routine}
                          change={(routine) => update({ routine })}
                        />
                      </Field>
                      <button
                        type="button"
                        onClick={() => open({ kind: 'routine', onSaved: (routine) => update({ routine }) })}
                      >
                        <Plus />
                        {t('New routine', '新建路线')}
                      </button>
                    </div>
                    {routine && <small>{routine.data.goal}</small>}
                  </>
                )}
                <div className="row">
                  <Field label={t('Robot setup', '机器人配置')}>
                    <Pick
                      placeholder={t('Unspecified', '未指定')}
                      options={choices('setup')}
                      value={data.setup}
                      change={(setup) => update({ setup })}
                    />
                  </Field>
                  <button
                    type="button"
                    onClick={() => open({ kind: 'setup', onSaved: (setup) => update({ setup }) })}
                  >
                    <Plus />
                    {t('New setup', '新建配置')}
                  </button>
                </div>
                {people('drivers', t('Drivers', '操作手'))}
              </>
            )}
            {kind === 'result' && (
              <>
                <strong>
                  {tele ? 'TeleOp' : routine?.data.title}　
                  {list('setup').find((s) => s.id === session?.data.setup)?.data.title}
                </strong>
                {routine && <small>{routine.data.goal}</small>}
                {tele ? (
                  <Step
                    label={t('Hive tips', '蜂巢翻转次数')}
                    value={data.tips}
                    change={(tips) => update({ tips })}
                  />
                ) : (
                  <>
                    <Step
                      label={t('Attempts', '尝试次数')}
                      min={1}
                      value={data.attempts}
                      change={(attempts) => update({ attempts })}
                    />
                    <Step
                      label={t('Successes', '成功次数')}
                      value={data.success}
                      max={data.attempts}
                      change={(success) => update({ success })}
                    />
                  </>
                )}
                {notes()}
              </>
            )}
            {kind === 'event' && (
              <>
                {text('title', t('Event name', '赛事名称'), true)}
                {text('code', t('Event code', '赛事代码'), true, 'text', {
                  pattern: '[A-Za-z0-9\\-]{2,64}',
                  readOnly: !!row,
                })}
                {text('city', t('Location', '地点'))}
                <div className="cols">
                  {text('start', t('Start', '开始'), true, 'date')}
                  {text('end', t('End', '结束'), false, 'date', { min: data.start })}
                </div>
              </>
            )}
            {kind === 'scout' && <ScoutFields d={data} set={update} />}
            {kind === 'pit' && <PitFields d={data} set={update} busy={setBusy} error={setError} />}
          </fieldset>
          {row?.kind === 'log' &&
            list('setup')
              .filter((s) => s.data.logs.includes(row.id))
              .map((s) => (
                <button key={s.id} type="button" onClick={() => edit(s)}>
                  {s.data.title}
                </button>
              ))}
          {row?.kind === 'setup' && (
            <>
              <div className="row">
                {[
                  ...list('setup').filter((s) => s.id === data.base),
                  ...list('log').filter((s) => data.logs.includes(s.id)),
                ].map((r) => (
                  <button key={r.id} type="button" onClick={() => edit(r)}>
                    {r.data.title}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => open({ kind: 'setup', initial: { base: row.id } })}>
                {t('Copy as new version', '复制为新版本')}
              </button>
            </>
          )}
        </div>
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
        <footer>
          {admin && row && !linked && (
            <button
              type="button"
              className="icon danger"
              aria-label={t('Archive', '归档')}
              disabled={busy}
              onClick={(e) => {
                if (confirm(t('Archive this record?', '归档这条记录？'))) void submit(e, false, true)
              }}
            >
              <Trash2 />
            </button>
          )}
          <span className="spacer" />
          <button type="button" onClick={discard} disabled={busy}>
            {locked ? t('Close', '关闭') : t('Cancel', '取消')}
          </button>
          {!locked && (
            <>
              {kind === 'result' && !row && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={(e) => {
                    if (e.currentTarget.form?.reportValidity()) void submit(e, true)
                  }}
                >
                  {t('Save & next', '保存并继续')}
                </button>
              )}
              <button className="primary" disabled={busy}>
                {kind === 'session' && !row ? t('Start session', '开始训练') : t('Save', '保存')}
              </button>
            </>
          )}
        </footer>
      </form>
    </Modal>
  )
}
