import { size, round, type Plan, type Pose } from './route.ts'

// Width estimated from RED_START and the wall. Pod offsets from MK4 Drivetrain.
export const robotDefaults = { length: 18, width: 13.4, xOffset: -15, yOffset: -107, zero: 0 }
export const targets = [
  [58, 86.75],
  [58, 54.75],
  [84, 54],
  [84, 88],
]
export type Robot = typeof robotDefaults
export function aim(pose: Pose, [x, y]: number[], zero: number) {
  const dx = x - pose.x,
    dy = y - pose.y
  const distance = Math.hypot(dx, dy)
  const angle = pose.heading - zero - (Math.atan2(dy, dx) * 180) / Math.PI
  return { distance, rotation: ((angle + 540) % 360) - 180 }
}

// Floor outlines from Pedro Visualizer's BIOBUZZ field, in inches.
const hive = [
  [46, 50],
  [48.6, 50],
  [48.6, 91.4],
  [46, 91.4],
]
const obstacles = [
  hive,
  hive.map(([x, y]) => [142.5 - x, 141.4 - y]),
  [
    [43.4, size],
    [50.1, size],
    [50.1, 139.4],
    [46.75, 137.7],
    [43.4, 139.4],
  ],
  [
    [size, 98.1],
    [139.4, 98.1],
    [137.7, 94.75],
    [139.4, 91.4],
    [size, 91.4],
  ],
  [
    [91.15, 0],
    [97.8, 0],
    [97.8, 2.1],
    [94.5, 3.8],
    [91.15, 2.1],
  ],
  [
    [0, 50.35],
    [2.1, 50.35],
    [3.8, 47],
    [2.1, 43.65],
    [0, 43.65],
  ],
]

// Convex polygons overlap unless an edge normal separates their projections.
function separated(a: number[][], b: number[][]) {
  return a.some(([x, y], i) => {
    const [u, v] = a[(i + 1) % a.length]
    const project = ([px, py]: number[]) => (px - x) * (v - y) - (py - y) * (u - x)
    return (
      Math.max(...a.map(project)) < Math.min(...b.map(project)) ||
      Math.min(...a.map(project)) > Math.max(...b.map(project))
    )
  })
}
export function collision(p: Pose, robot: Robot) {
  const a = (p.heading * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  const box = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => {
    const x = (i * robot.length) / 2,
      y = (j * robot.width) / 2
    return [p.x + x * c - y * s, p.y + x * s + y * c]
  })
  if (box.flat().some((n) => n < -1e-8 || n > size + 1e-8)) return 'wall'
  const index = obstacles.findIndex((o) => !separated(box, o) && !separated(o, box))
  return index < 0 ? '' : index < 2 ? 'HIVE' : 'FLOWER'
}

export function goalIndex(y: number, target: number) {
  const high = y > size / 2
  return target >= 0 ? target : target === -1 ? (high ? 0 : 1) : high ? 3 : 2
}
export function autoAim(plan: Plan, goals: number[][], target: number, zero: number): Plan {
  let p = plan.start
  const steps = plan.steps.map((s) => {
    if (s.kind === 'drive') p = s.end
    if (s.kind !== 'shoot' || s.binding) return s
    const { rotation, distance } = aim(p, goals[goalIndex(p.y, target)], zero)
    return { ...s, angle: distance ? round(rotation) : 0 }
  })
  return { ...plan, steps }
}
