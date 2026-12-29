import { parser } from '@lezer/java'
import type { SyntaxNode } from '@lezer/common'
import { mask, readPoints, lookupPose, type Program, type Sources } from './autoFile.ts'
import {
  actions,
  commandLines,
  sectionComment,
  driveComment,
  pose,
  poseFile,
  samePose,
  sharedPrefix,
  type Command,
  type Plan,
  type Point,
  type Pose,
  type Step,
} from './route.ts'

type Span = { from: number; to: number }
type Block = Span & {
  commandStart: number
  heading?: Span & { name: string }
  group?: 'parallel' | 'deadline' | 'sequence'
}
type Param = Span & { field: string; value: number | null }
export type JavaBinding = Span & {
  block: Block
  branch: number
  params: Param[]
  original: Command
  keys?: string[]
}
export type JavaSequence = {
  base: Program
  start: Pose
  from: number
  to: number
  indent: string
}
const compact = (text: string) => mask(text).replace(/\s/g, '')
const textOf = (source: string, node: Span) => source.slice(node.from, node.to)
const argumentsOf = (node: SyntaxNode) => {
  const children: SyntaxNode[] = []
  for (let n = node.firstChild; n; n = n.nextSibling)
    if (!['(', ')', ',', 'LineComment', 'BlockComment'].includes(n.name)) children.push(n)
  return children
}
const groupTypes = new Map<string, Block['group']>([
  ['ParallelCommandGroup', 'parallel'],
  ['ParallelDeadlineGroup', 'deadline'],
  ['SequentialCommandGroup', 'sequence'],
])

