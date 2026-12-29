import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowUp,
  GitFork,
  ChevronRight,
  ChevronDown,
  ListTree,
  X,
  CornerDownRight,
  ArrowDown,
  Trash2,
  Eraser,
  Undo2,
  Redo2,
  Plus,
  Play,
  Pause,
  SkipForward,
  RotateCcw,
  Settings2,
  Link2,
  Pencil,
  MapPin,
  Route,
  Crosshair,
  Timer,
} from 'lucide-react'
import { Page, Card, Tabs, Pick, Modal } from './ui'
import { sharedPoints } from './autoFile'
import { useI, useApp, persistent } from './store'
import { Numeric, useAutoFile, useSession, type RobotSettings } from './autoControls'
import {
  initial,
  addStep,
  playback,
  poseBefore,
  size,
  clamp,
  round,
  roundCoordinate,
  roundPlanCoordinates,
  type Plan,
  type Point,
  type Pose,
  type Step,
} from './route'
import { robotDefaults, targets, aim, collision, collisionAreas, autoAim, goalIndex } from './field'
import { previewRoute } from './autoPlayback'
import { blockRange } from './autoSequence'
import './auto.css'

export function Auto() {
  const { me } = useApp()
  return <Planner key={me.id} storage={'auto.v1.' + me.id} />
}

function useRobot(storage: string, y: number, checkpoint: () => void) {
  const { t } = useI()
  const [newProfile, setNewProfile] = useState<string | null>(null)
  const [profiles, setProfiles] = persistent(storage + '.profiles', [{ name: 'MK4', robot: robotDefaults }])
  const [profile, chooseProfile] = persistent(storage + '.profile', 'MK4')
  const robot = profiles.find((p) => p.name === profile)?.robot ?? robotDefaults
  function setRobot(next: typeof robot) {
    change({ profiles: profiles.map((p) => (p.name === profile ? { ...p, robot: next } : p)) })
  }
  const [unit, setUnit] = persistent<'in' | 'cm' | 'mm'>(storage + '.units', 'in')
  const scale = { in: 1, cm: 2.54, mm: 25.4 }[unit]
  const [goals, setGoals] = persistent(storage + '.targets', targets)
  const [target, setTarget] = persistent(storage + '.aim', -1)
  const config = { profiles, profile, goals, target }
  function restore(next: Partial<RobotSettings>) {
    if (next.profiles && next.profiles !== profiles) setProfiles(next.profiles)
    if (next.profile && next.profile !== profile) chooseProfile(next.profile)
    if (next.goals && next.goals !== goals) setGoals(next.goals)
    if (next.target !== undefined && next.target !== target) setTarget(next.target)
  }
  function change(patch: Partial<RobotSettings>) {
    if (JSON.stringify({ ...config, ...patch }) === JSON.stringify(config)) return
    checkpoint()
    restore(patch)
  }
  const goal = goalIndex(y, target)
  const goalNames = [
    t('Red left', '红左'),
    t('Red right', '红右'),
    t('Blue left', '蓝左'),
    t('Blue right', '蓝右'),
  ]
  function xy(p: Point, change: (p: Point) => void, robotPosition = false, disabled = false) {
    return (['x', 'y'] as const).map((k) => (
      <Numeric
        key={k}
        label={k.toUpperCase() + ' (' + unit + ')'}
        value={p[k] * scale}
        precision={robotPosition ? 1 : undefined}
        disabled={disabled}
        max={round(size * scale)}
        change={(n) =>
          change({ ...p, [k]: robotPosition ? roundCoordinate(clamp(n / scale)) : round(clamp(n / scale)) })
        }
      />
    ))
  }
  const settings = (
    <>
      <Card
        title={
          <>
            <Settings2 /> {t('Chassis', '底盘')}
          </>
        }
        actions={
          <button className="link" onClick={() => setRobot(robotDefaults)}>
            {t('Reset', '重置')}
          </button>
        }
      >
        <div className="row autoPoints">
          <Pick
            label={t('Robot profile', '机器人型号')}
            value={profile}
            change={(profile) => change({ profile })}
            options={profiles.map((p) => p.name)}
          />
          <button
            className="icon"
            aria-label={t('Add robot', '添加机器人')}
            onClick={() => setNewProfile('')}
          >
            <Plus />
          </button>
          {profile !== 'MK4' && (
            <button
              className="icon"
              aria-label={t('Remove robot', '删除机器人')}
              onClick={() => {
                if (confirm(t('Remove ' + profile + '?', '删除 ' + profile + '？'))) {
                  change({ profiles: profiles.filter((p) => p.name !== profile), profile: 'MK4' })
                }
              }}
            >
              <Trash2 />
            </button>
          )}
          <div className="spacer" />
          <Tabs
            small
            active={unit}
            change={setUnit}
            items={[
              ['in', 'in'],
              ['cm', 'cm'],
              ['mm', 'mm'],
            ]}
          />
        </div>
        {newProfile !== null && (
          <form
            className="row autoNewProfile"
            onSubmit={(e) => {
              e.preventDefault()
              const name = newProfile.trim()
              if (!name || profiles.some((p) => p.name === name)) return
              change({ profiles: [...profiles, { name, robot }], profile: name })
              setNewProfile(null)
            }}
          >
            <input
              autoFocus
              aria-label={t('Robot name', '机器人名称')}
              placeholder={t('Robot name', '机器人名称')}
              value={newProfile}
              onChange={(e) => setNewProfile(e.target.value)}
            />
            <button
              type="submit"
              disabled={!newProfile.trim() || profiles.some((p) => p.name === newProfile.trim())}
            >
              {t('Add', '添加')}
            </button>
            <button type="button" onClick={() => setNewProfile(null)}>
              {t('Cancel', '取消')}
            </button>
          </form>
        )}
        <div className="autoFields">
          {(['length', 'width', 'xOffset', 'yOffset', 'zero'] as const).map((k, i) => (
            <Numeric
              key={k}
              label={
                [
                  t('Length', '车长') + ' (' + unit + ')',
                  t('Width', '车宽') + ' (' + unit + ')',
                  'X pod (mm)',
                  'Y pod (mm)',
                  t('Turret zero (°)', '炮台零位 (°)'),
                ][i]
              }
              value={i < 2 ? round(robot[k] * scale) : robot[k]}
              precision={k === 'zero' ? 1 : undefined}
              min={i < 2 ? scale : i === 4 ? -180 : -1000}
              max={i < 2 ? round(size * scale) : i === 4 ? 180 : 1000}
              change={(n) => setRobot({ ...robot, [k]: i < 2 ? n / scale : n })}
            />
          ))}
        </div>
      </Card>
      <Card
        title={t('Target', '目标点')}
        actions={
          <button className="link" onClick={() => change({ goals: targets })}>
            {t('Reset', '重置')}
          </button>
        }
      >
        <div className="autoFields">
          <Pick
            label={t('Target', '目标点')}
            value={String(target)}
            change={(v) => change({ target: Number(v) })}
            options={[
              ['-1', t('Auto red', '自动红方')],
              ['-2', t('Auto blue', '自动蓝方')],
              ...goalNames.map((n, i): [string, string] => [String(i), n]),
            ]}
          />
          {xy({ x: goals[goal][0], y: goals[goal][1] }, (p) =>
            change({ goals: goals.map((v, i) => (i === goal ? [p.x, p.y] : v)) }),
          )}
        </div>
      </Card>
    </>
  )
  return { config, restore, settings, robot, goals, target, goal, goalNames, scale, unit, xy }
}

