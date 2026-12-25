import { useState, useEffect, useRef, useContext } from 'react'
import { Plus, Timer, Download, Volume2, VolumeX, Maximize, RotateCcw, X } from 'lucide-react'
import { useApp, useI, persistent } from './store'
import { Page, Card, Tabs, Pick, MiniChart, Empty, PanelClosing, TabContent } from './ui'
import { download, summarize, type Mode } from './model'
export function useResults() {
  const { list, name } = useApp()
  const sessions = list('session'),
    setups = list('setup'),
    routines = list('routine')
  const byId = new Map(sessions.map((r) => [r.id, r]))
  const titles = new Map([...routines, ...setups].map((r) => [r.id, r.data.title]))
  const title = (id: string) => titles.get(id) || ''
  const results = list('result')
    .flatMap((r) => {
      const s = byId.get(r.data.session)
      return s
        ? [
            {
              r,
              s,
              drivers: s.data.drivers.map(name).join(', '),
              routine: title(s.data.routine),
              setup: title(s.data.setup),
            },
          ]
        : []
    })
    .sort((a, b) => a.s.data.date.localeCompare(b.s.data.date) || a.r.created.localeCompare(b.r.created))
  return { sessions, setups, routines, results, title }
}
export function Practice() {
  const { open, edit, name, members, author } = useApp(),
    { t, date, time } = useI()
  const [mode, setMode] = useState<Mode>('teleop'),
    [routine, setRoutine] = useState(''),
    [setup, setSetup] = useState(''),
    [driver, setDriver] = useState('')
  const { sessions, setups, routines, results, title } = useResults()
  const tele = mode === 'teleop'
  const filtered = sessions.filter(
    ({ data: d }) =>
      d.mode === mode &&
      (!routine || tele || d.routine === routine) &&
      (!setup || d.setup === setup) &&
      (!driver || d.drivers.includes(driver)),
  )
  const ids = new Set(filtered.map((r) => r.id))
  const rows = results.filter(({ s }) => ids.has(s.id)),
    summary = summarize(
      rows.map(({ r }) => r.data),
      mode,
    )
  const [selectedTab, view] = useState('sessions')
  const tab = tele && selectedTab === 'routines' ? 'sessions' : selectedTab
  const groups = [...new Set(rows.map(({ s }) => s.data.setup))]
  const csv = () =>
    download(
      mode,
      rows.map(({ s, r, drivers, routine, setup }) => ({
        date: s.data.date,
        session: s.id,
        recorded: r.created,
        author: author(r),
        drivers,
        setup,
        ...(tele ? { tips: r.data.tips } : { routine, success: r.data.success, attempts: r.data.attempts }),
        notes: r.data.notes,
      })),
    )
  return (
    <Page
      title={t('Practice', '训练')}
      actions={
        <>
          <button onClick={() => open({ kind: 'timer' })}>
            <Timer />
            {t('TeleOp timer', '手动计时')}
          </button>
          <button
            className="primary"
            onClick={() =>
              open({ kind: 'session', initial: { mode, routine, setup, drivers: driver ? [driver] : [] } })
            }
          >
            <Plus />
            {t('New session', '新建训练')}
          </button>
        </>
      }
    >
      <Tabs
        items={[
          ['teleop', 'TeleOp'],
          ['auto', 'Auto'],
        ]}
        active={mode}
        change={(v) => setMode(v as Mode)}
      />
      <TabContent active={mode}>
        <div className="tools">
          {!tele && (
            <Pick
              value={routine}
              change={setRoutine}
              options={routines.map((r) => [r.id, r.data.title])}
              placeholder={t('All routines', '所有路线')}
            />
          )}
          <Pick
            value={setup}
            change={setSetup}
            options={setups.map((s) => [s.id, s.data.title])}
            placeholder={t('All setups', '所有配置')}
          />
          <Pick
            value={driver}
            change={setDriver}
            options={members.filter((m) => m.status === 'active').map((m) => [m.id, m.name])}
            placeholder={t('All drivers', '所有操作手')}
          />
          <div className="spacer" />
          <button disabled={!rows.length} onClick={csv}>
            <Download />
            CSV
          </button>
        </div>
        <Card
          title={tele ? t('Hive tips per run', '每轮蜂巢翻转数') : t('Success rate', '成功率')}
          actions={
            <span className="muted">
              {summary.n} {tele ? t('runs', '轮') : t('attempts', '次尝试')}
            </span>
          }
        >
          {rows.length > 0 && (
            <div className="stats">
              <strong>{tele ? summary.avg.toFixed(1) : summary.avg.toFixed(1) + '%'}</strong>
              {tele ? t('average', '平均值') : summary.success + ' ' + t('successes', '次成功')}
              <span>
                {t('Standard deviation', '标准差')}　
                {rows.length > 1 ? summary.sd.toFixed(1) + (tele ? '' : ' pp') : '—'}
              </span>
            </div>
          )}
          <MiniChart
            values={summary.values}
            labels={rows.map(({ s }) => date(s.data.date))}
            percent={!tele}
          />
        </Card>
      </TabContent>
      <Tabs
        active={tab}
        change={view}
        items={[
          ['sessions', t('Sessions', '场次')],
          ['setups', t('By setup', '按配置')],
          ...(!tele ? [['routines', t('Routines', '路线')] as [string, string]] : []),
        ]}
      />
      <TabContent active={tab + mode}>
        {tab === 'setups' ? (
          <Card>
            {groups.map((g) => {
              const m = summarize(
                rows.filter(({ s }) => s.data.setup === g).map(({ r }) => r.data),
                mode,
              )
              return (
                <div className="between line" key={g}>
                  <strong>{title(g) || t('Unspecified', '未指定')}</strong>
                  <span>
                    {m.n} {tele ? t('runs', '轮') : t('attempts', '次尝试')}　{m.avg.toFixed(1)}
                    {tele ? t(' avg tips', ' 次平均翻转') : '%'}
                  </span>
                </div>
              )
            })}
            {!groups.length && <Empty>{t('No results yet.', '暂无成绩。')}</Empty>}
          </Card>
        ) : tab === 'routines' && !tele ? (
          <Card
            title={t('Auto routines', '自动路线')}
            actions={
              <button onClick={() => open({ kind: 'routine' })}>
                <Plus />
                {t('New routine', '新建路线')}
              </button>
            }
          >
            {routines.map((r) => (
              <button className="line plain" key={r.id} onClick={() => edit(r)}>
                {r.data.title}
                <small>{r.data.goal}</small>
              </button>
            ))}
          </Card>
        ) : (
          <div className="stack">
            {filtered
              .sort((a, b) => b.data.date.localeCompare(a.data.date))
              .map((s) => {
                const entries = rows.filter((row) => row.s.id === s.id).reverse()
                return (
                  <Card
                    key={s.id}
                    title={
                      <button className="plain" onClick={() => edit(s)}>
                        {date(s.data.date)}　{title(s.data.routine)} {title(s.data.setup)}
                        <small>{s.data.drivers.map(name).join(', ') || author(s)}</small>
                      </button>
                    }
                    actions={
                      <button onClick={() => open({ kind: 'result', initial: { session: s.id } })}>
                        <Plus />
                        {t('Log result', '记录成绩')}
                      </button>
                    }
                  >
                    {entries.map(({ r }) => (
                      <button className="line plain between" key={r.id} onClick={() => edit(r)}>
                        <span className="muted">{time(r.created)}</span>
                        <span className="hit">{r.data.notes}</span>
                        <strong>
                          {tele
                            ? r.data.tips + t(r.data.tips === 1 ? ' tip' : ' tips', ' 次翻转')
                            : r.data.success + ' / ' + r.data.attempts}
                        </strong>
                      </button>
                    ))}
                  </Card>
                )
              })}
            {!filtered.length && (
              <Empty>{t('Start a session to log results.', '开始训练后记录成绩。')}</Empty>
            )}
          </div>
        )}
      </TabContent>
    </Page>
  )
}
export function Clock() {
  const { closing, onAnimationEnd } = useContext(PanelClosing)
  const { close } = useApp(),
    { t } = useI(),
    [sound, toggle] = persistent('sound', true)
  const [end, setEnd] = useState(0),
    [left, setLeft] = useState(120),
    ctx = useRef<AudioContext | null>(null),
    el = useRef<HTMLDialogElement>(null)
  function beep(n: number) {
    if (!sound || !ctx.current) return
    const c = ctx.current,
      o = c.createOscillator(),
      g = c.createGain()
    o.frequency.value = n === 0 ? 460 : n === 120 ? 950 : 700
    o.connect(g)
    g.connect(c.destination)
    g.gain.setValueAtTime(0.2, c.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + (n === 0 ? 1 : 0.26))
    o.start()
    o.stop(c.currentTime + 1)
  }
  useEffect(() => {
    el.current?.showModal()
    return () => {
      void ctx.current?.close()
      if (document.fullscreenElement) void document.exitFullscreen()
    }
  }, [])
  useEffect(() => {
    if (!end) return
    let last = -1
    const tick = () => {
      const n = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      if (last !== n) {
        last = n
        setLeft(n)
        if (n >= 120 || !n) beep(n)
      }
      if (n === 0) setEnd(0)
    }
    tick()
    const id = setInterval(tick, 80)
    return () => clearInterval(id)
  }, [end, sound])
  return (
    <dialog
      ref={el}
      className={'timer' + (closing ? ' is-closing' : '')}
      inert={closing}
      onAnimationEnd={onAnimationEnd}
      onCancel={(e) => {
        e.preventDefault()
        if (!closing) close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <header>
        <h2>TeleOp</h2>
        <div className="row">
          <button className="icon" aria-label={t('Sound', '声音')} onClick={() => toggle(!sound)}>
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          {document.fullscreenEnabled && (
            <button
              className="icon"
              aria-label={t('Full screen', '全屏')}
              onClick={() =>
                document.fullscreenElement
                  ? document.exitFullscreen()
                  : document.documentElement.requestFullscreen()
              }
            >
              <Maximize />
            </button>
          )}
          <button className="icon" aria-label={t('Close', '关闭')} onClick={() => close()}>
            <X />
          </button>
        </div>
      </header>
      <strong>
        {left > 120 ? left - 120 : Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0')}
      </strong>
      <div className="row">
        <button
          className="primary"
          onClick={() => {
            if (sound && window.AudioContext) {
              ctx.current ??= new AudioContext()
              void ctx.current.resume()
            }
            setEnd(Date.now() + 123000)
          }}
        >
          {end ? t('Restart', '重新开始') : t('Start', '开始')}
        </button>
        <button
          onClick={() => {
            setEnd(0)
            setLeft(120)
          }}
        >
          <RotateCcw />
          {t('Reset', '重置')}
        </button>
      </div>
    </dialog>
  )
}
