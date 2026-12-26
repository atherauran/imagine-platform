import {
  generate,
  actions,
  pose,
  poseFile,
  initial,
  type Plan,
  type Point,
  type Pose,
  type Step,
} from './route.ts'

export const defaultName = 'IMAGINE_AUTO'
const importedNames = new Set(
  Array.from(generate(initial, defaultName).source.matchAll(/\.(\w+);$/gm), (m) => m[1]),
)
export function className(filename: string) {
  const name = filename.replace(/\.java$/, '')
  // Require a conventional uppercase initial to exclude Java keywords.
  if (
    filename !== name + '.java' ||
    !/^[_A-Z][a-zA-Z0-9_]*$/.test(name) ||
    name === '_' ||
    importedNames.has(name) ||
    name === 'Math' ||
    name === 'Override'
  )
    return null
  return name
}

export type Sources = { source: string; poses: string }
export type Program = Sources & { name: string; shared: string }
const clean = (s: string) => s.replaceAll('\r\n', '\n')
export const mask = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\.|[^"\\])*"/g, (m) => ' '.repeat(m.length))
export function readPoints(source: string) {
  const points = new Map<string, Pose>()
  for (const match of mask(source).matchAll(
    /\bPose\s+(\w+)\s*=\s*new\s+Pose\(\s*([\d.-]+)\s*,\s*([\d.-]+)\s*(?:,\s*Math\.toRadians\(\s*([\d.-]+)\s*\)\s*)?\)\s*;/g,
  )) {
    const [, key, x, y, h] = match
    if ([+x, +y, Number(h ?? 0)].every(Number.isFinite))
      points.set(key, { x: +x, y: +y, heading: Number(h ?? 0) })
  }
  return points
}

// Only use the full sequence editor if both files can be regenerated losslessly.
export function readPlan({ source, poses, name }: Program): Plan | null {
  const points = readPoints(poses),
    start = points.get('START')
  if (
    !start ||
    !source.includes('import static org.firstinspires.ftc.teamcode.constants.' + name + 'Poses.*;')
  )
    return null
  const steps: Step[] = []
  const lines = clean(source)
    .split('new SequentialCommandGroup(')[1]
    ?.split('new InstantCommand(this::stop)')[0]
    .trim()
    .split('\n')
    .map((s) => s.trim())
    .map((s) => (s.startsWith('//') ? s : s.replace(/,$/, '')))
  if (!lines) return null
  lines.splice(-3)
  const arg = (s: string, method: string) => Number(s?.split(method + '(')[1]?.split(')')[0])
  for (let i = 0; i < lines.length; i++) {
    const section = lines[i].startsWith('// ') ? lines[i++].slice(3) : undefined
    const line = lines[i]
    if (!line) return null
    if (line === 'new ParallelDeadlineGroup(') {
      const deadline = arg(lines[++i], 'WaitCommand')
      const label = lines[++i]?.match(/^\/\/ Drive: (.+)$/)
      if (label) i++
      const drive = lines[i]
      const keys = drive?.match(/PATH_\d+_(?:END|C\d+)/g)
      if (!keys || keys.length > 4 || !keys.every((k) => points.has(k))) return null
      const end = points.get(keys.pop()!)!
      const controls = keys.map((k) => {
        const { x, y } = points.get(k)!
        return { x, y }
      })
      steps.push({
        kind: 'drive',
        ...(label && { name: label[1] }),
        end,
        controls,
        deadline,
        power: drive.includes('setMaxPower') ? arg(drive, 'setMaxPower') : 1,
      })
      i++
    } else if (line.includes('turretToDegree')) {
      const value = lines[i + 3]?.match(/velocityTarget = ([^)]+)/)?.[1]
      steps.push({
        kind: 'shoot',
        angle: arg(line, 'turretToDegree'),
        velocity: value === 'VELOCITY' ? null : Number(value),
        ready: arg(lines[i + 4], 'WaitCommand'),
        power: arg(lines[i + 5], 'intakeFire'),
        fire: arg(lines[i + 6], 'WaitCommand'),
      })
      i += 8
    } else if (line.startsWith('new WaitCommand(')) steps.push({ kind: 'wait', ms: arg(line, 'WaitCommand') })
    else {
      const kind = (Object.keys(actions) as (keyof typeof actions)[]).find((k) => line.includes(actions[k]))
      if (!kind) return null
      steps.push({ kind })
    }
    if (section) steps.at(-1)!.section = section
  }
  const plan = { start, steps },
    next = generate(plan, name)
  return next.source === clean(source) && next.poses === clean(poses) ? plan : null
}

