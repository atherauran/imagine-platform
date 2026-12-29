import { useMemo, useState, useEffect, useLayoutEffect, lazy, Suspense } from 'react'
import { Download, FolderOpen, Save, FilePlus2, RefreshCw, Undo2, Copy } from 'lucide-react'
import { useI } from './store'
import { cache, cached } from './cache'
import { Modal, Card, Pick, Tabs } from './ui'
import {
  className,
  defaultName,
  readPlan,
  mapProgram,
  patchProgram,
  scan,
  loadProgram,
  commit,
  duplicateProgram,
  sharedPoints,
  sameLibraries,
  sharedPosesSource,
  saveSharedPoses,
  type Project,
  type Program,
  type Sources,
} from './autoFile'
import type { Robot } from './field'
import { importSequence, renderSequence } from './autoSequence'
import { generate, initial, sharedClass, type Plan, type Pose } from './route'
const JavaEditor = lazy(() => import('./JavaEditor'))

export function Numeric({
  label,
  value,
  change,
  min = 0,
  max = 2147483647,
  integer = false,
  precision,
  disabled = false,
}: {
  label: string
  value: number
  change: (n: number) => void
  min?: number
  max?: number
  integer?: boolean
  precision?: number
  disabled?: boolean
}) {
  const [draft, set] = useState<string>()
  return (
    <label className="field">
      {label}
      <input
        type="number"
        disabled={disabled}
        min={min}
        max={max}
        step={integer ? 1 : 'any'}
        value={draft ?? (precision === undefined ? value : Number(value.toFixed(precision)))}
        onChange={(e) => {
          const input = e.currentTarget
          set(input.value)
          if (input.value && input.validity.valid)
            change(
              precision === undefined ? input.valueAsNumber : Number(input.valueAsNumber.toFixed(precision)),
            )
        }}
        onBlur={() => set(undefined)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
    </label>
  )
}

const picker = window as Window & {
  showDirectoryPicker?: (options: object) => Promise<FileSystemDirectoryHandle>
}
type ProjectFolder = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
}
type LastAuto = { root: ProjectFolder; program?: string }
export type RobotSettings = {
  profile: string
  profiles: { name: string; robot: Robot }[]
  target: number
  goals: number[][]
}
type Snapshot = { plan: Plan; index: number; control: number; robot: RobotSettings; panel: string }
type Session = {
  project?: Project
  doc?: Program
  raw?: Sources
  draft?: Plan
  past?: Snapshot[]
  future?: Snapshot[]
}
const sessions = new Map<string, Session>()
const unsavedPrograms = new Set<string>()

function warnBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = true
}

export function useSession(key: string) {
  const [session, set] = useState<Session>(() => sessions.get(key) ?? {})
  function update(patch: Partial<Session>) {
    set((prev) => {
      const next = { ...prev, ...patch }
      sessions.set(key, next)
      return next
    })
  }
  return { session, update, cacheKey: 'last-project:' + key }
}