function Planner({ storage }: { storage: string }) {
  const { t } = useI()
  const state = useSession(storage)
  const [local, store] = persistent<Plan>(storage, initial)
  const sourceDraft = state.session.draft ?? local
  const libraries = state.session.project?.libraries
  const draft = useMemo(() => {
    const points = sharedPoints(libraries)
    function resolve(p: Pose): Pose {
      const value = p.shared && points.get(p.shared)
      const shared = value && { ...value, x: roundCoordinate(value.x), y: roundCoordinate(value.y) }
      return shared && (p.x !== shared.x || p.y !== shared.y || p.heading !== shared.heading)
        ? { ...shared, shared: p.shared }
        : p
    }
    const start = resolve(sourceDraft.start)
    const steps = sourceDraft.steps.map((s) => {
      if (s.kind !== 'drive') return s
      const end = resolve(s.end)
      return end === s.end ? s : { ...s, end }
    })
    return roundPlanCoordinates(
      start === sourceDraft.start && steps.every((s, i) => s === sourceDraft.steps[i])
        ? sourceDraft
        : { ...sourceDraft, start, steps },
    )
  }, [sourceDraft, libraries])
  const { past = [], future = [] } = state.session
  // One checkpoint per pointer gesture or focused numeric field.
  const group = useRef<'new' | 'recorded' | null>(null)
  function snapshot() {
    return { plan: draft, index, control, robot: config, panel: panel === 'robot' ? 'robot' : 'steps' }
  }
  function checkpoint() {
    if (group.current === 'recorded') return
    if (group.current === 'new') group.current = 'recorded'
    state.update({ past: [...past.slice(-99), snapshot()], future: [] })
  }
  function save(next: Plan) {
    next = roundPlanCoordinates(next)
    if (JSON.stringify(next) === JSON.stringify(plan)) return
    checkpoint()
    state.update({ draft: next })
  }
  const [selectedIndex, select] = useState(-1),
    [selectedControl, pick] = useState(-1)
  const [collapsed, fold] = useState<number[]>([])
  const [panel, show] = useState('steps')
  const [share, setShare] = useState<{
    cls: string
    name: string
    point: Pose
    existing: boolean
    index: number
  } | null>(null)
  const [shareError, setShareError] = useState('')
  const [cursor, seek] = useState<number | null>(null),
    [playing, play] = useState(false)
  const drag = useRef<{ index: number; control: number; dx: number; dy: number; rotate: boolean } | null>(
    null,
  )
  const list = useRef<HTMLDivElement>(null)
  const { frames, preview } = useMemo(
    () => previewRoute(draft, state.session.doc),
    [draft, state.session.doc],
  )
  const segment = cursor === null ? undefined : preview.find((f) => cursor < f.to)
  const index = cursor === null ? selectedIndex : (segment?.index ?? frames.length - 1)
  const control = cursor === null ? selectedControl : -1
  const pose = poseBefore(draft, index + 1)
  const current = cursor === null || !preview.length ? pose : playback(preview, cursor)
  const { config, restore, settings, robot, goals, target, goal, goalNames, scale, unit, xy } = useRobot(
    storage,
    current.y,
    checkpoint,
  )
  const plan = useMemo(() => autoAim(draft, goals, target, robot.zero), [draft, goals, target, robot.zero])
  useEffect(() => {
    if (state.session.draft && draft !== state.session.draft) state.update({ draft })
    if (!state.session.doc) {
      const localPose = ({ shared: _shared, ...p }: Pose) => p
      const next = {
        ...draft,
        start: localPose(draft.start),
        steps: draft.steps.map((s) => (s.kind === 'drive' ? { ...s, end: localPose(s.end) } : s)),
      }
      if (JSON.stringify(next) !== JSON.stringify(local)) store(next)
    }
  }, [draft, state.session.draft, state.session.doc])
  const duration = preview.at(-1)?.to ?? 0
  const finished = cursor === duration
  const step = plan.steps[index]
  const drive = step?.kind === 'drive' ? step : null
  const point = drive?.controls[control] ?? pose
  const warnings = useMemo(
    () => frames.map((f) => f.samples.map((p) => collision(p, robot)).find(Boolean)),
    [frames, robot],
  )
  const { rotation, distance } = aim(current, goals[goal], robot.zero)
  const stepAim = aim(pose, goals[goalIndex(pose.y, target)], robot.zero)
  const hit = collision(current, robot)
  const { insetX, insetY, polygons } = useMemo(
    () => collisionAreas(current.heading, robot),
    [current.heading, robot],
  )
  const hasClearance = insetX * 2 < size && insetY * 2 < size
  function stepLabel(s: Step) {
    return s.kind === 'wait' && s.binding?.block.group === 'deadline' && s.binding.branch === 0
      ? t('Deadline', '时限')
      : labels[s.kind]
  }
  const labels = {
    drive: t('Drive', '行驶'),
    shoot: t('Shoot', '发射'),
    wait: t('Wait', '等待'),
    java: t('Java command', 'Java 指令'),
    turret: t('Turret', '炮台'),
    velocity: t('Flywheel', '飞轮'),
    panel: t('Panel', '挡板'),
    feed: t('Feed', '送球'),
    gateOpen: t('Open gate', '打开闸门'),
    gateClose: t('Close gate', '关闭闸门'),
    intake: t('Start intake', '开始收球'),
    stopIntake: t('Stop intake', '停止收球'),
    stopShooter: t('Stop flywheel', '停止飞轮'),
    up: t('Shovel up', '升起铲子'),
    down: t('Shovel down', '放下铲子'),
  }
  function edit(i: number, c = -1) {
    play(false)
    seek(null)
    select(i)
    pick(c)
    show('steps')
  }
  function replace(next: Plan) {
    group.current = null
    fold([])
    state.update({ draft: roundPlanCoordinates(next), past: [], future: [] })
    edit(-1)
  }
  function clearRoute() {
    fold([])
    save({ ...plan, steps: [] })
    edit(-1)
  }
  const clearLabel = t('Clear route', '清空路线')
  function travel(redo: boolean) {
    const target = (redo ? future : past).at(-1)
    if (!target) return
    group.current = null
    drag.current = null
    state.update({
      draft: roundPlanCoordinates(target.plan),
      past: redo ? [...past, snapshot()] : past.slice(0, -1),
      future: redo ? future.slice(0, -1) : [...future, snapshot()],
    })
    fold([])
    restore(target.robot)
    edit(target.index, target.control)
    show(target.panel)
  }
  const file = useAutoFile(state, plan, replace, show)
  const visiblePanel = file.locked ? 'java' : panel
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        !(e.metaKey || e.ctrlKey) ||
        e.key.toLowerCase() !== 'z' ||
        file.busy ||
        file.locked ||
        document.querySelector('dialog[open]')
      )
        return
      const el = e.target
      if (
        el instanceof Element &&
        el.closest(
          '.cm-editor,textarea,[contenteditable=true],input:not([type=number],[type=checkbox],[type=range])',
        )
      )
        return
      e.preventDefault()
      if (el instanceof HTMLInputElement) el.blur()
      travel(e.shiftKey)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })
  useEffect(() => {
    if (!playing) return
    let id = 0
    if (finished) {
      play(false)
      return
    }
    let previous = performance.now()
    function tick(now: number) {
      const elapsed = Math.max(0, now - previous)
      previous = now
      seek((ms) => Math.min(duration, (ms ?? 0) + elapsed * 1.25))
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, duration, finished])
  useEffect(() => {
    const box = list.current,
      selected = box?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!box || !selected) return
    const top = selected.getBoundingClientRect().top - box.getBoundingClientRect().top
    if (top < 0) box.scrollTop += top
    else if (top + selected.offsetHeight > box.clientHeight)
      box.scrollTop += top + selected.offsetHeight - box.clientHeight
  }, [index])
  function update(s: Step) {
    save({ ...plan, steps: plan.steps.map((v, i) => (i === index ? s : v)) })
    if (cursor !== null) edit(index, control)
  }
  function add(kind: Step['kind']) {
    save({ ...plan, steps: [...plan.steps, addStep(plan, kind)] })
    edit(plan.steps.length)
  }
  const { first, last } = blockRange(plan.steps, index)
  const grouped = last > first
  const sections = plan.steps.flatMap((s, i) => (s.section !== undefined ? [i] : []))
  function renameSection(at: number, section?: string) {
    const steps = plan.steps.slice()
    steps[at] = { ...steps[at], section }
    save({ ...plan, steps })
    if (section === undefined) fold(collapsed.filter((n) => n !== at))
  }
  function addSection() {
    const at = Math.max(0, first)
    edit(at)
    if (plan.steps[at].section === undefined) renameSection(at, t('New section', '新分段'))
    requestAnimationFrame(() =>
      list.current?.querySelector<HTMLInputElement>(`[data-section="${at}"]`)?.select(),
    )
  }
  function moveSection(at: number, direction: number) {
    const n = sections.indexOf(at)
    const steps = plan.steps.slice()
    const end = sections[n + 1] ?? steps.length
    const chunk = steps.splice(at, end - at)
    const dest = direction < 0 ? sections[n - 1] : (sections[n + 2] ?? plan.steps.length) - chunk.length
    steps.splice(dest, 0, ...chunk)
    fold([])
    save({ ...plan, steps })
    edit(dest)
  }
  function move(by: number) {
    const steps = plan.steps.slice()
    const block = steps.splice(first, last - first + 1)
    const insert =
      by < 0 ? blockRange(steps, first - 1).first : by > 0 ? blockRange(steps, first).last + 1 : first
    // Keep the heading in place when moving individual commands within a section.
    if (by && block[0].section !== undefined && by > 0 && steps[first].section === undefined) {
      steps[first] = { ...steps[first], section: block[0].section }
      block[0] = { ...block[0], section: undefined }
    } else if (by < 0 && steps[insert].section !== undefined && block[0].section === undefined) {
      block[0] = { ...block[0], section: steps[insert].section }
      steps[insert] = { ...steps[insert], section: undefined }
    } else if (!by && block[0].section !== undefined && steps[first] && steps[first].section === undefined) {
      steps[first] = { ...steps[first], section: block[0].section }
    }
    fold([])
    if (by) steps.splice(insert, 0, ...block)
    save({ ...plan, steps })
    edit(by ? insert + index - first : Math.min(first, steps.length - 1))
  }
  function setPoint(p: Partial<Pose>, i = index, c = control) {
    if (cursor !== null) edit(i, c)
    if (i < 0) return save({ ...plan, start: { ...plan.start, ...p } })
    const steps = plan.steps.slice(),
      s = steps[i]
    if (s.kind !== 'drive') return
    steps[i] =
      c < 0
        ? { ...s, end: { ...s.end, ...p } }
        : { ...s, controls: s.controls.map((v, j) => (j === c ? { ...v, ...p } : v)) }
    save({ ...plan, steps })
  }
  function coords(e: PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: ((e.clientX - r.left) * size) / r.width, y: ((r.bottom - e.clientY) * size) / r.height }
  }
  function begin(e: PointerEvent<SVGSVGElement>) {
    if (file.locked || file.busy || e.button !== 0 || !e.isPrimary) return
    const el = (e.target as SVGElement).closest<SVGElement>('[data-step]')
    const mouse = coords(e)
    const i = el ? Number(el.dataset.step) : index,
      c = el ? Number(el.dataset.control ?? -1) : control
    const s = plan.steps[i]
    if (s && s.kind !== 'drive') return
    const p = s?.kind === 'drive' ? (s.controls[c] ?? s.end) : plan.start
    edit(i, c)
    if ('shared' in p && p.shared) return
    group.current = 'new'
    drag.current = {
      index: i,
      control: c,
      dx: el ? p.x - mouse.x : 0,
      dy: el ? p.y - mouse.y : 0,
      rotate: el?.dataset.rotate === 'true',
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (!el) dragPoint(e)
  }
  function dragPoint(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d || !e.isPrimary) return
    const { x, y } = coords(e)
    if (d.rotate) {
      const p = poseBefore(plan, d.index + 1)
      setPoint({ heading: round(((Math.atan2(y - p.y, x - p.x) * 180) / Math.PI + 360) % 360) }, d.index)
    } else setPoint({ x: round(clamp(x + d.dx)), y: round(clamp(y + d.dy)) }, d.index, d.control)
  }
  function marker(p: Point, i: number, c = -1) {
    const selected = index === i && control === c && cursor === null
    return (
      <g key={c} data-step={i} data-control={c} transform={`translate(${p.x} ${size - p.y})`}>
        <circle
          r={selected ? 3.2 : 2.7}
          fill={selected ? '#ffda63' : c >= 0 ? '#bda8ff' : '#fff'}
          stroke="#142139"
          strokeWidth=".45"
        />
        <text textAnchor="middle" y="1.05" fontSize="3" fontWeight="750" fill="#142139">
          {i < 0 ? 'S' : c < 0 ? i + 1 : 'C' + (c + 1)}
        </text>
      </g>
    )
  }
  const editPose = !step || drive
  const sharedName = control < 0 ? pose.shared : undefined
  function openShare(existing: boolean) {
    setShareError('')
    setShare({
      cls: existing ? sharedName!.split('.')[0] : file.libraryClass,
      name: existing ? sharedName!.split('.')[1] : '',
      point: { ...pose },
      existing,
      index,
    })
  }
  const showRobot = cursor !== null || control < 0
  const poseIndex = plan.steps.slice(0, index + 1).findLastIndex((v) => v.kind === 'drive')
  return (
    <Page title={t('Auto planner', '自动路线')} actions={file.controls}>
      {share && (
        <Modal
          title={
            share.existing ? t('Edit shared pose', '编辑共享点位') : t('New shared pose', '新建共享点位')
          }
          onClose={() => setShare(null)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (!share.existing && file.shared.has(share.cls + '.' + share.name)) {
                setShareError(t('This name is already used.', '该名称已存在。'))
                return
              }
              const { cls, name, point, existing, index } = share
              if (!(await file.saveShared(cls, name, point, existing))) {
                setShareError(
                  t(
                    'Could not save. Check folder access or reopen the project.',
                    '保存失败，请检查文件夹权限或重新打开项目。',
                  ),
                )
                return
              }
              if (!existing) setPoint({ ...point, shared: cls + '.' + name }, index, -1)
              setShare(null)
            }}
          >
            <div className="body stack">
              <label className="field">
                {t('Name', '名称')}
                <input
                  required
                  autoFocus={!share.existing}
                  readOnly={share.existing}
                  pattern={share.existing ? undefined : '[A-Z][A-Z0-9_]*'}
                  placeholder="RED_START"
                  value={share.name}
                  onChange={(e) =>
                    setShare({ ...share, name: e.target.value.toUpperCase().replace(/ /g, '_') })
                  }
                />
              </label>
              <div className="autoFields sharedPoseFields">
                {xy(share.point, (p) => setShare({ ...share, point: { ...share.point, ...p } }), true)}
                <Numeric
                  label={t('Heading (°)', '朝向 (°)')}
                  value={share.point.heading}
                  min={-360}
                  max={360}
                  precision={1}
                  change={(heading) => setShare({ ...share, point: { ...share.point, heading } })}
                />
              </div>
              <p className="muted">
                <code>{share.cls}.java</code>
                <br />
                {t(
                  'Changes to shared poses apply to every route that uses them.',
                  '共享点位的修改会应用到所有引用它的路线。',
                )}
              </p>
              {shareError && (
                <p className="error" role="alert">
                  {shareError}
                </p>
              )}
            </div>
            <footer>
              <button className="primary" disabled={file.busy}>
                {share.existing ? t('Save changes', '保存修改') : t('Create pose', '创建点位')}
              </button>
            </footer>
          </form>
        </Modal>
      )}
      {file.error && (
        <p className="error" role="alert">
          {file.error}
        </p>
      )}
      <div
        className="autoLayout"
        inert={file.busy}
        onFocusCapture={(e) => {
          if (
            e.target instanceof HTMLTextAreaElement ||
            (e.target instanceof HTMLInputElement && ['number', 'text'].includes(e.target.type))
          )
            group.current = 'new'
        }}
        onBlurCapture={(e) => {
          if (
            (e.target instanceof HTMLTextAreaElement ||
              (e.target instanceof HTMLInputElement && ['number', 'text'].includes(e.target.type))) &&
            !drag.current
          )
            group.current = null
        }}
      >
        <Card className="autoMap">
          <svg
            viewBox={`0 0 ${size} ${size}`}
            role="img"
            aria-label={t('BIOBUZZ field', 'BIOBUZZ 场地')}
            onPointerDown={begin}
            onPointerMove={dragPoint}
            onLostPointerCapture={() => {
              drag.current = null
              group.current = null
            }}
          >
            <image href="/auto/biobuzz-dark.webp" x="-1.25" y="-1.25" width="144" height="144" />
            <g pointerEvents="none" aria-label={t('Blocked at current heading', '当前朝向的禁行区域')}>
              <path
                d={
                  `M 0 0 H ${size} V ${size} H 0 Z` +
                  (hasClearance
                    ? ` M ${insetX} ${insetY} H ${size - insetX} V ${size - insetY} H ${insetX} Z`
                    : '')
                }
                fill="#ff8177"
                fillOpacity=".16"
                fillRule="evenodd"
              />
              {hasClearance && (
                <rect
                  x={insetX}
                  y={insetY}
                  width={size - 2 * insetX}
                  height={size - 2 * insetY}
                  fill="none"
                  stroke="#ff9b89"
                  strokeWidth=".3"
                  strokeDasharray="1 1"
                />
              )}
              {polygons.map((polygon, i) => (
                <polygon
                  key={i}
                  points={polygon.map(([x, y]) => x + ',' + (size - y)).join(' ')}
                  fill="#ff8177"
                  fillOpacity=".22"
                  stroke="#ff9b89"
                  strokeWidth=".3"
                />
              ))}
            </g>
            {frames.map(
              ({ step: s, index: i, samples }) =>
                s.kind === 'drive' && (
                  <g key={i} fill="none">
                    {i === index && s.controls.length > 0 && (
                      <polyline
                        points={[samples[0], ...s.controls, s.end]
                          .map((p) => p.x + ',' + (size - p.y))
                          .join(' ')}
                        stroke="#ded5ff"
                        strokeWidth=".4"
                        strokeDasharray="1 1"
                      />
                    )}
                    <polyline
                      points={samples.map((p) => p.x + ',' + (size - p.y)).join(' ')}
                      stroke={i === index ? '#ffda63' : '#69e3ff'}
                      strokeWidth="1.1"
                      strokeLinecap="round"
                    />
                  </g>
                ),
            )}
            {goals.map(([x, y], i) => (
              <circle
                key={i}
                cx={x}
                cy={size - y}
                r={goal === i ? 1.7 : 1}
                fill={i < 2 ? '#ff8177' : '#80c1ff'}
                stroke="white"
                strokeWidth=".35"
              />
            ))}
            {showRobot && (
              <>
                <line
                  x1={current.x}
                  y1={size - current.y}
                  x2={goals[goal][0]}
                  y2={size - goals[goal][1]}
                  stroke="#fff"
                  strokeDasharray="2 1"
                  strokeWidth=".5"
                />
                <g
                  transform={`translate(${current.x} ${size - current.y}) rotate(${-current.heading})`}
                  data-step={cursor === null ? poseIndex : undefined}
                  pointerEvents={cursor === null ? 'auto' : 'none'}
                >
                  <rect
                    x={-robot.length / 2}
                    y={-robot.width / 2}
                    width={robot.length}
                    height={robot.width}
                    rx="1"
                    stroke={hit ? '#ff8478' : '#fff'}
                    strokeWidth=".65"
                    fill={hit ? '#de45396b' : '#347ef993'}
                  />
                  <path
                    d={`M ${robot.yOffset / 25.4} ${-robot.width / 2} v ${robot.width} M ${-robot.length / 2} ${-robot.xOffset / 25.4} h ${robot.length}`}
                    stroke="#fff"
                    strokeWidth=".25"
                    opacity=".8"
                  />
                  <g data-step={poseIndex} data-rotate="true" transform={`translate(${robot.length / 2} 0)`}>
                    <circle r="3.5" fill="transparent" />
                    <path d="M-2 -2.5 L2 0 -2 2.5Z" fill="#ffda63" />
                  </g>
                </g>
              </>
            )}
            {marker(plan.start, -1)}
            {frames.map(
              ({ step: s, index: i }) =>
                s.kind === 'drive' && (
                  <g key={i}>
                    {marker(s.end, i)}
                    {index === i && s.controls.map((p, c) => marker(p, i, c))}
                  </g>
                ),
            )}
          </svg>
          {!file.locked && (
            <div className="row autoPlayback">
              <button
                className="icon"
                disabled={!duration}
                aria-label={playing ? t('Pause', '暂停') : finished ? t('Replay', '重播') : t('Play', '播放')}
                onClick={() => {
                  if (playing) {
                    play(false)
                  } else {
                    if (cursor === null || finished) seek(0)
                    play(true)
                  }
                }}
              >
                {playing ? <Pause /> : <Play />}
              </button>
              <input
                aria-label={t('Playback', '播放进度')}
                type="range"
                min="0"
                max={duration}
                step="any"
                value={cursor ?? 0}
                disabled={!duration}
                onChange={(e) => {
                  play(false)
                  seek(+e.target.value)
                }}
              />
              <span title={file.native ? t('Estimated route time', '预计路线时间') : undefined}>
                {((cursor ?? 0) / 1000).toFixed(1)} / {(duration / 1000).toFixed(1)} s
              </span>
              <button
                className="icon"
                aria-label={t('End preview', '结束预览')}
                onClick={() => edit(index, control)}
              >
                <RotateCcw />
              </button>
            </div>
          )}
          <div className="between autoReadout">
            <div className="autoAim">
              <span>{goalNames[goal]}</span>
              <span>
                {(distance * scale).toFixed(1)} {unit}
              </span>
              <span>
                <Crosshair /> {distance ? rotation.toFixed(1) + '°' : '–'}
              </span>
            </div>
            {segment?.step.kind === 'wait' && (
              <button
                className="link"
                onClick={() => seek(segment.to)}
                aria-label={t('Skip wait', '跳过等待')}
              >
                <SkipForward />
                {t('Skip', '跳过')} {((segment.to - (cursor ?? 0)) / 1000).toFixed(1)} s
              </button>
            )}
            {showRobot && hit && (
              <strong>
                {hit === 'wall' ? t('Outside field', '越界') : t('Contact with ', '接触 ') + hit}
              </strong>
            )}
          </div>
        </Card>
        <div className="stack">
          <div className="autoTabs">
            {file.locked ? (
              <div className="autoEditNotice">{file.notice}</div>
            ) : (
              <Tabs
                items={[
                  ['steps', file.waypoints ? t('Waypoints', '点位') : t('Sequence', '指令')],
                  ['robot', t('Robot', '机器人')],
                  ['java', 'Java'],
                ]}
                active={visiblePanel}
                change={show}
              />
            )}
            {visiblePanel !== 'java' && (
              <div className="autoHistory">
                <button
                  className="icon"
                  title={t('Undo', '撤销') + ' (⌘Z)'}
                  aria-label={t('Undo', '撤销')}
                  aria-keyshortcuts="Meta+Z Control+Z"
                  disabled={!past.length}
                  onClick={() => travel(false)}
                >
                  <Undo2 />
                </button>
                <button
                  className="icon"
                  title={t('Redo', '重做') + ' (⌘⇧Z)'}
                  aria-label={t('Redo', '重做')}
                  aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
                  disabled={!future.length}
                  onClick={() => travel(true)}
                >
                  <Redo2 />
                </button>
                {visiblePanel === 'steps' && !file.waypoints && draft.steps.length > 0 && (
                  <button
                    className="link autoClear"
                    title={clearLabel}
                    aria-label={clearLabel}
                    onClick={clearRoute}
                  >
                    <Eraser />
                    <span>{clearLabel}</span>
                  </button>
                )}
              </div>
            )}
          </div>
          {visiblePanel === 'java' ? (
            file.editor
          ) : visiblePanel === 'robot' ? (
            settings
          ) : (
            <>
              <Card>
                {!file.waypoints && (
                  <div className="row autoAdd">
                    {(['drive', 'shoot', 'wait'] as const).map((k, i) => (
                      <button key={k} onClick={() => add(k)}>
                        {[<Route />, <Crosshair />, <Timer />][i]}
                        {labels[k]}
                      </button>
                    ))}
                    <button
                      onClick={addSection}
                      disabled={!plan.steps.length}
                      title={t('Start a section at the selected command', '在选中指令处开始分段')}
                    >
                      <ListTree />
                      {t('Section', '分段')}
                    </button>
                    <Pick
                      label={t('More actions', '更多指令')}
                      value={t('More', '更多')}
                      options={(['intake', 'stopIntake', 'stopShooter', 'down', 'up'] as const).map((k) => [
                        k,
                        labels[k],
                      ])}
                      change={(k) => add(k as Step['kind'])}
                    />
                  </div>
                )}
                <div className="autoSteps" ref={list}>
                  <button aria-pressed={index === -1} onClick={() => edit(-1)}>
                    <MapPin />
                    {t('Start', '起点')}
                    <span className="spacer" />
                    {`${Number((plan.start.x * scale).toFixed(1))}, ${Number((plan.start.y * scale).toFixed(1))}　${Number(plan.start.heading.toFixed(1))}°`}
                  </button>
                  {frames.map(({ step: s, index: i, to, from }) => {
                    const start = sections.findLast((n) => n <= i)
                    const hidden = start !== undefined && collapsed.includes(start)
                    const showStep = !hidden || (cursor !== null && index === i)
                    if (!showStep && start !== i) return null
                    const block = s.binding?.block
                    const group = block?.group
                    const previous = frames[i - 1]?.step.binding
                    const follow =
                      group && previous?.block === block && previous?.branch === s.binding?.branch
                    const time = to - from
                    return (
                      <Fragment key={i}>
                        {s.section !== undefined && (
                          <div className="autoSection">
                            <button
                              aria-expanded={!hidden}
                              aria-label={
                                hidden ? t('Expand section', '展开分段') : t('Collapse section', '折叠分段')
                              }
                              onClick={() =>
                                fold(hidden ? collapsed.filter((n) => n !== i) : [...collapsed, i])
                              }
                            >
                              {hidden ? <ChevronRight /> : <ChevronDown />}
                            </button>
                            <input
                              data-section={i}
                              aria-label={t('Section name', '分段名称')}
                              value={s.section}
                              onChange={(e) => renameSection(i, e.target.value)}
                              onBlur={(e) => {
                                if (!e.target.value.trim()) renameSection(i)
                              }}
                            />
                            <button
                              disabled={i === sections[0]}
                              aria-label={t('Move section up', '上移分段')}
                              onClick={() => moveSection(i, -1)}
                            >
                              <ArrowUp />
                            </button>
                            <button
                              disabled={i === sections.at(-1)}
                              aria-label={t('Move section down', '下移分段')}
                              onClick={() => moveSection(i, 1)}
                            >
                              <ArrowDown />
                            </button>
                            <button
                              aria-label={t('Remove heading', '移除标题')}
                              title={t('Remove heading', '移除标题')}
                              onClick={() => renameSection(i)}
                            >
                              <X />
                            </button>
                          </div>
                        )}
                        {showStep && (
                          <>
                            {group && block !== frames[i - 1]?.step.binding?.block && (
                              <div className="autoGroup">
                                <GitFork />
                                {group === 'sequence'
                                  ? t('Sequential', '顺序执行')
                                  : t('Parallel', '并行执行')}
                              </div>
                            )}
                            <button
                              className={group ? 'groupMember' : ''}
                              key={i}
                              aria-pressed={index === i}
                              onClick={() => edit(i)}
                            >
                              <b>{i + 1}</b>
                              {follow && <CornerDownRight aria-label={t('Then', '然后')} />}
                              {s.kind === 'drive' && s.name?.trim() ? (
                                <span className="autoSnippet" title={s.name}>
                                  {s.name}
                                </span>
                              ) : (
                                stepLabel(s)
                              )}
                              {warnings[i] && (
                                <strong className="autoWarning">
                                  {warnings[i] === 'wall' ? t('Wall', '围墙') : warnings[i]}
                                </strong>
                              )}
                              <span className="spacer" />
                              {s.kind === 'drive' ? (
                                `${Number((s.end.x * scale).toFixed(1))}, ${Number((s.end.y * scale).toFixed(1))}　${Number(s.end.heading.toFixed(1))}°`
                              ) : s.kind === 'shoot' ? (
                                (plan.steps[i] as typeof s).angle.toFixed(1) + '°'
                              ) : 'value' in s ? (
                                s.kind === 'turret' ? (
                                  s.value.toFixed(1) + '°'
                                ) : (
                                  s.value
                                )
                              ) : s.kind === 'java' ? (
                                <span className="autoSnippet">{s.code}</span>
                              ) : (
                                ''
                              )}
                              {time > 0 && !file.waypoints && <span>{round(time / 1000)} s</span>}
                            </button>
                          </>
                        )}
                      </Fragment>
                    )
                  })}
                </div>
              </Card>
              <Card
                key={index + ':' + control + ':' + step?.kind}
                title={step ? stepLabel(step) : t('Start', '起点')}
                actions={
                  step &&
                  !file.waypoints && (
                    <div className="row">
                      <button
                        className="icon"
                        aria-label={grouped ? t('Move group up', '上移指令组') : t('Move up', '上移')}
                        disabled={!first}
                        onClick={() => move(-1)}
                      >
                        <ArrowUp />
                      </button>
                      <button
                        className="icon"
                        aria-label={grouped ? t('Move group down', '下移指令组') : t('Move down', '下移')}
                        disabled={last === plan.steps.length - 1}
                        onClick={() => move(1)}
                      >
                        <ArrowDown />
                      </button>
                      <button
                        className={grouped ? 'link' : 'icon'}
                        aria-label={grouped ? t('Delete group', '删除指令组') : t('Delete', '删除')}
                        onClick={() => move(0)}
                      >
                        <Trash2 />
                        {grouped && t('Delete group', '删除指令组')}
                      </button>
                    </div>
                  )
                }
              >
                {drive && (
                  <div className="row autoPoints">
                    <button aria-pressed={control < 0} onClick={() => edit(index)}>
                      {t('End', '终点')}
                    </button>
                    {drive.controls.map((_, i) => (
                      <button key={i} aria-pressed={control === i} onClick={() => edit(index, i)}>
                        C{i + 1}
                      </button>
                    ))}
                    {!file.waypoints && drive.controls.length < 3 && (
                      <button
                        className="link"
                        onClick={() => {
                          const a = drive.controls.at(-1) ?? frames[index].origin,
                            b = drive.end
                          update({
                            ...drive,
                            controls: [
                              ...drive.controls,
                              { x: round((a.x + b.x) / 2), y: round((a.y + b.y) / 2) },
                            ],
                          })
                          pick(drive.controls.length)
                        }}
                      >
                        <Plus />
                        {t('Control', '控制点')}
                      </button>
                    )}
                    {!file.waypoints && control >= 0 && (
                      <button
                        className="icon"
                        aria-label={t('Remove control', '删除控制点')}
                        onClick={() => {
                          update({ ...drive, controls: drive.controls.filter((_, j) => j !== control) })
                          pick(-1)
                        }}
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                )}
                {editPose && (
                  <>
                    {control < 0 && file.shareAvailable && (
                      <div className="row autoPoints sharedPoseBar">
                        <Link2 />
                        <Pick
                          label={t('Pose', '点位')}
                          value={sharedName ?? ''}
                          options={[
                            ['', t('Local pose', '独立点位')],
                            ...Array.from(file.shared.keys(), (ref): [string, string] => [
                              ref,
                              [...file.shared.keys()].filter((key) => key.split('.')[1] === ref.split('.')[1])
                                .length > 1
                                ? ref
                                : ref.split('.')[1],
                            ]),
                          ]}
                          change={(name) => {
                            const shared = file.shared.get(name)
                            setPoint(shared ? { ...shared, shared: name } : { shared: undefined })
                          }}
                        />
                        <button className="link" onClick={() => openShare(!!sharedName)}>
                          {sharedName ? <Pencil /> : <Plus />}
                          {sharedName ? t('Edit shared', '编辑共享') : t('Save as shared', '保存为共享')}
                        </button>
                      </div>
                    )}
                    <div className="autoFields">
                      {xy(point, (p) => setPoint(p), true, !!sharedName)}
                      {control < 0 && (
                        <Numeric
                          label={t('Heading (°)', '朝向 (°)')}
                          value={pose.heading}
                          disabled={!!sharedName}
                          precision={1}
                          max={360}
                          change={(heading) => setPoint({ heading })}
                        />
                      )}
                      {drive && !file.waypoints && (
                        <>
                          {!drive.binding && (
                            <Numeric
                              integer
                              min={1}
                              label={t('Deadline (ms)', '时限 (ms)')}
                              value={drive.deadline}
                              change={(deadline) => update({ ...drive, deadline })}
                            />
                          )}
                          <Numeric
                            label={t('Max power', '最大功率')}
                            value={drive.power}
                            max={1}
                            change={(power) => update({ ...drive, power })}
                          />
                        </>
                      )}
                    </div>
                  </>
                )}
                {step?.kind === 'shoot' && (
                  <>
                    <div className="autoFields">
                      {step.binding ? (
                        <Numeric
                          label={t('Turret (°)', '炮台角 (°)')}
                          value={step.angle}
                          precision={1}
                          min={-180}
                          max={180}
                          change={(angle) => update({ ...step, angle })}
                        />
                      ) : (
                        <label className="field">
                          {t('Turret (°)', '炮台角 (°)')}
                          <output className="autoAngle">
                            <Crosshair />
                            {stepAim.distance ? step.angle.toFixed(1) : '–'}
                          </output>
                        </label>
                      )}
                      <Numeric
                        label={t('Spin-up (ms)', '预热 (ms)')}
                        integer
                        min={1}
                        value={step.ready}
                        change={(ready) => update({ ...step, ready })}
                      />
                      <Numeric
                        label={t('Fire (ms)', '发射 (ms)')}
                        integer
                        min={1}
                        value={step.fire}
                        change={(fire) => update({ ...step, fire })}
                      />
                      <Numeric
                        label={t('Feed power', '送球功率')}
                        max={1}
                        value={step.power}
                        change={(power) => update({ ...step, power })}
                      />
                      {step.velocity !== null && (
                        <Numeric
                          label={t('Velocity', '飞轮速度')}
                          max={10000}
                          value={step.velocity}
                          change={(velocity) => update({ ...step, velocity })}
                        />
                      )}
                      {(!step.binding || step.binding.params.some((p) => p.field === 'velocity')) && (
                        <label className="autoVelocity">
                          <input
                            type="checkbox"
                            checked={step.velocity === null}
                            onChange={(e) => update({ ...step, velocity: e.target.checked ? null : 1660 })}
                          />
                          VELOCITY
                        </label>
                      )}
                      {step.binding && (
                        <button
                          className="link"
                          disabled={!stepAim.distance}
                          onClick={() => update({ ...step, angle: round(stepAim.rotation) })}
                        >
                          <Crosshair />
                          {t('Use aim', '使用瞄准角')} {stepAim.rotation.toFixed(1)}°
                        </button>
                      )}
                    </div>
                  </>
                )}
                {step && 'value' in step && (
                  <div className="autoFields">
                    <Numeric
                      label={
                        step.kind === 'turret'
                          ? t('Angle (°)', '角度 (°)')
                          : step.kind === 'velocity'
                            ? t('Velocity', '飞轮速度')
                            : t('Power or position', '功率或位置')
                      }
                      min={step.kind === 'turret' ? -180 : 0}
                      max={step.kind === 'turret' ? 180 : step.kind === 'velocity' ? 10000 : 1}
                      value={step.value}
                      precision={step.kind === 'turret' ? 1 : undefined}
                      change={(value) => update({ ...step, value })}
                    />
                  </div>
                )}
                {step?.kind === 'java' && (
                  <div className="autoBlock">
                    <textarea
                      aria-label={t('Java command', 'Java 指令')}
                      rows={5}
                      spellCheck={false}
                      value={step.code}
                      onChange={(e) => update({ ...step, code: e.target.value })}
                    />
                  </div>
                )}
                {step?.kind === 'wait' && (
                  <div className="autoFields">
                    <Numeric
                      integer
                      min={1}
                      label={t('Time (ms)', '时长 (ms)')}
                      value={step.ms}
                      change={(ms) => update({ ...step, ms })}
                    />
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      </div>
    </Page>
  )
}
