import {
  generate,
  actions,
  pose,
  poseFile,
  samePose,
  sharedClass,
  sharedPrefix,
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
    name === 'Override' ||
    name === sharedClass
  )
    return null
  return name
}

export type Sources = { source: string; poses: string }
type Libraries = Record<string, string>
export type Program = Sources & { name: string; libraries: Libraries }
const clean = (s: string) => s.replaceAll('\r\n', '\n')
export const mask = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\.|[^"\\])*"/g, (m) => ' '.repeat(m.length))

function resolveReference<T>(source: string, qualified: Map<string, T>, local = new Map<string, T>()) {
  const imports = [...mask(source).matchAll(/\bimport\s+static\s+([\w.]+\*?)\s*;/g)]
    .map((m) => m[1])
    .filter((ref) => ref.startsWith(sharedPrefix))
    .map((ref) => ref.slice(sharedPrefix.length))
  return (ref: string) => {
    if (ref.includes('.')) return qualified.get(ref.replace(sharedPrefix, ''))
    if (local.has(ref)) return local.get(ref)
    const explicit = imports.filter((id) => id.endsWith('.' + ref))
    const candidates = explicit.length
      ? explicit
      : imports.filter((id) => id.endsWith('.*')).map((id) => id.slice(0, -1) + ref)
    const values = [...new Set(candidates)].filter((id) => qualified.has(id))
    return values.length === 1 ? qualified.get(values[0]) : undefined
  }
}

function readPoints(source: string, shared = new Map<string, Pose>()) {
  const points = new Map<string, Pose>()
  for (const match of mask(source).matchAll(
    /\bPose\s+(\w+)\s*=\s*new\s+Pose\(\s*([\d.-]+)\s*,\s*([\d.-]+)\s*(?:,\s*Math\.toRadians\(\s*([\d.-]+)\s*\)\s*)?\)\s*;/g,
  )) {
    const [, key, x, y, h] = match
    if ([+x, +y, Number(h ?? 0)].every(Number.isFinite))
      points.set(key, { x: +x, y: +y, heading: Number(h ?? 0) })
  }
  const lookup = resolveReference(source, shared)
  for (const [, key, ref] of mask(source).matchAll(/\bPose\s+(\w+)\s*=\s*([\w.]+)\s*;/g)) {
    const p = lookup(ref)
    if (p) points.set(key, p)
  }
  return points
}

function libraryPoints(source: string, cls: string) {
  const points = readPoints(source)
  const result = new Map<string, Pose>()
  for (const [, modifiers, name] of mask(source).matchAll(
    /\b((?:(?:public|static|final)\s+)+)Pose\s+(\w+)\s*=/g,
  )) {
    if (!modifiers.includes('public') || !modifiers.includes('static')) continue
    const p = points.get(name)
    const ref = cls + '.' + name
    if (p) result.set(ref, { ...p, shared: ref })
  }
  return result
}

export function sharedPoints(libraries: Libraries = {}) {
  return new Map(Object.entries(libraries).flatMap(([cls, source]) => [...libraryPoints(source, cls)]))
}

export function poseLookup(doc: Program) {
  const points = sharedPoints(doc.libraries)
  const companion = readPoints(doc.poses, points)
  for (const [name, p] of companion) points.set(doc.name + 'Poses.' + name, p)
  const local = readPoints(doc.source, points)
  for (const [name, p] of local) points.set(doc.name + '.' + name, p)
  return resolveReference(doc.source, points, local)
}

export function waitLookup(doc: Program) {
  function readWaits(source: string) {
    return [...mask(source).matchAll(/\b(?:long|int)\s+(\w+)\s*=\s*([\d_]+)[lL]?\s*;/g)].map(
      (m): [string, number] => [m[1], Number(m[2].replaceAll('_', ''))],
    )
  }
  const qualified = new Map(
    Object.entries(doc.libraries).flatMap(([cls, source]) =>
      readWaits(source).map(([name, value]): [string, number] => [cls + '.' + name, value]),
    ),
  )
  const local = new Map(readWaits(doc.source))
  for (const [name, value] of local) qualified.set(doc.name + '.' + name, value)
  return resolveReference(doc.source, qualified, local)
}

function declaresClass(source: string, name: string) {
  return new RegExp('\\bclass\\s+' + name + '\\b').test(mask(source))
}

