import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Check, Download, Plus, RotateCcw } from 'lucide-react'
import { useApp, useI, persistent } from './store'
import {
  download,
  rank,
  partners,
  weights,
  factors,
  recentScoutedMatches,
  type Factor,
  type Item,
} from './model'
import { Page, Card, Pick, Filter, Tabs, TabContent, Empty } from './ui'
import { eventPath, matchId, useFtc, type EventData } from './ftc'
import { Feed, eventLink, LoadingData } from './competitions'
import { roles } from './observations'
export function useScoutingEvent(requested: string | null) {
  const { list, me } = useApp()
  const events = list('event')
  const [last, remember] = persistent('event:' + me.id, '')
  const code =
    [requested, last].find((v) => events.some((e) => e.data.code === v)) || events[0]?.data.code || ''
  return { code, events, remember }
}

export function Scouting() {
  const { list, open, edit, author } = useApp(),
    { t, time } = useI()
  const [params, set] = useSearchParams()
  const { code, events, remember } = useScoutingEvent(params.get('event'))
  const tabs: [string, string][] = [
    ['matches', t('Matches', '比赛')],
    ['pits', t('Pit profiles', '维修区档案')],
    ['rank', t('Partner selection', '伙伴选择')],
    ['strategy', t('Strategy', '策略沙盘')],
  ]
  const tab = tabs.find(([id]) => id === params.get('view'))?.[0] ?? 'matches'
  const teamParam = params.get('team') || ''
  const [q, query] = useState(teamParam),
    [rev, refresh] = useState(0)
  useEffect(() => query(teamParam), [teamParam])
  const path = eventPath(code)
  const feed = useFtc<EventData>(tab === 'matches' || tab === 'pits' ? path : '', '', rev)
  const scouts = list('scout').filter((r) => r.data.event === code),
    pits = list('pit').filter((r) => r.data.event === code)
  const roster = [
    ...new Set([
      ...(feed.data?.teams || []).map((r) => String(r.teamNumber)),
      ...(feed.data?.matches || []).flatMap((m) => m.teams.map((s) => String(s.teamNumber))),
      ...scouts.map((s) => s.data.team),
      ...pits.map((p) => p.data.team),
    ]),
  ].sort((a, b) => +a - +b)
  const term = q.trim().toLowerCase()
  const filter = (s: string) => s.toLowerCase().includes(term)
  const shown = scouts.filter((r) => filter([r.data.team, r.data.match, author(r), r.data.notes].join(' ')))
  const visible = term ? shown : recentScoutedMatches(shown)
  const shownPits = pits.filter((r) => filter(r.data.team))
  const [missing, only] = useState(false)
  function csv() {
    if (tab === 'pits')
      download(
        'pits',
        shownPits.map((r) => ({
          ...r.data,
          photos: r.data.photos.filter((p) => !p.startsWith('data:')),
          author: author(r),
          updated: r.updated,
        })),
      )
    else
      download(
        'scouting',
        shown.map((r) => ({ ...r.data, scout: author(r), updated: r.updated })),
      )
  }
  return (
    <Page
      title={t('Scouting', '侦察')}
      actions={
        <>
          {code && (
            <Pick
              value={code}
              options={events.map((e) => [e.data.code, e.data.title])}
              change={(event) => {
                set({ event, view: tab })
                remember(event)
                query('')
              }}
            />
          )}
          <Link className="btn" to="/competitions">
            <Plus />
            {t('Event', '赛事')}
          </Link>
        </>
      }
    >
      <Tabs
        active={tab}
        change={(view) => {
          set({ view, event: code })
          query('')
        }}
        items={tabs}
      />
      <TabContent active={tab}>
        {tab === 'strategy' ? (
          <Sandbox />
        ) : !code ? (
          <Empty>
            <Link className="link" to="/competitions">
              {t('Add an event to start scouting', '请先在赛历中添加赛事')}
            </Link>
          </Empty>
        ) : tab === 'rank' ? (
          <Ranking key={code} rows={scouts} />
        ) : (
          <>
            <div className="tools">
              <Filter hint={t('Search team or match…', '搜索队号或场次…')} change={query} value={q} />
              <div className="row">
                <button disabled={!(tab === 'pits' ? shownPits : shown).length} onClick={csv}>
                  <Download />
                  CSV
                </button>
                <button
                  className="primary"
                  onClick={() =>
                    open(
                      tab === 'pits'
                        ? { kind: 'pit', initial: { event: code } }
                        : { kind: 'scout', initial: { event: code } },
                    )
                  }
                >
                  <Plus />
                  {tab === 'pits' ? t('New profile', '新建档案') : t('Scout match', '记录比赛')}
                </button>
              </div>
            </div>
            {feed.pending ? (
              <LoadingData />
            ) : tab === 'pits' ? (
              <Card title={t('Pit coverage', '档案覆盖') + '　' + pits.length + ' / ' + roster.length}>
                {roster.filter(filter).map((team) => {
                  const r = pits.find((p) => p.data.team === team),
                    role = roles.find(([k]) => k === r?.data.role)
                  return (
                    <button
                      className="line plain between"
                      key={team}
                      onClick={() => (r ? edit(r) : open({ kind: 'pit', initial: { team, event: code } }))}
                    >
                      <strong>{team}</strong>
                      {role && t(role[1], role[2])}
                      {r ? (
                        <span className="row">
                          {author(r)}
                          <Check />
                        </span>
                      ) : (
                        <span className="link">
                          <Plus />
                          {t('Add profile', '新建档案')}
                        </span>
                      )}
                    </button>
                  )
                })}
              </Card>
            ) : (
              <>
                <Card title={t('Observations', '比赛记录') + ' (' + visible.length + ')'}>
                  {!!visible.length ? (
                    <div className="scroll observations">
                      <table>
                        <thead>
                          <tr>
                            <th>{t('Match', '场次')}</th>
                            <th>{t('Team', '队伍')}</th>
                            <th>Auto</th>
                            <th>{t('TeleOp hive', '手动蜂房')}</th>
                            <th>{t('Flowers', '花朵')}</th>
                            <th>{t('Scout', '记录员')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visible.map((r) => (
                            <tr key={r.id} onClick={() => edit(r)}>
                              <td>
                                <button className="plain">{r.data.match}</button>
                              </td>
                              <td className={r.data.alliance}>{r.data.team}</td>
                              <td>{r.data.auto}</td>
                              <td>{r.data.pollen + r.data.nectar}</td>
                              <td>{r.data.flowerNectar + r.data.flowerPollen}</td>
                              <td>{author(r)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Empty>{t('No observations found.', '暂无比赛记录。')}</Empty>
                  )}
                  {visible.length < shown.length && (
                    <small className="line">
                      {t('Latest 6 matches · Search for older records', '最近 6 场比赛 · 搜索更早记录')}
                    </small>
                  )}
                </Card>
                <Card
                  title={t('Match coverage', '场次覆盖')}
                  actions={
                    <label>
                      <input type="checkbox" checked={missing} onChange={(e) => only(e.target.checked)} />
                      {t('Incomplete only', '仅看未完成')}
                    </label>
                  }
                >
                  {feed.data?.matches.map((m) => {
                    const match = matchId(m),
                      slots = [...m.teams]
                        .sort(
                          (a, b) =>
                            b.alliance.localeCompare(a.alliance) || a.station.localeCompare(b.station),
                        )
                        .map((s) => {
                          const team = String(s.teamNumber)
                          return {
                            team,
                            alliance: s.alliance === 'Red' ? ('red' as const) : ('blue' as const),
                            observed: scouts.find((r) => r.data.match === match && r.data.team === team),
                          }
                        })
                    if (
                      !filter([match, ...slots.map((s) => s.team)].join(' ')) ||
                      (missing && slots.every((s) => s.observed))
                    )
                      return null
                    return (
                      <div className="line coverage" key={m.id}>
                        <span>
                          {match}
                          <small>{m.scheduledStartTime && time(m.scheduledStartTime)}</small>
                        </span>
                        {slots.map(({ team, alliance, observed }) => (
                          <button
                            className={alliance}
                            key={team}
                            onClick={() =>
                              observed
                                ? edit(observed)
                                : open({ kind: 'scout', initial: { team, match, alliance, event: code } })
                            }
                          >
                            {observed ? <Check /> : <Plus />}
                            {team}
                          </button>
                        ))}
                      </div>
                    )
                  })}
                  {!feed.data?.matches.length && (
                    <Empty>
                      {t('No schedule. Enter a match manually above.', '暂无赛程，可手动记录比赛。')}
                    </Empty>
                  )}
                </Card>
              </>
            )}
            {path && !feed.pending && (
              <div className="between">
                <Feed feeds={[feed]} reload={() => refresh(rev + 1)} destination={{ event: code }} />
                <Link className="link" to={eventLink(code)}>
                  {t('Official results', '官方结果')}
                </Link>
              </div>
            )}
          </>
        )}
      </TabContent>
    </Page>
  )
}
function Ranking({ rows }: { rows: Item<'scout'>[] }) {
  const { t } = useI(),
    { me } = useApp()
  const [w, change] = persistent('weights:' + me.id, weights),
    teams = rank(rows, w),
    options = teams.map((t) => t.team)
  const [selected, select] = useState(''),
    [comparison, compare] = useState('')
  const target = [selected, '19682'].find((team) => options.includes(team)) ?? options[0] ?? ''
  const other = comparison !== target && options.includes(comparison) ? comparison : ''
  const suggestions = partners(teams, target)
  const labels: Record<Factor, string> = {
    hive: t('TeleOp hive', '手动蜂房'),
    auto: t('Auto hive', '自动蜂房'),
    flowers: t('Flowers', '花朵'),
    movement: t('Leave + park', '远离与停泊'),
    reliability: t('Reliability', '可靠性'),
    consistency: t('Consistency', '稳定性'),
  }
  if (!teams.length)
    return (
      <Empty>
        {t(
          'Scout a competition match to see rankings. Practice matches (P) are excluded.',
          '记录比赛后查看排名。练习赛（P）不参与排名。',
        )}
      </Empty>
    )
  return (
    <>
      <Card
        title={t('Scouting rankings', '侦察排名')}
        actions={
          <button
            className="link"
            onClick={() =>
              download(
                'ranking',
                teams.map((r) => ({ team: r.team, matches: r.count, score: r.score, ...r.raw })),
              )
            }
          >
            <Download />
            CSV
          </button>
        }
      >
        <details className="line">
          <summary>{t('Ranking weights', '排名权重')}</summary>
          {factors.map((k) => (
            <label key={k} className="between">
              {labels[k]}
              <input
                type="range"
                min={0}
                max={100}
                value={w[k]}
                onChange={(e) => change({ ...w, [k]: +e.target.value })}
              />
              {w[k]}
            </label>
          ))}
          <button onClick={() => change(weights)}>{t('Restore defaults', '恢复默认值')}</button>
        </details>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{t('Team', '队伍')}</th>
                <th>{t('Score', '评分')}</th>
                <th>{t('Matches', '场次')}</th>
                {factors.map((k) => (
                  <th key={k}>{labels[k]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {teams.map((r, i) => (
                <tr key={r.team} onClick={() => select(r.team)}>
                  <td>{i + 1}</td>
                  <td>
                    <button className="link">{r.team}</button>
                  </td>
                  <td>
                    <b>{r.score.toFixed(1)}</b>
                  </td>
                  <td>{r.count}</td>
                  {factors.map((k) => (
                    <td key={k}>
                      {Number.isFinite(r.raw[k])
                        ? (k === 'consistency' ? r.scores[k] : r.raw[k]).toFixed(1)
                        : '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small className="line">
          {t(
            'Latest observation per robot per match. Practice excluded. Consistency is relative (0–100).',
            '每场每台车取最新记录，不含练习赛。稳定性为相对评分（0–100）。',
          )}
        </small>
      </Card>
      <Card title={t('Find a partner', '选择伙伴')}>
        <div className="line stack">
          <div className="row">
            <Pick options={options} value={target} change={select} />
            <Pick
              options={options.filter((n) => n !== target)}
              placeholder={t('Compare with…', '对比队伍…')}
              value={other}
              change={compare}
            />
          </div>
          {suggestions && (
            <div className="row">
              {t('Stronger in', '优势项目')} {labels[suggestions.key]}
              {suggestions.picks.map((r) => (
                <button key={r.team} onClick={() => compare(r.team)}>
                  {r.team}
                </button>
              ))}
              {!suggestions.picks.length && t('No stronger team observed', '暂无更强队伍')}
            </div>
          )}
          {other && (
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t('Metric', '指标')}</th>
                    <th>{target}</th>
                    <th>{other}</th>
                  </tr>
                </thead>
                <tbody>
                  {factors.map((k) => (
                    <tr key={k}>
                      <td>{labels[k]}</td>
                      {[target, other].map((n) => {
                        const r = teams.find((v) => v.team === n)
                        return (
                          <td key={n}>
                            {r && Number.isFinite(r.raw[k])
                              ? (k === 'consistency' ? r.scores[k] : r.raw[k]).toFixed(2)
                              : '—'}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
    </>
  )
}
function Sandbox() {
  const { me } = useApp(),
    { t } = useI()
  const initial = {
    robots: [
      [8, 54],
      [8, 94],
      [136, 50],
      [136, 90],
    ],
    hives: [false, false],
  }
  const [board, update] = persistent('board:' + me.id, initial),
    ref = useRef<SVGSVGElement>(null)
  const drag = useRef<{ i: number; x: number; y: number } | null>(null)
  const colors = ['#df4358', '#3077eb']
  function move(i: number, x: number, y: number) {
    const clamp = (v: number) => Math.min(136, Math.max(8, v))
    update({ ...board, robots: board.robots.map((p, k) => (k === i ? [clamp(x), clamp(y)] : p)) })
  }
  function flip(i: number) {
    update({ ...board, hives: board.hives.map((h, k) => (k === i ? !h : h)) })
  }
  return (
    <Card
      title={t('Strategy sandbox', '策略沙盘')}
      actions={
        <button onClick={() => update(initial)}>
          <RotateCcw />
          {t('Reset', '重置')}
        </button>
      }
    >
      <svg
        ref={ref}
        className="board"
        viewBox="0 0 144 144"
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          const scale = 144 / ref.current!.getBoundingClientRect().width
          move(d.i, d.x + e.clientX * scale, d.y + e.clientY * scale)
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <rect width="144" height="144" fill="#dee3eb" />
        {[24, 48, 72, 96, 120].map((n) => (
          <path key={n} d={'M0 ' + n + 'h144 M' + n + ' 0v144'} stroke="#b5c0cf" strokeWidth=".4" />
        ))}
        <rect x="47.27" y="52.525" width="49.46" height="38.95" fill="#536176" />
        {colors.map((color, i) => (
          <g key={i} fill={color}>
            <g transform={i ? 'rotate(180 72 72)' : ''}>
              <path d="M0 24h11v23H0 M0 142h23v2H0" />
              <circle cx="48" cy="0" r="6" />
              <circle cx="0" cy="96" r="6" />
            </g>
            <g
              role="button"
              aria-label={t('Flip hive', '翻转蜂巢') + (i + 1)}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') flip(i)
              }}
              onClick={() => flip(i)}
              transform={
                'translate(' + (i ? 84.75 : 59.25) + ' 72) rotate(' + (board.hives[i] ? 180 : 0) + ')'
              }
            >
              <rect x="-10" y="-21" width="20" height="42" rx="2" />
              <rect x="-8" y="-19" width="16" height="12" fill="white" />
              <path d="M0 -4l6 7h-12" fill="white" />
              <rect x="-8" y="7" width="16" height="12" fill="#142036" />
            </g>
          </g>
        ))}
        {board.robots.map(([x, y], i) => (
          <g
            key={i}
            tabIndex={0}
            role="button"
            transform={'translate(' + x + ' ' + y + ')'}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              const scale = 144 / ref.current!.getBoundingClientRect().width
              drag.current = { i, x: x - e.clientX * scale, y: y - e.clientY * scale }
            }}
            onKeyDown={(e) => {
              if (e.key.startsWith('Arrow')) {
                e.preventDefault()
                move(
                  i,
                  x + Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
                  y + Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'),
                )
              }
            }}
          >
            <rect
              x="-8"
              y="-8"
              width="16"
              height="16"
              fill={colors[i >> 1]}
              stroke="#182235"
              strokeWidth=".7"
              rx="2"
            />
            <text textAnchor="middle" fontSize="6" fontWeight="700" fill="white" y="2">
              {i < 2 ? 'R' : 'B'}
              {1 + (i % 2)}
            </text>
          </g>
        ))}
      </svg>
    </Card>
  )
}