export function useAutoFile(
  state: ReturnType<typeof useSession>,
  plan: Plan,
  replace: (p: Plan) => void,
  show: (panel: string) => void,
) {
  const {
    cacheKey,
    session: { project, doc, raw },
    update,
  } = state
  const { t } = useI()
  const [error, report] = useState(''),
    [busy, setBusy] = useState(() => !project && !!picker.showDirectoryPicker)
  const [pending, setPending] = useState<LastAuto>()
  const [version, resetEditor] = useState(0)
  const [tab, switchTo] = useState<'source' | 'poses'>('source')
  const name = doc?.name ?? defaultName
  const native = useMemo(() => !!doc && !readPlan(doc), [doc])
  const waypoints = native && !plan.sequence
  const unmapped = useMemo(() => waypoints && !mapProgram(doc!), [waypoints, doc])
  const { output, conflict } = useMemo(() => {
    if (!doc || !native) return { output: generate(plan, name), conflict: false }
    try {
      const output = plan.sequence ? renderSequence(plan) : patchProgram(doc, plan)
      // Undoing the edit that created a companion file leaves it on disk.
      if (plan.sequence && !output.poses) output.poses = doc.poses
      return { output, conflict: false }
    } catch {
      return { output: doc, conflict: true }
    }
  }, [doc, native, name, plan])
  const emptyCommand = !raw && plan.steps.some((s) => s.kind === 'java' && !s.code.trim())
  const files = raw ?? output
  const baseline = doc ?? generate(initial, defaultName)
  const dirty = conflict || files.source !== baseline.source || files.poses !== baseline.poses
  // The session survives navigation away from Auto, so the warning must too.
  useLayoutEffect(() => {
    if (doc && dirty) unsavedPrograms.add(cacheKey)
    else unsavedPrograms.delete(cacheKey)
    if (unsavedPrograms.size) window.addEventListener('beforeunload', warnBeforeUnload)
    else window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [cacheKey, doc, dirty])
  const key = output.poses ? tab : 'source'
  const filename = key === 'source' ? name + '.java' : name + 'Poses.java'
  function discard() {
    return !dirty || confirm(t('Discard unsaved changes?', '放弃未保存的修改？'))
  }
  function open(next?: Program) {
    resetEditor((v) => v + 1)
    const full = next && (readPlan(next) ?? importSequence(next))
    const route = full || (next && mapProgram(next)?.plan)
    update({ doc: next, raw: undefined })
    replace(route ?? initial)
    switchTo('source')
    if (next && !full) show('java')
    report('')
  }
  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    report('')
    try {
      await task()
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        report(
          e instanceof DOMException && e.name === 'NotFoundError'
            ? t(
                'Choose the FTC project or TeamCode folder containing auto and constants.',
                '请选择包含 auto 和 constants 的 FTC 项目或 TeamCode 目录。',
              )
            : t(
                'File access failed. Check folder permissions and refresh.',
                '文件读写失败，请检查权限并刷新。',
              ),
        )
    } finally {
      setBusy(false)
    }
  }
  async function restore(last: LastAuto, signal?: AbortSignal) {
    const next = await scan(last.root)
    const program =
      last.program && next.names.includes(last.program) ? await loadProgram(next, last.program) : undefined
    if (signal?.aborted) return
    update({ project: next })
    setPending(undefined)
    if (program?.source) open(program)
    else if (last.program)
      report(
        t(
          'The last auto is missing or empty. Choose another program.',
          '上次打开的程序不存在或为空，请选择其他程序。',
        ),
      )
  }

  useEffect(() => {
    if (project || !picker.showDirectoryPicker) return
    const controller = new AbortController()
    const { signal } = controller
    async function resume() {
      const last = await cached<LastAuto>(cacheKey)
      if (!last || signal.aborted) return
      // Requesting access requires a click. Only check existing grants on refresh.
      const permission = await last.root.queryPermission({ mode: 'readwrite' })
      if (signal.aborted) return
      if (permission === 'granted') await restore(last, signal)
      else setPending(last)
    }
    resume()
      .catch(() => {
        if (!signal.aborted)
          report(
            t(
              'Could not reopen the last project. Choose its folder again.',
              '无法重新打开上次的项目，请重新选择文件夹。',
            ),
          )
      })
      .finally(() => {
        if (!signal.aborted) setBusy(false)
      })
    return () => controller.abort()
  }, [cacheKey])

  useEffect(() => {
    if (project) void cache<LastAuto>(cacheKey, { root: project.root as ProjectFolder, program: doc?.name })
  }, [cacheKey, project?.root, doc?.name])

  async function reconnect() {
    if (!pending) return
    if ((await pending.root.requestPermission({ mode: 'readwrite' })) !== 'granted') {
      report(t('Folder access is required to reopen this project.', '请允许访问文件夹以重新打开项目。'))
      return
    }
    if (pending.program && state.session.draft && !discard()) return
    await restore(pending)
  }

  async function connect() {
    const root = await picker.showDirectoryPicker!({ id: 'imagine-ftc', mode: 'readwrite' })
    const next = await scan(root)
    if (doc) {
      if (!discard()) return
      open()
    }
    setPending(undefined)
    update({ project: next })
  }
  async function load(selected: string) {
    if (!project || !selected || !discard()) return
    const next = await loadProgram(project, selected)
    if (!next.source)
      return report(t('File missing or empty. Refresh the project.', '文件不存在或为空，请刷新项目。'))
    update({ project: { ...project, libraries: next.libraries } })
    open(next)
  }
  const [creating, create] = useState(false)
  const [typed, typeName] = useState(defaultName)
  function startSaveAs() {
    report('')
    typeName(doc ? name + '_COPY' : defaultName)
    create(true)
  }
  async function save() {
    if (!project || emptyCommand || conflict) return
    let before = creating ? undefined : doc,
      next = files
    if (!before) {
      if (!creating) return startSaveAs()
      const id = className(typed.endsWith('.java') ? typed : typed + '.java')
      if (!id) return report(t('Use a class name like RED_LEFT_4.', '请使用 RED_LEFT_4 这样的类名。'))
      before = await loadProgram(project, id)
      if (!sameLibraries(before.libraries, project.libraries))
        return report(
          t('Shared poses changed on disk. Reopen the project.', '共享点位已在外部修改，请重新打开项目。'),
        )
      if (before.source || before.poses)
        return report(t('That program or pose file already exists.', '同名程序或点位文件已存在。'))
      next = doc ? duplicateProgram(files, doc.name, id) : generate(plan, id)
    }
    if (!next.source.trim() || (before.poses && !next.poses.trim()))
      return report(t('Cannot save an empty file.', '不能保存空文件。'))
    if (!(await commit(project, before, next)))
      return report(
        t(
          'Files changed on disk. Download your edits or reopen the program.',
          '文件已在外部修改，请下载修改或重新打开程序。',
        ),
      )
    create(false)
    const saved = { ...before, ...next }
    if (raw || (creating && doc)) {
      update({ doc: saved, raw: undefined })
      replace(readPlan(saved) ?? importSequence(saved) ?? mapProgram(saved)?.plan ?? initial)
      if (raw) show('java')
    } else update({ doc: saved })
    if (creating) update({ project: { ...project, names: [...project.names, before.name].sort() } })
  }
  function download() {
    const a = document.createElement('a')
    a.download = filename
    a.href = URL.createObjectURL(new Blob([files[key]], { type: 'text/plain' }))
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.key.toLowerCase() !== 's' ||
        e.altKey ||
        e.shiftKey ||
        document.querySelector('dialog[open]')
      )
        return
      e.preventDefault()
      if (e.repeat || busy) return
      if (project) {
        if (dirty || !doc) run(save)
      } else if (pending) run(reconnect)
      else if (picker.showDirectoryPicker) run(connect)
      else download()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })
  const controls = (
    <div className="row autoFiles">
      {creating && (
        <Modal
          title={doc ? t('Duplicate auto', '复制路线') : t('Save auto', '保存路线')}
          onClose={() => {
            create(false)
            report('')
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              run(save)
            }}
          >
            <div className="body stack">
              <label className="field">
                {t('Java class name', 'Java 类名')}
                <input
                  required
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  value={typed}
                  onChange={(e) => typeName(e.target.value.trim())}
                />
              </label>
              {className(typed.replace(/\.java$/, '') + '.java') && (
                <div className="stack autoPaths">
                  <code>auto/{typed.replace(/\.java$/, '')}.java</code>
                  {(!doc || files.poses) && <code>constants/{typed.replace(/\.java$/, '')}Poses.java</code>}
                </div>
              )}
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
            </div>
            <footer>
              <button className="primary" disabled={busy}>
                <Save />
                {doc ? t('Duplicate', '复制') : t('Save', '保存')}
              </button>
            </footer>
          </form>
        </Modal>
      )}
      {pending && (
        <button className="primary" disabled={busy} onClick={() => run(reconnect)}>
          <FolderOpen />
          <span>
            {t('Reconnect', '重新连接')} {pending.root.name}
          </span>
        </button>
      )}
      {picker.showDirectoryPicker ? (
        <button
          className={project || pending ? '' : 'primary'}
          disabled={busy}
          title={t('Choose project', '选择项目')}
          onClick={() => run(connect)}
        >
          <FolderOpen />
          <span>{project?.root.name ?? t('Open project', '打开项目')}</span>
        </button>
      ) : (
        <button onClick={download}>
          <Download />
          {filename}
        </button>
      )}
      {project && (
        <>
          <Pick
            label={t('Program', '程序')}
            value={doc?.name ?? t('Select auto', '选择程序')}
            options={project.names.map((n) => [n, n + '.java'])}
            change={(s) => run(() => load(s))}
          />
          <button
            className="icon"
            disabled={busy}
            title={t('Refresh list', '刷新列表')}
            onClick={() => run(async () => update({ project: await scan(project.root) }))}
          >
            <RefreshCw />
          </button>
        </>
      )}
      <button
        disabled={busy}
        onClick={() => {
          if (discard()) open()
        }}
      >
        <FilePlus2 />
        {t('New', '新建')}
      </button>
      {doc && (
        <button
          disabled={busy || conflict || emptyCommand}
          onClick={startSaveAs}
          title={t('Duplicate auto', '复制路线')}
          aria-label={t('Duplicate auto', '复制路线')}
        >
          <Copy />
          {t('Duplicate', '复制')}
        </button>
      )}
      {project && (
        <button
          className="primary"
          disabled={busy || emptyCommand || conflict || (!dirty && !!doc)}
          onClick={() => run(save)}
        >
          <Save />
          {t('Save', '保存')}
        </button>
      )}
    </div>
  )
  const editor = (
    <Card
      className="autoCode"
      title={
        output.poses ? (
          <Tabs
            small
            items={[
              ['source', t('Program', '程序')],
              ['poses', t('Poses', '点位')],
            ]}
            active={key}
            change={switchTo}
          />
        ) : (
          filename
        )
      }
      actions={
        <div className="row">
          {raw && (
            <button
              className="link"
              onClick={() => {
                if (confirm(t('Discard Java edits?', '放弃 Java 修改？'))) {
                  resetEditor((v) => v + 1)
                  update({ raw: undefined })
                }
              }}
            >
              <Undo2 />
              {t('Revert', '还原')}
            </button>
          )}
          <button className="link" title={filename} onClick={download}>
            <Download />
            {t('Download', '下载')}
          </button>
        </div>
      }
    >
      <div inert={busy}>
        <Suspense fallback={null}>
          <JavaEditor
            key={name + key + version}
            value={files[key]}
            locked={!doc}
            change={(text) => {
              const next = { ...files, [key]: text }
              update({ raw: next.source === output.source && next.poses === output.poses ? undefined : next })
            }}
          />
        </Suspense>
      </div>
    </Card>
  )
  async function saveShared(cls: string, name: string, p: Pose, existing: boolean) {
    if (!project || busy) return false
    let success = false
    await run(async () => {
      const library = sharedPosesSource(project.libraries[cls] ?? '', name, p, existing, cls)
      if (!(await saveSharedPoses(project, cls, library))) {
        report(
          t('Shared poses changed on disk. Reopen the project.', '共享点位已在外部修改，请重新打开项目。'),
        )
        return
      }
      const libraries = { ...project.libraries, [cls]: library }
      update({ project: { ...project, libraries }, ...(doc && { doc: { ...doc, libraries } }) })
      success = true
    })
    return success
  }
  return {
    shared: sharedPoints(project?.libraries),
    libraryClass: project?.libraryClass ?? sharedClass,
    shareAvailable: !!project,
    saveShared,
    controls,
    editor,
    error: creating
      ? ''
      : emptyCommand
        ? t('Enter a Java command or delete the step.', '请填写 Java 指令或删除此步骤。')
        : conflict
          ? t('Pose file conflict. Reopen the program.', '点位文件冲突，请重新打开。')
          : error,
    busy,
    native,
    waypoints,
    locked: !!raw || unmapped,
    notice: raw
      ? t('Save or revert Java edits to update the field.', '保存或还原 Java 修改后更新场地。')
      : unmapped
        ? t('Java only. No recognized route.', '未识别路线，仅支持 Java 编辑。')
        : '',
  }
}