export function sharedPosesSource(
  source: string,
  name: string,
  p: Pose,
  existing: boolean,
  libraryClass = sharedClass,
) {
  if (!(existing ? /^[A-Za-z_]\w*$/ : /^[A-Z][A-Z0-9_]*$/).test(name)) throw Error('Invalid shared pose name')
  const declaration = 'public static final Pose ' + name + ' = ' + pose(p) + ';'
  const points = libraryPoints(source, libraryClass)
  if (existing !== points.has(libraryClass + '.' + name)) throw Error('Shared pose name conflict')
  if (!source) return poseFile('', [declaration], libraryClass)
  if (!declaresClass(source, libraryClass)) throw Error('Shared pose file conflict')
  if (existing) {
    const match = new RegExp(
      '(\\b(?:(?:public|static|final)\\s+)+Pose\\s+' + name + '\\s*=\\s*)new\\s+Pose\\s*\\([^;]+;',
    ).exec(mask(source))
    if (!match) throw Error('Shared pose definition conflict')
    const from = match.index + match[1].length
    return source.slice(0, from) + pose(p) + ';' + source.slice(match.index + match[0].length)
  }
  if (new RegExp('\\b' + name + '\\b').test(mask(source))) throw Error('Shared pose name conflict')
  const end = mask(source).lastIndexOf('}')
  if (end < 0) throw Error('Shared pose file conflict')
  const nl = source.includes('\r\n') ? '\r\n' : '\n'
  return source.slice(0, end) + '    ' + declaration + nl + source.slice(end)
}

export function duplicateProgram(files: Sources, oldName: string, newName: string): Sources {
  function rename(text: string) {
    const changes = [...mask(text).matchAll(/\b[A-Za-z_]\w*\b/g)].filter(
      (m) => m[0] === oldName || m[0] === oldName + 'Poses',
    )
    for (const m of changes.reverse())
      text = text.slice(0, m.index) + newName + m[0].slice(oldName.length) + text.slice(m.index + m[0].length)
    return text
  }
  const source = rename(files.source)
  if (!new RegExp('\\bclass\\s+' + newName + '\\b').test(mask(source)))
    throw Error('Program class does not match its file name')
  return {
    source: source.replace(/(@Autonomous\s*\([^)]*?\bname\s*=\s*)"[^"]*"/, '$1"' + newName + '"'),
    poses: rename(files.poses),
  }
}

// Only use the full sequence editor if both files can be regenerated losslessly.
export function readPlan({ source, poses, name, libraries }: Program): Plan | null {
  const points = readPoints(poses, sharedPoints(libraries)),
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
    lookup = poseLookup(doc)
  const refs: Ref[] = []
  function resolve(key: string, from: number, heading: boolean) {
    const point = lookup(key)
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
    if (samePose(ref.point, p)) continue
    if ('shared' in p && p.shared) {
      source = source.slice(0, ref.from) + sharedPrefix + p.shared + source.slice(ref.to)
      continue
    }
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
export type Project = {
  root: Dir
  auto: Dir
  constants: Dir
  names: string[]
  libraries: Libraries
  libraryClass: string
}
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
  const libraries = await readLibraries(constants, names)
  const libraryClass = await choosePoseLibrary(libraries, auto, names)
  return { root, auto, constants, names: names.sort(), libraries, libraryClass }
}

async function readLibraries(constants: Dir, names: string[]) {
  const entries: [string, string][] = []
  for await (const entry of constants.values()) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.java')) continue
    const cls = entry.name.slice(0, -5)
    if (!/^[A-Za-z_]\w*$/.test(cls) || names.some((name) => cls === name + 'Poses')) continue
    const source = await read(constants, entry.name)
    if (declaresClass(source, cls)) entries.push([cls, source])
  }
  return Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b))) as Libraries
}

async function choosePoseLibrary(libraries: Libraries, auto: Dir, names: string[]) {
  if (sharedClass in libraries) return sharedClass
  const candidates = Object.keys(libraries).filter((cls) => libraryPoints(libraries[cls], cls).size)
  const preferred =
    candidates.find((cls) => cls === 'AutoConstRed') ?? candidates.find((cls) => /auto/i.test(cls))
  if (preferred) return preferred
  for (const name of names) {
    const source = mask(await read(auto, name + '.java'))
    const imported = candidates.find((cls) => source.includes(sharedPrefix + cls + '.'))
    if (imported) return imported
  }
  return candidates[0] ?? sharedClass
}

export function sameLibraries(a: Libraries, b: Libraries) {
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([cls, source]) => b[cls] === source)
  )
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
  const [source, poses, libraries] = await Promise.all([
    read(project.auto, name + '.java'),
    read(project.constants, name + 'Poses.java'),
    readLibraries(project.constants, [...project.names, name]),
  ])
  return { name, source, poses, libraries }
}
async function write(dir: Dir, file: string, content: string) {
  const stream = await (await dir.getFileHandle(file, { create: true })).createWritable()
  await stream.write(content)
  await stream.close()
}

export async function saveSharedPoses(project: Project, cls: string, next: string) {
  const filename = cls + '.java'
  if ((await read(project.constants, filename)) !== (project.libraries[cls] ?? '')) return false
  await write(project.constants, filename, next)
  return true
}

export async function commit(project: Project, before: Program, next: Sources) {
  const { name } = before
  const disk = await loadProgram(project, name)
  if (
    disk.source !== before.source ||
    disk.poses !== before.poses ||
    !sameLibraries(disk.libraries, before.libraries)
  )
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