// Handwritten MK4 autos can contain nested parallel groups. Keep every command
// intact and bind the field only to named arguments in the original source.
type Ref = { key: string; from: number; to: number; point: Point }
export function mapProgram(doc: Program) {
  const code = mask(doc.source),
    points = readPoints(doc.shared + '\n' + doc.poses + '\n' + doc.source)
  const refs: Ref[] = []
  function resolve(key: string, from: number, heading: boolean) {
    const point = points.get(key.split('.').at(-1)!)
    if (!point) return
    refs.push({ key, from, to: from + key.length, point: heading ? point : { x: point.x, y: point.y } })
    return { ...point }
  }
  const init = /setStartingPose\(\s*([\w.]+)\.copy\(\)/.exec(code)
  if (!init) return null
  const start = resolve(init[1], init.index + init[0].lastIndexOf(init[1]), true)
  if (!start) return null
  const plan: Plan = { start, steps: [] }
  for (const drive of code.matchAll(/new\s+DriveCurrentToPoint\s*\(\s*follower\s*,\s*([^)]+)\)/g)) {
    const args = drive[1],
      tokens = [...args.matchAll(/[\w.]+/g)]
    if (args.replace(/[\w.,\s]/g, '') || !tokens.length || tokens.length > 4) return null
    const values = tokens.map((m, i) =>
      resolve(m[0], drive.index + drive[0].length - 1 - args.length + m.index, i === tokens.length - 1),
    )
    const end = values.pop()
    if (!end || values.some((p) => !p)) return null
    plan.steps.push({
      kind: 'drive',
      controls: values.map((p) => ({ x: p!.x, y: p!.y })),
      end,
      deadline: 2000,
      power: 1,
    })
  }
  return { plan, refs }
}

export function patchProgram(doc: Program, plan: Plan): Sources {
  const map = mapProgram(doc)
  if (!map) return doc
  const values = [
    plan.start,
    ...plan.steps.flatMap((s) => (s.kind === 'drive' ? [...s.controls, s.end] : [])),
  ]
  if (values.length !== map.refs.length) throw Error('Route structure changed')
  let { source, poses } = doc
  const fields: string[] = []
  const prefix = 'org.firstinspires.ftc.teamcode.constants.' + doc.name + 'Poses.'
  for (let i = map.refs.length - 1; i >= 0; i--) {
    const ref = map.refs[i],
      p = values[i]
    if (pose(ref.point) === pose(p)) continue
    const key = 'POINT_' + i
    const declaration = 'public static final Pose ' + key + ' = ' + pose(p) + ';'
    if (ref.key === prefix + key) {
      const pattern = new RegExp('public static final Pose ' + key + ' = new Pose[(][^;]+;')
      if (!pattern.test(poses)) throw Error('Unknown pose definition')
      poses = poses.replace(pattern, declaration)
    } else {
      if (poses.includes(' ' + key + ' =')) throw Error('Pose name conflict')
      fields.unshift(declaration)
      source = source.slice(0, ref.from) + prefix + key + source.slice(ref.to)
    }
  }
  if (fields.length) {
    if (!poses) poses = poseFile(doc.name, fields)
    else {
      if (!poses.includes('public final class ' + doc.name + 'Poses {') || !poses.trimEnd().endsWith('}'))
        throw Error('Pose file conflict')
      poses = poses.replace(/}\s*$/, '    ' + fields.join('\n    ') + '\n}\n')
    }
  }
  return { source, poses }
}

type Dir = FileSystemDirectoryHandle
export type Project = { root: Dir; auto: Dir; constants: Dir; names: string[] }
export async function scan(root: Dir): Promise<Project> {
  let dir = root
  if (dir.name !== 'TeamCode') dir = await dir.getDirectoryHandle('TeamCode')
  for (const part of 'src/main/java/org/firstinspires/ftc/teamcode'.split('/'))
    dir = await dir.getDirectoryHandle(part)
  const auto = await dir.getDirectoryHandle('auto'),
    constants = await dir.getDirectoryHandle('constants')
  const names: string[] = []
  for await (const entry of auto.values())
    if (entry.kind === 'file' && entry.name.endsWith('.java')) names.push(entry.name.slice(0, -5))
  return { root, auto, constants, names: names.sort() }
}
async function read(dir: Dir, file: string) {
  try {
    return await (await (await dir.getFileHandle(file)).getFile()).text()
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotFoundError') return ''
    throw e
  }
}
export async function loadProgram(project: Project, name: string): Promise<Program> {
  const [source, poses, shared] = await Promise.all([
    read(project.auto, name + '.java'),
    read(project.constants, name + 'Poses.java'),
    read(project.constants, 'AutoConstRed.java'),
  ])
  return { name, source, poses, shared }
}
async function write(dir: Dir, file: string, content: string) {
  const stream = await (await dir.getFileHandle(file, { create: true })).createWritable()
  await stream.write(content)
  await stream.close()
}

export async function commit(project: Project, before: Program, next: Sources) {
  const { name } = before
  const disk = await loadProgram(project, name)
  if (disk.source !== before.source || disk.poses !== before.poses || disk.shared !== before.shared)
    return false
  const poseName = name + 'Poses.java'
  const changed = next.poses !== before.poses
  if (changed) await write(project.constants, poseName, next.poses)
  try {
    if (next.source !== before.source) await write(project.auto, name + '.java', next.source)
  } catch (e) {
    if (changed && (await read(project.constants, poseName)) === next.poses) {
      if (before.poses) await write(project.constants, poseName, before.poses)
      else await project.constants.removeEntry(poseName)
    }
    throw e
  }
  return true
}
