import { blockRange } from './autoSequence.ts'
import { mask, readPlan, type Program } from './autoFile.ts'
import { timeline, type Plan } from './route.ts'

type Frame = ReturnType<typeof timeline>[number]
type Part = { drive?: Frame; action?: Frame; ms: number }
type Group = { type: string; depth: number; branches: Part[][] }
const duration = (parts: Part[]) => parts.reduce((sum, p) => sum + p.ms, 0)

// MK4 runs one drivetrain branch alongside intake, turret and shovel commands.
function combine({ type, branches }: Group): Part[] {
  if (type === 'SequentialCommandGroup') return branches.flat()
  const motion = branches.filter((branch) => branch.some((p) => p.drive))
  const limit = duration(branches[0] ?? [])
  if (type === 'ParallelDeadlineGroup' && limit > 0) {
    if (!motion.length) return [{ ms: limit }]
    const parts = motion.flat()
    // Preserve pauses between moves, e.g. two flower passes with a 300 ms wait.
    const moving = duration(parts.filter((p) => p.drive))
    const waiting = duration(parts) - moving
    if (waiting >= limit) return parts.map((p) => ({ ...p, ms: (p.ms * limit) / (moving + waiting) }))
    return parts.map((p) => (p.drive ? { ...p, ms: (p.ms * (limit - waiting)) / moving } : p))
  }
  const parts = motion.flat()
  const remaining = Math.max(0, ...branches.map(duration)) - duration(parts)
  return remaining > 0 ? [...parts, { ms: remaining }] : parts
}

function estimate(frame: Frame, power: number) {
  const { samples, origin, end } = frame
  const length = samples.reduce(
    (sum, p, i) => (i ? sum + Math.hypot(p.x - samples[i - 1].x, p.y - samples[i - 1].y) : 0),
    0,
  )
  const turn = Math.abs(((end.heading - origin.heading + 540) % 360) - 180)
  // Preview only. Allow for acceleration and settling below MK4's peak speed.
  return Math.round(200 + 1000 * Math.max(length / (48 * power), turn / 180))
}

function commands(doc: Program, frames: Frame[]) {
  const code = mask(doc.source)
  const constants = new Map<string, number>()
  for (const m of mask(doc.shared + '\n' + doc.source).matchAll(
    /\b(?:long|int)\s+(\w+)\s*=\s*([\d_]+)[lL]?\s*;/g,
  ))
    constants.set(m[1], Number(m[2].replaceAll('_', '')))
  const root: Group = { type: 'SequentialCommandGroup', depth: 0, branches: [] }
  const stack = [root]
  let depth = 0,
    index = 0
  // Only group parentheses affect scheduling. Count other calls to keep nesting
  // intact without evaluating user Java or changing any source offsets.
  const tokens =
    /new\s+(SequentialCommandGroup|ParallelDeadlineGroup|ParallelCommandGroup)\s*\(|new\s+WaitCommand\s*\(\s*([\w.]+)\s*\)|new\s+DriveCurrentToPoint\s*\(\s*follower\s*,[^)]*\)(?:\s*\.setMaxPower\(\s*([\d.]+)\s*\))?|[()]/g
  for (const m of code.matchAll(tokens)) {
    const parent = stack.at(-1)!
    if (m[1]) stack.push({ type: m[1], depth: ++depth, branches: [] })
    else if (m[2]) {
      const id = m[2].split('.').at(-1)!
      const ms = constants.get(id) ?? Number(id.replaceAll('_', '').replace(/[Ll]$/, ''))
      if (Number.isFinite(ms) && ms > 0) parent.branches.push([{ ms }])
    } else if (m[0] === '(') depth++
    else if (m[0] === ')') {
      if (stack.length > 1 && depth === parent.depth) {
        stack.pop()
        stack.at(-1)!.branches.push(combine(parent))
      }
      depth--
    } else {
      const drive = frames[index++]
      if (!drive) return []
      const power = Number(m[3])
      parent.branches.push([{ drive, ms: estimate(drive, power > 0 ? power : 1) }])
    }
  }
  return stack.length === 1 && index === frames.length ? combine(root) : []
}

function sequenceParts(plan: Plan, frames: Frame[]) {
  const parts: Part[] = []
  for (let i = 0; i < frames.length; i++) {
    const { last } = blockRange(plan.steps, i)
    const group = frames[i].step.binding?.block.group
    const branches: Part[][] = []
    for (let j = i; j <= last; j++) {
      const frame = frames[j],
        s = frame.step
      const branch = s.binding?.branch ?? 0
      const line = (branches[branch] ??= [])
      if (s.kind === 'drive') line.push({ drive: frame, ms: s.deadline || estimate(frame, s.power) })
      else if (frame.to > frame.from) line.push({ action: frame, ms: frame.to - frame.from })
    }
    if (group === 'parallel' || group === 'deadline')
      parts.push(
        ...combine({
          type: group === 'parallel' ? 'ParallelCommandGroup' : 'ParallelDeadlineGroup',
          depth: 0,
          branches,
        }),
      )
    else parts.push(...branches.flat())
    i = last
  }
  return parts
}

export function previewRoute(plan: Plan, doc?: Program) {
  const frames = timeline(plan)
  if (!doc || !frames.length || readPlan(doc)) return { frames, preview: frames }
  const preview: Frame[] = []
  let time = 0,
    position = plan.start,
    index = -1
  const parts = plan.sequence ? sequenceParts(plan, frames) : commands(doc, frames)
  for (const { drive, action, ms } of parts) {
    const from = time
    time += ms
    if (action) {
      preview.push({ ...action, from, to: time })
      index = action.index
    } else if (drive) {
      preview.push({ ...drive, from, to: time })
      index = drive.index
      position = drive.end
    } else {
      const last = preview.at(-1)
      if (!plan.sequence && last?.step.kind === 'wait') {
        last.to = time
        last.step.ms += ms
      } else
        preview.push({
          from,
          to: time,
          index,
          origin: position,
          end: position,
          samples: [],
          step: { kind: 'wait', ms },
        })
    }
  }
  return { frames, preview: preview.length ? preview : frames }
}