// The syntax tree gives us exact Java expression boundaries, including lambdas.
// Keep offsets into the original file so unrelated code and comments stay intact.
function mainSequence(source: string) {
  let list: SyntaxNode | undefined
  parser.parse(source).iterate({
    enter(n) {
      if (n.name !== 'ObjectCreationExpression' || list) return
      const node = n.node
      const type = node.getChild('TypeName')
      if (!type || textOf(source, type) !== 'SequentialCommandGroup') return
      const call = node.parent?.parent
      if (
        call?.name !== 'MethodInvocation' ||
        !textOf(source, call)
          .slice(0, node.from - call.from)
          .match(/\.schedule\s*\(\s*$/)
      )
        return
      list = node.getChild('ArgumentList') ?? undefined
    },
  })
  return list
}

export function importSequence(doc: Program): Plan | null {
  const { source } = doc
  const root = mainSequence(source)
  if (!root) return null
  const args = argumentsOf(root)
  const stop = args.pop()
  if (!stop || compact(textOf(source, stop)) !== 'newInstantCommand(this::stop)') return null
  const code = mask(source)
  const init = /setStartingPose\(\s*([\w.]+)\.copy\(\)/.exec(code)
  const constants = doc.shared + '\n' + (doc.library ?? '') + '\n' + doc.poses + '\n' + source
  const points = readPoints(constants, doc.library, doc.libraryClass)
  const lookup = (name: string) => lookupPose(points, name, doc)
  const start = init && lookup(init[1])
  if (!start) return null
  const waits = new Map<string, number>()
  for (const m of mask(constants).matchAll(/\b(?:long|int)\s+(\w+)\s*=\s*([\d_]+)[lL]?\s*;/g))
    waits.set(m[1], Number(m[2].replaceAll('_', '')))
  const from = root.from + 1
  const indent = source.includes('\r\n') ? '\r\n' : '\n'
  const space = indent + (source.slice(0, stop.from).split('\n').at(-1)?.match(/^\s*/)?.[0] || ' '.repeat(24))
  const steps: Step[] = []
  const raw = (node: Span) => textOf(source, node)
  const token = (node: Span) => compact(raw(node))
  function parameter(node: Span, field: string, re: RegExp): Param | undefined {
    const m = re.exec(textOf(code, node))
    if (!m) return
    const key = m[1]
    const value =
      field === 'velocity' && key === 'VELOCITY'
        ? null
        : (waits.get(key.split('.').at(-1)!) ?? Number(key.replaceAll('_', '').replace(/[Ll]$/, '')))
    if (value !== null && !Number.isFinite(value)) return
    const from = node.from + m.index + m[0].lastIndexOf(key)
    return { field, value, from, to: from + key.length }
  }
  const wait = (node: Span, field: string) => parameter(node, field, /WaitCommand\s*\(\s*([\w.]+)(?=\s*\))/)
  const angle = (node: Span) => parameter(node, 'angle', /turretToDegree\s*\(\s*([-\d.]+)(?=\s*\))/)
  const speed = (node: Span) => parameter(node, 'velocity', /velocityTarget\s*=\s*([\w.]+)(?=\s*\))/)
  const power = (node: Span) => parameter(node, 'power', /intakeFire\s*\(\s*([\d.]+)(?=\s*\))/)
  const is = (i: number, part: string) => args[i] && token(args[i]).startsWith(part)
  function shot(i: number) {
    if (
      !is(i, 'newInstantCommand(()->robot.shooter.turretToDegree(') ||
      !is(i + 1, 'newInstantCommand(()->robot.intake.gateOpen()')
    )
      return
    const turret = angle(args[i])
    let j = i + 2
    if (is(j, 'newInstantCommand(()->robot.shooter.panelTo(')) j++
    const velocity = is(j, 'newInstantCommand(()->velocityTarget=') ? speed(args[j]) : undefined
    if (velocity) j++
    if (
      !is(j, 'newWaitCommand(') ||
      !is(j + 1, 'newInstantCommand(()->robot.intake.intakeFire(') ||
      !is(j + 2, 'newWaitCommand(')
    )
      return
    const ready = wait(args[j], 'ready'),
      feed = power(args[j + 1]),
      fire = wait(args[j + 2], 'fire')
    if (!turret || !ready || !feed || !fire) return
    j += 3
    if (
      is(j, 'newInstantCommand(()->robot.intake.intakeStop()') &&
      is(j + 1, 'newInstantCommand(()->robot.intake.gateClose()')
    )
      j += 2
    const params = [turret, ready, feed, fire]
    if (velocity) params.push(velocity)
    const command: Command = {
      kind: 'shoot',
      angle: turret.value!,
      ready: ready.value!,
      fire: fire.value!,
      power: feed.value!,
      velocity: velocity?.value ?? null,
    }
    return { command, params, last: j - 1 }
  }
  function bind(
    command: Command,
    node: Span,
    block: Block,
    branch: number,
    params: Param[] = [],
    keys?: string[],
  ) {
    steps.push({
      ...command,
      binding: { block, branch, from: node.from, to: node.to, params, original: command, keys },
    })
  }
  function visit(node: SyntaxNode, block: Block, branch: number) {
    const type = node.getChild('TypeName')
    const group = type && groupTypes.get(raw(type))
    const list = node.getChild('ArgumentList')
    if (group && list) {
      if (!block.group) block.group = group
      const children = argumentsOf(list)
      if (children.length) {
        children.forEach((child, i) => visit(child, block, node.from === block.commandStart ? i : branch))
        return
      }
    }
    const key = token(node)
    const drive = /^newDriveCurrentToPoint\(follower,([\w.,]+)\)(?:\.setMaxPower\(([\d.]+)\))?$/.exec(key)
    if (drive) {
      const keys = drive[1].split(','),
        values = keys.map(lookup)
      if (keys.length <= 4 && values.every(Boolean)) {
        const end = values.pop()!
        const controls = values.map((p) => ({ x: p!.x, y: p!.y }))
        const label = /\/\/ Drive: ([^\r\n]+)\r?\n[ \t]*$/.exec(source.slice(block.from, node.from))
        bind(
          {
            kind: 'drive',
            ...(label && { name: label[1] }),
            end: { ...end },
            controls,
            deadline: 0,
            power: Number(drive[2] ?? 1),
          },
          label ? { from: node.from - label[0].length, to: node.to } : node,
          block,
          branch,
          [],
          keys,
        )
        return
      }
    }
    if (/^newWaitCommand\([\w.]+\)$/.test(key)) {
      const ms = wait(node, 'ms')
      if (ms && ms.value !== null) return bind({ kind: 'wait', ms: ms.value }, node, block, branch, [ms])
    }
    for (const kind of Object.keys(actions) as (keyof typeof actions)[]) {
      if (key === 'newInstantCommand(()->' + compact(actions[kind]) + ')')
        return bind({ kind }, node, block, branch)
    }
    if (key.startsWith('newInstantCommand(()->')) {
      const options = [
        ['turret', angle(node)],
        ['velocity', speed(node)],
        ['feed', power(node)],
        ['panel', parameter(node, 'value', /panelTo\s*\(\s*([\d.]+)(?=\s*\))/)],
      ] as const
      for (const [kind, param] of options)
        if (param && param.value !== null)
          return bind({ kind, value: param.value }, node, block, branch, [{ ...param, field: 'value' }])
    }
    bind({ kind: 'java', code: raw(node) }, node, block, branch)
  }
  let cursor = from
  for (let i = 0; i < args.length; i++) {
    const first = args[i],
      burst = shot(i)
    if (burst) i = burst.last
    const comma = code.indexOf(',', args[i].to)
    if (comma < 0 || comma >= stop.from) return null
    const block: Block = { from: cursor, to: comma, commandStart: first.from }
    const startIndex = steps.length
    if (burst) bind(burst.command, { from: first.from, to: args[i].to }, block, 0, burst.params)
    else visit(first, block, 0)
    // Only standalone headings immediately before a top-level command.
    const label = /\n[ \t]*(\/\/[ \t]*(?![ \t]|new\s|Drive:|\/)([^\r\n]+))\r?\n[ \t]*$/.exec(
      source.slice(cursor, first.from),
    )
    if (label && !/[;{}]$/.test(label[2].trim())) {
      const name = label[2].trim()
      const start = cursor + label.index + label[0].indexOf('//')
      block.heading = { name, from: start, to: first.from }
      steps[startIndex].section = name
    }
    cursor = comma + 1
  }
  return { start: { ...start }, steps, sequence: { base: doc, start, from, to: cursor, indent: space } }
}

export function blockRange(steps: Step[], index: number) {
  const block = steps[index]?.binding?.block
  let first = index,
    last = index
  if (block) {
    while (steps[first - 1]?.binding?.block === block) first--
    while (steps[last + 1]?.binding?.block === block) last++
  }
  return { first, last }
}

// Top-level expressions own their leading comments. Moving a group moves its
// whole source span, including delimiters and calls we don't interpret.
export function renderSequence(plan: Plan): Sources {
  const { base, from, to, indent, start } = plan.sequence!
  const { source, name } = base
  let poses = base.poses,
    head = source.slice(0, from)
  const fields: string[] = []
  const prefix = 'org.firstinspires.ftc.teamcode.constants.' + name + 'Poses.'
  let nextId = 0
  function reference(p: Point, old?: Point, ref?: string) {
    if (ref && old && samePose(p, old)) return ref
    if ('shared' in p && p.shared) return sharedPrefix + p.shared
    if (
      ref?.startsWith(prefix) &&
      /^POINT_\d+$/.test(ref.slice(prefix.length)) &&
      source.split(ref).length === 2
    ) {
      const pattern = new RegExp(
        '(public static final Pose ' + ref.slice(prefix.length) + ' = )new Pose[(][^;]+;',
      )
      if (pattern.test(poses)) {
        poses = poses.replace(pattern, '$1' + pose(p) + ';')
        return ref
      }
    }
    while (poses.includes('POINT_' + nextId + ' ')) nextId++
    const key = 'POINT_' + nextId++
    fields.push('public static final Pose ' + key + ' = ' + pose(p) + ';')
    return prefix + key
  }
  if (!samePose(start, plan.start)) {
    const m = /setStartingPose\(\s*([\w.]+)\.copy\(\)/.exec(mask(head))!
    const pos = m.index + m[0].lastIndexOf(m[1])
    head = head.slice(0, pos) + reference(plan.start, start, m[1]) + head.slice(pos + m[1].length)
  }
  function render(step: Step) {
    const b = step.binding
    const original = b?.original
    let text = b ? textOf(source, b) : ''
    if (step.kind === 'drive') {
      const old = original?.kind === 'drive' ? original : undefined
      const args = step.controls.map((p, i) => reference(p, old?.controls[i], b?.keys?.slice(0, -1)[i]))
      args.push(reference(step.end, old?.end, b?.keys?.at(-1)))
      const lineBreak = source.includes('\r\n') ? '\r\n' : '\n'
      const padding = b
        ? lineBreak +
          source
            .slice(0, b.from)
            .split('\n')
            .at(-1)!
            .match(/^[ \t]*/)![0]
        : indent + '        '
      const comment = driveComment(step.name, padding)
      if (old && old.power === step.power && args.join(',') === b?.keys?.join(',')) {
        if (old.name === step.name) return text
        return comment + text.replace(/^\/\/ Drive: [^\r\n]+\r?\n[ \t]*/, '')
      }
      const drive =
        'new DriveCurrentToPoint(follower, ' +
        args.join(', ') +
        ')' +
        (step.power === 1 ? '' : '.setMaxPower(' + step.power + ')')
      if (old) return comment + drive
      return (
        'new ParallelDeadlineGroup(new WaitCommand(' +
        step.deadline +
        '),' +
        indent +
        '        ' +
        comment +
        drive +
        ')'
      )
    }
    if (!b) return commandLines(step).join(',' + indent)
    if (step.kind === 'java') return step.code
    for (const param of [...b.params].sort((a, b) => b.from - a.from)) {
      const value = Reflect.get(step, param.field)
      if (value !== param.value)
        text = text.slice(0, param.from - b.from) + (value ?? 'VELOCITY') + text.slice(param.to - b.from)
    }
    return text
  }
  let body = ''
  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i],
      block = step.binding?.block
    if (!block) {
      body += indent + sectionComment(step.section, indent) + render(step) + ','
      continue
    }
    let pos = block.from
    if (block.heading?.name !== step.section) {
      body += source.slice(pos, block.heading?.from ?? block.commandStart)
      body += sectionComment(step.section, indent)
      pos = block.commandStart
    }
    const { last } = blockRange(plan.steps, i)
    for (let j = i; j <= last; j++) {
      const child = plan.steps[j],
        b = child.binding!
      body += source.slice(pos, b.from) + render(child)
      pos = b.to
    }
    body += source.slice(pos, block.to) + ','
    i = last
  }
  if (fields.length) {
    if (!poses) poses = poseFile(name, fields)
    else {
      if (!poses.includes('public final class ' + name + 'Poses {') || !poses.trimEnd().endsWith('}'))
        throw Error('Pose file conflict')
      const end = poses.lastIndexOf('}')
      poses = poses.slice(0, end) + '    ' + fields.join('\n    ') + '\n' + poses.slice(end)
    }
  }
  let result = head + body + source.slice(to)
  if (result !== source) {
    const imports = [
      ['ParallelDeadlineGroup', 'com.arcrobotics.ftclib.command.'],
      ['VELOCITY', 'static org.firstinspires.ftc.teamcode.constants.panelConstants.'],
      ['AUTO_PANEL', 'static org.firstinspires.ftc.teamcode.constants.panelConstants.'],
    ]
    for (const [id, path] of imports) {
      if (
        new RegExp('\\b' + id + '\\b').test(body) &&
        !source.includes('import ' + path + id + ';') &&
        !source.includes('import ' + path + '*;') &&
        !new RegExp('\\b' + id + '\\b').test(source)
      ) {
        result = result.replace(
          /^(import )/m,
          'import ' + path + id + ';' + (source.includes('\r\n') ? '\r\n' : '\n') + '$1',
        )
      }
    }
  }
  return { source: result, poses }
}
