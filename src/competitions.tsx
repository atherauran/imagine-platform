import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Plus, RefreshCw, Search, Check, ChevronRight, ArrowLeft, ArrowUpRight } from 'lucide-react'
import { Page, Card, Empty, Tabs, Pick, TabContent } from './ui'
import { useApp, useI } from './store'
import {
  eventPath,
  ftcSeason,
  scoutUrls,
  useFtc,
  matchId,
  type EventInfo,
  type Standing,
  type TeamInfo,
  type EventData,
  type TeamData,
  type ScoutDestination,
} from './ftc'
export const eventLink = (code: string, team = '') =>
  '/competitions?event=' + encodeURIComponent(code) + (team ? '&filter=' + team : '')
const teamLink = (n: number) => '/competitions?team=' + n
export function LoadingData() {
  const { t } = useI()
  return (
    <div className="empty row loadingData" role="status">
      <RefreshCw className="spin" />
      {t('Loading competition data…', '正在加载赛事数据…')}
    </div>
  )
}
export function Feed({
  feeds,
  reload,
  destination,
}: {
  feeds: { at?: number; error: string; loading: boolean }[]
  reload: () => void
  destination: ScoutDestination
}) {
  const { t, time, date } = useI()
  const { ftcScout, controlScout } = scoutUrls(destination)
  const stamps = feeds.flatMap((f) => (f.at ? [f.at] : []))
  const at = stamps.length ? new Date(Math.min(...stamps)).toISOString() : ''
  return (
    <div className="row source">
      <a href={ftcScout} target="_blank" rel="noreferrer">
        FTCScout
      </a>
      {at && (
        <span>
          {date(at)} {time(at)}
        </span>
      )}
      {feeds.some((f) => f.error) && (
        <span className="danger">{t('Data unavailable or outdated', '数据不可用或已过期')}</span>
      )}
      <button className="icon" aria-label={t('Refresh', '刷新')} onClick={reload}>
        <RefreshCw className={feeds.some((f) => f.loading) ? 'spin' : ''} />
      </button>
      <a className="scouting-site" href={controlScout} target="_blank" rel="noreferrer">
        Control Scout <ArrowUpRight aria-hidden="true" />
      </a>
    </div>
  )
}
function Browse() {
  const { t, date } = useI(),
    { list, open } = useApp(),
    [query, set] = useState(''),
    [search, run] = useState(''),
    [type, change] = useState('events'),
    [rev, refresh] = useState(0)
  const events = useFtc<EventInfo[]>(
    search && type === 'events' ? 'events/search/' + ftcSeason : '',
    search,
    rev,
  )
  const teams = useFtc<TeamInfo[]>(search && type === 'teams' ? 'teams/search' : '', search, rev)
  const ftc = useFtc<TeamData>('team/19682', '', rev)
  const followed = list('event').sort((a, b) => b.data.start.localeCompare(a.data.start))
  function submit(e: FormEvent) {
    e.preventDefault()
    run(query.trim())
  }
  return (
    <>
      <form className="tools competition-tools" onSubmit={submit}>
        <Tabs
          small
          active={type}
          change={(v) => {
            change(v)
            run('')
          }}
          items={[
            ['events', t('Events', '赛事')],
            ['teams', t('Teams', '队伍')],
          ]}
        />
        <div className="competition-search">
          <input
            type="search"
            maxLength={80}
            placeholder={
              type === 'events'
                ? t('Event name or code', '赛事名或代码')
                : t('Team name or number', '队名或队号')
            }
            required
            value={query}
            onChange={(e) => {
              set(e.target.value)
              if (!e.target.value) run('')
            }}
          />
          <button className="primary">
            <Search />
            {t('Search', '搜索')}
          </button>
        </div>
      </form>
      {search &&
        (events.pending || teams.pending ? (
          <LoadingData />
        ) : (
          <Card
            title={t('Search results', '搜索结果')}
            actions={
              <button
                className="link"
                onClick={() => {
                  set('')
                  run('')
                }}
              >
                {t('Clear', '清空')}
              </button>
            }
          >
            {type === 'events' && /^[a-z0-9]{2,24}$/i.test(search) && (
              <Link className="line link" to={eventLink(search.toUpperCase())}>
                {t('Open event code', '打开赛事代码')} {search.toUpperCase()}
              </Link>
            )}
            {type === 'teams' && /^\d{1,6}$/.test(search) && (
              <Link className="line link" to={teamLink(+search)}>
                {t('Open team', '打开队伍')} {search}
              </Link>
            )}
            {events.data?.map((e) => (
              <Link className="line between" to={eventLink(e.code)} key={e.code}>
                <div>
                  {e.name}
                  <small>
                    {e.code}　{e.city}　{date(e.start, true)}
                  </small>
                </div>
                <ChevronRight />
              </Link>
            ))}
            {teams.data?.map((e) => (
              <Link className="line between" to={teamLink(e.number)} key={e.number}>
                <div>
                  {e.number}　{e.name}
                  <small>
                    {e.city}　{e.country}
                  </small>
                </div>
                <ChevronRight />
              </Link>
            ))}
            {(teams.data || events.data)?.length === 0 && <Empty>{t('No matches found.', '未找到。')}</Empty>}
          </Card>
        ))}
      {ftc.pending ? (
        <LoadingData />
      ) : (
        <div className="split">
          <Card
            title={t('Team calendar', '团队赛历')}
            actions={
              <button className="link" onClick={() => open({ kind: 'event' })}>
                <Plus />
                {t('Add event', '添加赛事')}
              </button>
            }
          >
            {followed.map(({ id, data: e }) => (
              <Link key={id} className="line between" to={eventLink(e.code)}>
                <div>
                  {e.title}
                  <small>
                    {date(e.start, true)}　{e.city}
                  </small>
                </div>
                <ChevronRight />
              </Link>
            ))}
            {!followed.length && (
              <Empty>{t('Find an event above to add it to the calendar.', '搜索赛事并加入赛历。')}</Empty>
            )}
          </Card>
          <Card
            title="19682 Imagineers"
            actions={
              <Link className="link" to={teamLink(19682)}>
                {t('Profile', '队伍信息')}
                <ChevronRight />
              </Link>
            }
          >
            {ftc.data?.events.map((e) => (
              <Link className="line between" key={e.eventCode} to={eventLink(e.eventCode, '19682')}>
                {e.eventCode}
                <span>
                  {e.stats?.rank ? '#' + e.stats.rank : ''}　{record(e)}
                </span>
              </Link>
            ))}
          </Card>
        </div>
      )}
      {!ftc.pending && (
        <Feed
          feeds={[ftc, events, teams]}
          reload={() => refresh(rev + 1)}
          destination={{ directory: type === 'teams' ? 'teams' : 'events' }}
        />
      )}
    </>
  )
}
const fmt = (n?: number) => (Number.isFinite(n) ? n!.toFixed(1) : '—')
const record = (r: Standing) => (r.stats ? [r.stats.wins, r.stats.losses, r.stats.ties].join('–') : '')
function Standings({ rows, team = false, code }: { rows: Standing[]; team?: boolean; code?: string }) {
  const { t } = useI(),
    { list, edit } = useApp()
  const pits = list('pit'),
    scouts = list('scout')
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th>{team ? t('Event', '赛事') : t('Team', '队伍')}</th>
            <th>{t('Rank', '排名')}</th>
            <th>{t('W–L–T', '胜负平')}</th>
            <th>RP</th>
            <th>OPR</th>
            <th>{t('Avg Auto', '自动均分')}</th>
            <th>{t('Avg TeleOp', '手动均分')}</th>
            <th>{t('Avg tips', '平均翻转')}</th>
            <th>{t('Scouting', '侦察')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const n = String(r.teamNumber),
              c = code || r.eventCode,
              pit = pits.find((p) => p.data.event === c && p.data.team === n),
              count = scouts.filter((s) => s.data.event === c && s.data.team === n).length
            return (
              <tr key={n + c}>
                <td>
                  <Link className="link" to={team ? eventLink(c, n) : teamLink(r.teamNumber)}>
                    {team ? c : n}
                  </Link>
                </td>
                <td>{r.stats?.rank || '—'}</td>
                <td>{record(r)}</td>
                <td>{fmt(r.stats?.rp)}</td>
                <td>{fmt(r.stats?.opr?.totalPointsNp)}</td>
                <td>{fmt(r.stats?.avg?.autoPoints)}</td>
                <td>{fmt(r.stats?.avg?.dcPoints)}</td>
                <td>{fmt(r.stats?.avg?.tips)}</td>
                <td>
                  {pit && (
                    <button className="link" onClick={() => edit(pit)}>
                      Pit
                    </button>
                  )}{' '}
                  {count > 0 && (
                    <Link className="link" to={'/scouting?event=' + c + '&team=' + n}>
                      {count} {t('entries', '条')}
                    </Link>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {!rows.length && <Empty>{t('No published results.', '暂无成绩。')}</Empty>}
    </div>
  )
}
function Team({ number }: { number: string }) {
  const { t } = useI(),
    [rev, refresh] = useState(0)
  const meta = useFtc<TeamData>('team/' + number, '', rev),
    d = meta.data
  if (meta.pending) return <LoadingData />
  const source = (
    <Feed feeds={[meta]} reload={() => refresh(rev + 1)} destination={{ team: number, directory: 'teams' }} />
  )
  if (!d) return source
  return (
    <>
      <Card title={number + ' ' + (d?.name || '')}>
        <div className="line">
          {d?.schoolName}　{d?.city} {d?.country}
          {d?.rookieYear && (
            <small>
              {t('Rookie season', '首次参赛')} {d.rookieYear}
            </small>
          )}
        </div>
      </Card>
      <Card title={t('BIOBUZZ match history', 'BIOBUZZ 比赛历史')}>
        <Standings rows={d.events} team />
      </Card>
      {source}
    </>
  )
}
function Event({ code, filter }: { code: string; filter: string }) {
  const { t, date, time } = useI(),
    { list, edit, save } = useApp()
  const path = eventPath(code),
    [rev, refresh] = useState(0)
  const info = useFtc<EventData>(path, '', rev)
  const local = list('event').find((r) => r.data.code === code),
    e = info.data
  const [tab, view] = useState('schedule'),
    [selectedTeam, select] = useState(filter),
    [a, setA] = useState(''),
    [b, setB] = useState(''),
    [followError, setFollowError] = useState('')
  if (info.pending) return <LoadingData />
  const source = (
    <Feed feeds={[info]} reload={() => refresh(rev + 1)} destination={{ event: code, directory: 'events' }} />
  )
  if (info.error && !e && !local) return source
  const matches = e?.matches || []
  const teams = [...(e?.teams || [])].sort((a, b) => (a.stats?.rank || 999) - (b.stats?.rank || 999))
  const nums = [
    ...new Set([
      ...teams.map((r) => String(r.teamNumber)),
      ...matches.flatMap((m) => m.teams.map((r) => String(r.teamNumber))),
    ]),
  ].sort((a, b) => +a - +b)
  const team = nums.includes(selectedTeam) ? selectedTeam : ''
  const visibleMatches = team
    ? matches.filter((m) => m.teams.some((r) => String(r.teamNumber) === team))
    : matches
  async function follow() {
    if (!e) return
    setFollowError('')
    try {
      await save('event', {
        code,
        title: e.name,
        start: e.start,
        end: e.end,
        city: e.city || e.country || '',
      })
    } catch (err) {
      setFollowError((err as Error).message)
    }
  }
  return (
    <>
      <Card
        title={e?.name || local?.data.title || code}
        actions={
          local ? (
            <button onClick={() => edit(local)}>
              <Check />
              {t('On calendar', '已加入赛历')}
            </button>
          ) : e ? (
            <button onClick={follow}>
              <Plus />
              {t('Add to calendar', '加入赛历')}
            </button>
          ) : null
        }
      >
        <div className="line between">
          <span>
            {code}　{date(e?.start || local?.data.start || '', true)}　{e?.venue || local?.data.city}
          </span>
          {local && (
            <Link className="link" to={'/scouting?event=' + code}>
              {t('Open scouting', '打开侦察')}
              <ChevronRight />
            </Link>
          )}
        </div>
        {!local && followError && (
          <p className="error" role="alert">
            {followError}
          </p>
        )}
      </Card>
      <Tabs
        active={tab}
        change={view}
        items={[
          ['schedule', t('Schedule & results', '赛程与结果')],
          ['ranking', t('Rankings', '排名')],
          ['compare', t('Compare', '对比')],
        ]}
      />
      <TabContent active={tab}>
        {tab === 'schedule' ? (
          <>
            <div className="tools">
              <Pick placeholder={t('All teams', '全部队伍')} options={nums} value={team} change={select} />
              {nums.includes('19682') && <button onClick={() => select('19682')}>19682</button>}
            </div>
            <Card>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t('Match', '场次')}</th>
                      <th>{t('Local time', '本地时间')}</th>
                      <th>{t('Red', '红方')}</th>
                      <th>{t('Score', '比分')}</th>
                      <th>{t('Blue', '蓝方')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleMatches.map((m) => {
                      const side = (c: 'Red' | 'Blue') => (
                        <td className={c.toLowerCase()}>
                          {m.teams
                            .filter((r) => r.alliance === c)
                            .map((r) => (
                              <Link key={r.teamNumber} to={teamLink(r.teamNumber)}>
                                {r.teamNumber}{' '}
                              </Link>
                            ))}
                        </td>
                      )
                      const when = m.actualStartTime || m.scheduledStartTime
                      return (
                        <tr key={m.id}>
                          <td>{matchId(m)}</td>
                          <td>{when ? date(when) + ' ' + time(when) : '—'}</td>
                          {side('Red')}
                          <td>
                            <strong>
                              {m.hasBeenPlayed && m.scores
                                ? m.scores.red.totalPoints + ' : ' + m.scores.blue.totalPoints
                                : '—'}
                            </strong>
                          </td>
                          {side('Blue')}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {!visibleMatches.length && (
                <Empty>
                  {matches.length
                    ? t('No matches for this team.', '这支队伍暂无比赛。')
                    : t('No schedule available.', '暂无赛程。')}
                </Empty>
              )}
            </Card>
          </>
        ) : (
          <>
            {tab === 'compare' && (
              <div className="tools">
                <Pick value={a} options={nums} placeholder={t('First team', '第一支队伍')} change={setA} />
                <Pick value={b} options={nums} placeholder={t('Second team', '第二支队伍')} change={setB} />
              </div>
            )}
            <Card>
              <Standings
                rows={tab === 'ranking' ? teams : teams.filter((r) => [a, b].includes(String(r.teamNumber)))}
                code={code}
              />
            </Card>
            <small>
              {t(
                'OPR estimates individual contribution without penalties. Phase averages and tips are alliance totals.',
                'OPR 为不含罚分的个人贡献估算。阶段均分及翻转次数按联盟计算。',
              )}
            </small>
          </>
        )}
      </TabContent>
      {path && source}
    </>
  )
}
export function Competitions() {
  const { t } = useI(),
    [p] = useSearchParams(),
    code = p.get('event')?.trim().toUpperCase(),
    team = p.get('team')
  return (
    <Page
      title={t('Competitions', '赛事')}
      actions={
        (code || team) && (
          <Link className="btn" to="/competitions">
            <ArrowLeft />
            {t('All events', '全部赛事')}
          </Link>
        )
      }
    >
      <TabContent active={code ? 'event:' + code : team ? 'team:' + team : 'browse'}>
        {code ? (
          <Event code={code} filter={p.get('filter') || ''} key={code} />
        ) : team ? (
          <Team number={team} />
        ) : (
          <Browse />
        )}
      </TabContent>
    </Page>
  )
}
